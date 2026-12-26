-- =====================================================================
-- Fútbol de los jueves · base de datos para Supabase
-- Pegá todo esto en Supabase > SQL Editor > New query y tocá Run.
-- =====================================================================

-- ---------- Tablas ----------
create table config (
  id          int primary key default 1 check (id = 1),   -- una sola fila
  nombre      text not null default 'Fútbol de los jueves',
  lugar       text not null default '',                    -- nombre de la cancha
  direccion   text not null default '',
  maps_url    text not null default '',                    -- link de Google Maps (opcional)
  foto_url    text not null default '',
  hora        text not null default '21:00',
  cupo        int  not null default 10 check (cupo between 2 and 30),
  precio      int  not null default 0  check (precio >= 0),  -- precio total de la cancha
  alias_pago  text not null default ''
);
insert into config (cupo, precio, alias_pago) values (14, 95000, 'nachomema.mp');   -- 95.000 / 14 = $6.800 c/u

create table admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table jugadores (
  id      bigint generated always as identity primary key,
  nombre  text not null check (char_length(nombre) between 2 and 30),
  creado  timestamptz not null default now()
);
create unique index jugadores_nombre_unico on jugadores (lower(nombre));

-- Clave secreta que guarda el celular de cada jugador (nadie la puede leer desde afuera)
create table claves (
  jugador_id  bigint primary key references jugadores(id) on delete cascade,
  clave       uuid not null default gen_random_uuid(),
  creado      timestamptz not null default now()
);

create table partidos (
  id           bigint generated always as identity primary key,
  fecha        date not null,
  hora         text not null default '21:00',
  lugar        text not null default '',
  direccion    text not null default '',
  maps_url     text not null default '',
  foto_url     text not null default '',
  comida_nota  text not null default '',        -- "Asado en el quincho, $8.000 c/u"
  cupo         int  not null check (cupo between 2 and 30),
  precio       int  not null default 0 check (precio >= 0),
  dividir_entre int check (dividir_entre between 1 and 60),   -- null = entre el cupo
  monto_cada   int check (monto_cada >= 0),                   -- null = se calcula solo
  estado       text not null default 'abierto' check (estado in ('abierto','cancelado')),
  equipos      jsonb,                           -- {"a":[ids],"b":[ids]}; null = sin armar
  creado       timestamptz not null default now()
);

create table inscripciones (
  partido_id    bigint not null references partidos(id) on delete cascade,
  jugador_id    bigint not null references jugadores(id) on delete cascade,
  estado        text not null check (estado in ('anotado','suplente','bajado','no_va')),
  invitado_por  bigint references jugadores(id) on delete set null,   -- amigo de...
  pago          boolean not null default false,
  creado        timestamptz not null default now(),                  -- orden de llegada
  primary key (partido_id, jugador_id)
);

create table bajas (                               -- historial de bajas para las estadísticas
  id          bigint generated always as identity primary key,
  partido_id  bigint not null references partidos(id) on delete cascade,
  jugador_id  bigint not null references jugadores(id) on delete cascade,
  creado      timestamptz not null default now()
);

create table comida (                              -- tercer tiempo
  partido_id    bigint not null references partidos(id) on delete cascade,
  jugador_id    bigint not null references jugadores(id) on delete cascade,
  invitado_por  bigint references jugadores(id) on delete set null,
  creado        timestamptz not null default now(),
  primary key (partido_id, jugador_id)
);

-- ---------- Funciones internas ----------
create or replace function hoy() returns date
language sql stable as $$
  select (now() at time zone 'America/Argentina/Cordoba')::date
$$;

create or replace function es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid())
$$;

create or replace function exigir_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo el organizador puede hacer esto'; end if;
end $$;

-- Hora actual en Córdoba
create or replace function ahora() returns timestamp
language sql stable as $$
  select (now() at time zone 'America/Argentina/Cordoba')
$$;

-- Un partido se da por terminado 2 horas después de su hora de inicio.
-- La página lo sigue mostrando 2 días (para cobrar) y después queda limpia esperando el próximo.
create or replace function fin_partido(p_fecha date, p_hora text) returns timestamp
language sql immutable as $$
  select p_fecha + coalesce(nullif(p_hora, '')::time, '21:00'::time) + interval '2 hours'
$$;

-- El partido abierto que todavía no terminó (cuando termina, la anotación se cierra sola)
create or replace function partido_actual() returns bigint
language sql stable security definer set search_path = public as $$
  select id from partidos
   where estado = 'abierto' and fin_partido(fecha, hora) > ahora()
   order by fecha, id limit 1
$$;

create or replace function exigir_partido() returns bigint
language plpgsql stable security definer set search_path = public as $$
declare v bigint := partido_actual();
begin
  if v is null then raise exception 'Todavía no hay partido abierto'; end if;
  return v;
end $$;

-- Busca un jugador por nombre (sin importar mayúsculas) o lo crea
create or replace function jugador_por_nombre(p_nombre text) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_nombre text := regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v bigint;
begin
  if char_length(v_nombre) < 2 or char_length(v_nombre) > 30 then
    raise exception 'Poné un nombre de 2 a 30 letras';
  end if;
  select id into v from jugadores where lower(nombre) = lower(v_nombre);
  if v is null then
    insert into jugadores (nombre) values (v_nombre) on conflict do nothing returning id into v;
    if v is null then select id into v from jugadores where lower(nombre) = lower(v_nombre); end if;
  end if;
  return v;
end $$;

-- Identifica al jugador por nombre + clave del celular.
-- Si el nombre todavía no tiene celular, este celular se queda con él.
create or replace function identificar(p_nombre text, p_clave uuid,
                                       out o_jugador bigint, out o_clave uuid, out o_valido boolean)
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  o_jugador := jugador_por_nombre(p_nombre);
  select clave into v from claves where jugador_id = o_jugador;
  if v is null then
    insert into claves (jugador_id) values (o_jugador) returning clave into o_clave;
    o_valido := true;
  elsif v = p_clave then
    o_clave := v; o_valido := true;
  else
    o_clave := null; o_valido := false;
  end if;
end $$;

-- Arma los dos equipos al azar con los titulares
create or replace function sortear_interno(p_partido bigint) returns void
language plpgsql security definer set search_path = public as $$
declare
  a jsonb := '[]'; b jsonb := '[]'; r record; i int := 0;
begin
  for r in select jugador_id from inscripciones
           where partido_id = p_partido and estado = 'anotado'
           order by random() loop
    if i % 2 = 0 then a := a || to_jsonb(r.jugador_id); else b := b || to_jsonb(r.jugador_id); end if;
    i := i + 1;
  end loop;
  update partidos
     set equipos = case when i = 0 then null else jsonb_build_object('a', a, 'b', b) end
   where id = p_partido;
end $$;

-- Ajusta titulares y suplentes al cupo, y mantiene los equipos al día
create or replace function reacomodar(p_partido bigint) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_cupo int; v_eq jsonb; ids bigint[]; a jsonb; b jsonb; j bigint;
begin
  select cupo, equipos into v_cupo, v_eq from partidos where id = p_partido for update;

  update inscripciones set estado = 'suplente'
   where partido_id = p_partido and jugador_id in (
     select jugador_id from inscripciones
      where partido_id = p_partido and estado = 'anotado'
      order by creado desc, jugador_id desc
      limit greatest((select count(*) from inscripciones
                       where partido_id = p_partido and estado = 'anotado') - v_cupo, 0));

  update inscripciones set estado = 'anotado'
   where partido_id = p_partido and jugador_id in (
     select jugador_id from inscripciones
      where partido_id = p_partido and estado = 'suplente'
      order by creado asc, jugador_id asc
      limit greatest(v_cupo - (select count(*) from inscripciones
                               where partido_id = p_partido and estado = 'anotado'), 0));

  select coalesce(array_agg(jugador_id order by creado, jugador_id), '{}') into ids
    from inscripciones where partido_id = p_partido and estado = 'anotado';

  if v_eq is null then
    if cardinality(ids) >= v_cupo then perform sortear_interno(p_partido); end if;
    return;
  end if;

  if cardinality(ids) = 0 then
    update partidos set equipos = null where id = p_partido;
    return;
  end if;

  select coalesce(jsonb_agg(x), '[]') into a
    from jsonb_array_elements(v_eq->'a') x where (x #>> '{}')::bigint = any(ids);
  select coalesce(jsonb_agg(x), '[]') into b
    from jsonb_array_elements(v_eq->'b') x where (x #>> '{}')::bigint = any(ids);

  for j in
    select u from unnest(ids) with ordinality t(u, o)
     where u not in (select (x #>> '{}')::bigint from jsonb_array_elements(a || b) x)
     order by o
  loop
    if jsonb_array_length(a) <= jsonb_array_length(b) then a := a || to_jsonb(j);
    else b := b || to_jsonb(j); end if;
  end loop;

  update partidos set equipos = jsonb_build_object('a', a, 'b', b) where id = p_partido;
end $$;

-- "Voy": entra como titular si hay lugar, si no queda de suplente
create or replace function inscribir_interno(p_partido bigint, p_jugador bigint, p_invitado bigint) returns text
language plpgsql security definer set search_path = public as $$
declare v_estado text; v_p partidos;
begin
  select * into v_p from partidos where id = p_partido for update;
  if not found or v_p.estado <> 'abierto' then raise exception 'No hay un partido abierto'; end if;

  select estado into v_estado from inscripciones where partido_id = p_partido and jugador_id = p_jugador;
  if v_estado in ('anotado', 'suplente') then return v_estado; end if;

  if v_estado is not null then        -- había dicho que no o se había bajado: va al final de la fila
    update inscripciones
       set estado = 'suplente', creado = now(), pago = false,
           invitado_por = coalesce(p_invitado, invitado_por)
     where partido_id = p_partido and jugador_id = p_jugador;
  else
    insert into inscripciones (partido_id, jugador_id, estado, invitado_por)
    values (p_partido, p_jugador, 'suplente', p_invitado);
  end if;

  perform reacomodar(p_partido);
  select estado into v_estado from inscripciones where partido_id = p_partido and jugador_id = p_jugador;
  return v_estado;
end $$;

-- "No voy" / "Me bajo". Si era titular cuenta como baja y entra el primer suplente.
create or replace function dejar_interno(p_partido bigint, p_jugador bigint) returns text
language plpgsql security definer set search_path = public as $$
declare v_estado text; v_p partidos;
begin
  select * into v_p from partidos where id = p_partido for update;
  if not found or v_p.estado <> 'abierto' then raise exception 'No hay un partido abierto'; end if;

  select estado into v_estado from inscripciones where partido_id = p_partido and jugador_id = p_jugador;
  if v_estado = 'anotado' then
    update inscripciones set estado = 'bajado', pago = false
     where partido_id = p_partido and jugador_id = p_jugador;
    insert into bajas (partido_id, jugador_id) values (p_partido, p_jugador);
    perform reacomodar(p_partido);
    return 'bajado';
  elsif v_estado = 'suplente' then
    update inscripciones set estado = 'no_va' where partido_id = p_partido and jugador_id = p_jugador;
    return 'no_va';
  elsif v_estado is null then
    insert into inscripciones (partido_id, jugador_id, estado) values (p_partido, p_jugador, 'no_va');
    return 'no_va';
  end if;
  return v_estado;
end $$;

-- ¿Este jugador es amigo mío en este partido?
create or replace function es_mi_amigo(p_partido bigint, p_yo bigint, p_amigo bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from inscripciones where partido_id = p_partido and jugador_id = p_amigo and invitado_por = p_yo)
      or exists (select 1 from comida        where partido_id = p_partido and jugador_id = p_amigo and invitado_por = p_yo)
$$;

-- =====================================================================
-- Para los jugadores (desde el link)
-- =====================================================================

-- p_respuesta: 'voy' o 'no_voy'. Devuelve el estado y la clave para guardar en el celular.
create or replace function responder(p_nombre text, p_respuesta text, p_clave uuid default null) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_p bigint := exigir_partido();
  yo record;
  v_actual text;
  v_e text;
begin
  select * into yo from identificar(p_nombre, p_clave);
  if p_respuesta = 'voy' then
    v_e := inscribir_interno(v_p, yo.o_jugador, null);
  elsif p_respuesta = 'no_voy' then
    select estado into v_actual from inscripciones where partido_id = v_p and jugador_id = yo.o_jugador;
    if v_actual in ('anotado', 'suplente') and not yo.o_valido then
      raise exception 'Solo te podés bajar desde el celular con el que te anotaste. Pedíselo al organizador.';
    end if;
    v_e := dejar_interno(v_p, yo.o_jugador);
  else
    raise exception 'Respuesta inválida';
  end if;
  return json_build_object('estado', v_e, 'clave', yo.o_clave, 'jugador', yo.o_jugador);
end $$;

-- Sumar un amigo para jugar y/o comer
create or replace function sumar_amigo(p_nombre text, p_clave uuid, p_amigo text,
                                       p_juega boolean default true, p_come boolean default false) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_p bigint := exigir_partido();
  yo record;
  v_a bigint;
  v_e text;
begin
  select * into yo from identificar(p_nombre, p_clave);
  if not yo.o_valido then
    raise exception 'Para sumar amigos usá el celular con el que te anotaste.';
  end if;
  v_a := jugador_por_nombre(p_amigo);
  if v_a = yo.o_jugador then raise exception 'Ese sos vos'; end if;
  if not p_juega and not p_come then raise exception 'Elegí si juega, si come o las dos'; end if;
  if p_juega then v_e := inscribir_interno(v_p, v_a, yo.o_jugador); end if;
  if p_come then
    insert into comida (partido_id, jugador_id, invitado_por) values (v_p, v_a, yo.o_jugador)
    on conflict do nothing;
  end if;
  return json_build_object('estado', v_e, 'clave', yo.o_clave, 'amigo', v_a);
end $$;

-- Acciones sobre un amigo propio: 'voy', 'no_voy', 'come', 'no_come'
create or replace function gestionar_amigo(p_nombre text, p_clave uuid, p_amigo bigint, p_accion text) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_p bigint := exigir_partido();
  yo record;
  v_e text;
begin
  select * into yo from identificar(p_nombre, p_clave);
  if not yo.o_valido or not es_mi_amigo(v_p, yo.o_jugador, p_amigo) then
    raise exception 'Solo quien sumó a ese amigo lo puede cambiar.';
  end if;
  if p_accion = 'voy' then v_e := inscribir_interno(v_p, p_amigo, yo.o_jugador);
  elsif p_accion = 'no_voy' then v_e := dejar_interno(v_p, p_amigo);
  elsif p_accion = 'come' then
    insert into comida (partido_id, jugador_id, invitado_por) values (v_p, p_amigo, yo.o_jugador)
    on conflict do nothing;
  elsif p_accion = 'no_come' then
    delete from comida where partido_id = v_p and jugador_id = p_amigo;
  else raise exception 'Acción inválida'; end if;
  return json_build_object('estado', v_e);
end $$;

-- Tercer tiempo: me quedo a comer (sí / no)
create or replace function comer(p_nombre text, p_si boolean, p_clave uuid default null) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_p bigint := exigir_partido();
  yo record;
begin
  select * into yo from identificar(p_nombre, p_clave);
  if p_si then
    insert into comida (partido_id, jugador_id) values (v_p, yo.o_jugador) on conflict do nothing;
  else
    if not yo.o_valido then raise exception 'Solo te podés sacar desde el celular con el que te anotaste.'; end if;
    delete from comida where partido_id = v_p and jugador_id = yo.o_jugador;
  end if;
  return json_build_object('clave', yo.o_clave, 'jugador', yo.o_jugador);
end $$;

-- =====================================================================
-- Solo para el organizador
-- =====================================================================
create or replace function nuevo_partido(p_fecha date, p_hora text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare c config; v bigint;
begin
  perform exigir_admin();
  select * into c from config where id = 1;
  insert into partidos (fecha, hora, lugar, direccion, maps_url, foto_url, cupo, precio)
  values (p_fecha, coalesce(nullif(p_hora, ''), c.hora), c.lugar, c.direccion, c.maps_url, c.foto_url, c.cupo, c.precio)
  returning id into v;
  return v;
end $$;

-- p_datos: {fecha, hora, lugar, direccion, maps_url, foto_url, comida_nota, cupo, precio}
create or replace function editar_partido(p_partido bigint, p_datos jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  update partidos set
    fecha       = coalesce((p_datos->>'fecha')::date, fecha),
    hora        = coalesce(p_datos->>'hora', hora),
    lugar       = coalesce(p_datos->>'lugar', lugar),
    direccion   = coalesce(p_datos->>'direccion', direccion),
    maps_url    = coalesce(p_datos->>'maps_url', maps_url),
    foto_url    = coalesce(p_datos->>'foto_url', foto_url),
    comida_nota = coalesce(p_datos->>'comida_nota', comida_nota),
    cupo        = coalesce((p_datos->>'cupo')::int, cupo),
    precio      = coalesce((p_datos->>'precio')::int, precio)
  where id = p_partido;
  perform reacomodar(p_partido);
end $$;

create or replace function cancelar_partido(p_partido bigint, p_cancelado boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  update partidos set estado = case when p_cancelado then 'cancelado' else 'abierto' end where id = p_partido;
end $$;

create or replace function agregar_jugador(p_partido bigint, p_nombre text) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  return inscribir_interno(p_partido, jugador_por_nombre(p_nombre), null);
end $$;

create or replace function bajar_jugador(p_partido bigint, p_jugador bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  if exists (select 1 from inscripciones where partido_id = p_partido and jugador_id = p_jugador) then
    perform dejar_interno(p_partido, p_jugador);
  end if;
end $$;

-- Lo vuelve a poner en la lista (si se bajó por error, se borra esa baja)
create or replace function volver_a_anotar(p_partido bigint, p_jugador bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  perform exigir_admin();
  select estado into v from inscripciones where partido_id = p_partido and jugador_id = p_jugador;
  if v = 'bajado' then
    delete from bajas where id = (select max(id) from bajas where partido_id = p_partido and jugador_id = p_jugador);
  end if;
  if v in ('bajado', 'no_va') then perform inscribir_interno(p_partido, p_jugador, null); end if;
end $$;

-- Lo saca de la lista sin contarlo como baja (por ejemplo, un nombre mal escrito)
create or replace function quitar_jugador(p_partido bigint, p_jugador bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  delete from inscripciones where partido_id = p_partido and jugador_id = p_jugador;
  perform reacomodar(p_partido);
end $$;

create or replace function marcar_pago(p_partido bigint, p_jugador bigint, p_pago boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  update inscripciones set pago = p_pago where partido_id = p_partido and jugador_id = p_jugador;
end $$;

create or replace function sortear(p_partido bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  perform sortear_interno(p_partido);
end $$;

create or replace function cambiar_de_equipo(p_partido bigint, p_jugador bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v jsonb; a jsonb; b jsonb; x jsonb := to_jsonb(p_jugador);
begin
  perform exigir_admin();
  select equipos into v from partidos where id = p_partido for update;
  if v is null then return; end if;
  a := v->'a'; b := v->'b';
  if a @> jsonb_build_array(x) then
    a := (select coalesce(jsonb_agg(e), '[]') from jsonb_array_elements(a) e where e <> x);
    b := b || x;
  elsif b @> jsonb_build_array(x) then
    b := (select coalesce(jsonb_agg(e), '[]') from jsonb_array_elements(b) e where e <> x);
    a := a || x;
  end if;
  update partidos set equipos = jsonb_build_object('a', a, 'b', b) where id = p_partido;
end $$;

-- Cómo se divide la cancha: entre cuántos (null = los que juegan) o monto fijo por persona
create or replace function ajustar_division(p_partido bigint, p_entre int, p_monto int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  update partidos set dividir_entre = p_entre, monto_cada = p_monto where id = p_partido;
end $$;

-- Tercer tiempo desde el panel: agregar por nombre o sacar por id
create or replace function comida_admin(p_partido bigint, p_nombre text, p_jugador bigint, p_si boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  if p_si then
    insert into comida (partido_id, jugador_id) values (p_partido, jugador_por_nombre(p_nombre))
    on conflict do nothing;
  else
    delete from comida where partido_id = p_partido and jugador_id = p_jugador;
  end if;
end $$;

-- Libera el nombre para que el jugador lo use desde otro celular
create or replace function liberar_celular(p_jugador bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  delete from claves where jugador_id = p_jugador;
end $$;

-- ---------- Estadísticas (públicas) ----------
create or replace view estadisticas as
with jugados as (
  select id, fecha from partidos where estado <> 'cancelado' and fin_partido(fecha, hora) <= ahora()
)
select j.id,
       j.nombre,
       count(i.jugador_id) filter (where i.estado = 'anotado')                      as jugados,
       count(i.jugador_id) filter (where i.estado = 'no_va')                        as no_fue,
       (select count(*) from bajas b where b.jugador_id = j.id)                     as bajas,
       max(p.fecha) filter (where i.estado = 'anotado')                             as ultimo,
       (select count(*) from jugados q
         where q.fecha >= (select min(p2.fecha) from inscripciones i2
                             join jugados p2 on p2.id = i2.partido_id
                            where i2.jugador_id = j.id))                             as posibles
  from jugadores j
  left join (inscripciones i join jugados p on p.id = i.partido_id) on i.jugador_id = j.id
 group by j.id, j.nombre;

-- ---------- Fotos del lugar (Supabase Storage) ----------
insert into storage.buckets (id, name, public) values ('fotos', 'fotos', true)
on conflict (id) do nothing;
create policy "admin sube fotos" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and public.es_admin());
create policy "admin borra fotos" on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and public.es_admin());

-- ---------- Seguridad ----------
alter table config        enable row level security;
alter table admins        enable row level security;
alter table jugadores     enable row level security;
alter table claves        enable row level security;
alter table partidos      enable row level security;
alter table inscripciones enable row level security;
alter table bajas         enable row level security;
alter table comida        enable row level security;

create policy "ver config"        on config        for select using (true);
create policy "ver jugadores"     on jugadores     for select using (true);
create policy "ver partidos"      on partidos      for select using (true);
create policy "ver inscripciones" on inscripciones for select using (true);
create policy "ver bajas"         on bajas         for select using (true);
create policy "ver comida"        on comida        for select using (true);
create policy "admin edita config" on config for update using (es_admin()) with check (es_admin());
create policy "admin se ve"        on admins for select using (user_id = auth.uid());
-- claves: sin políticas = nadie la lee desde afuera
revoke all on claves from anon, authenticated;

grant select on estadisticas to anon, authenticated;

-- Funciones internas: no se pueden llamar desde afuera
revoke execute on function sortear_interno(bigint), reacomodar(bigint),
                           inscribir_interno(bigint, bigint, bigint), dejar_interno(bigint, bigint),
                           jugador_por_nombre(text), identificar(text, uuid),
                           es_mi_amigo(bigint, bigint, bigint), exigir_admin(), exigir_partido()
  from public, anon, authenticated;

-- Organizador
revoke execute on function nuevo_partido(date, text), editar_partido(bigint, jsonb),
                           cancelar_partido(bigint, boolean), agregar_jugador(bigint, text),
                           bajar_jugador(bigint, bigint), volver_a_anotar(bigint, bigint),
                           quitar_jugador(bigint, bigint), marcar_pago(bigint, bigint, boolean),
                           sortear(bigint), cambiar_de_equipo(bigint, bigint),
                           comida_admin(bigint, text, bigint, boolean), liberar_celular(bigint),
                           ajustar_division(bigint, int, int)
  from public, anon;
grant execute on function nuevo_partido(date, text), editar_partido(bigint, jsonb),
                          cancelar_partido(bigint, boolean), agregar_jugador(bigint, text),
                          bajar_jugador(bigint, bigint), volver_a_anotar(bigint, bigint),
                          quitar_jugador(bigint, bigint), marcar_pago(bigint, bigint, boolean),
                          sortear(bigint), cambiar_de_equipo(bigint, bigint),
                          comida_admin(bigint, text, bigint, boolean), liberar_celular(bigint),
                          ajustar_division(bigint, int, int)
  to authenticated;

-- Jugadores
grant execute on function responder(text, text, uuid), sumar_amigo(text, uuid, text, boolean, boolean),
                          gestionar_amigo(text, uuid, bigint, text), comer(text, boolean, uuid),
                          partido_actual(), hoy(), ahora(), fin_partido(date, text), es_admin()
  to anon, authenticated;

-- ---------- Desde qué celular se anotó cada nombre ----------
create table if not exists registros (
  id           bigint generated always as identity primary key,
  partido_id   bigint not null references partidos(id) on delete cascade,
  jugador_id   bigint not null references jugadores(id) on delete cascade,
  dispositivo  text not null check (char_length(dispositivo) between 4 and 64),  -- código propio de cada celular
  equipo       text not null default '' check (char_length(equipo) <= 80),     -- modelo y navegador
  accion       text not null default '' check (char_length(accion) <= 20),     -- voy, no_voy, amigo, come
  creado       timestamptz not null default now()
);
create index if not exists registros_partido on registros (partido_id);

alter table registros enable row level security;
drop policy if exists "solo el organizador ve los celulares" on registros;
create policy "solo el organizador ve los celulares" on registros for select using (es_admin());
revoke insert, update, delete on registros from anon, authenticated;

-- La página la llama después de cada respuesta; nadie puede leer estos datos salvo vos
create or replace function registrar(p_nombre text, p_accion text, p_dispositivo text, p_equipo text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_p bigint := partido_actual();
  v_j bigint;
begin
  if v_p is null or char_length(coalesce(p_dispositivo, '')) < 4 then return; end if;
  select id into v_j from jugadores
   where lower(nombre) = lower(regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g'));
  if v_j is null then return; end if;
  insert into registros (partido_id, jugador_id, dispositivo, equipo, accion)
  values (v_p, v_j, left(p_dispositivo, 64), left(coalesce(p_equipo, ''), 80), left(coalesce(p_accion, ''), 20));
end $$;
revoke execute on function registrar(text, text, text, text) from public;
grant execute on function registrar(text, text, text, text) to anon, authenticated;

-- ---------- Una sola persona por celular ----------
-- "Voy" / "No voy" desde el link: cada celular puede anotar un solo nombre por partido.
create or replace function responder_cel(p_nombre text, p_respuesta text, p_clave uuid,
                                         p_dispositivo text, p_equipo text default '') returns json
language plpgsql security definer set search_path = public as $$
declare
  v_p    bigint := exigir_partido();
  v_j    bigint;
  v_otro text;
  v_res  json;
begin
  if char_length(coalesce(p_dispositivo, '')) < 8 then
    raise exception 'Actualizá la página e intentá de nuevo.';
  end if;
  if p_respuesta = 'voy' then
    select id into v_j from jugadores
     where lower(nombre) = lower(regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g'));
    select j.nombre into v_otro
      from registros r join jugadores j on j.id = r.jugador_id
     where r.partido_id = v_p and r.dispositivo = p_dispositivo and r.accion = 'voy'
       and r.jugador_id is distinct from v_j
     order by r.id limit 1;
    if v_otro is not null then
      raise exception 'Desde este celular ya se anotó %. Para anotar a otra persona, pedíselo al organizador.', v_otro;
    end if;
  end if;
  v_res := responder(p_nombre, p_respuesta, p_clave);
  insert into registros (partido_id, jugador_id, dispositivo, equipo, accion)
  values (v_p, (v_res->>'jugador')::bigint, left(p_dispositivo, 64), left(coalesce(p_equipo, ''), 80), left(p_respuesta, 20));
  return v_res;
end $$;

-- Sumar amigo desde el link: un solo amigo por celular y por partido.
create or replace function sumar_amigo_cel(p_nombre text, p_clave uuid, p_amigo text, p_juega boolean, p_come boolean,
                                           p_dispositivo text, p_equipo text default '') returns json
language plpgsql security definer set search_path = public as $$
declare
  v_p   bigint := exigir_partido();
  v_res json;
begin
  if char_length(coalesce(p_dispositivo, '')) < 8 then
    raise exception 'Actualizá la página e intentá de nuevo.';
  end if;
  if exists (select 1 from registros where partido_id = v_p and dispositivo = p_dispositivo and accion = 'amigo') then
    raise exception 'Ya sumaste un amigo. Si traés a alguien más, pedile al organizador que lo agregue.';
  end if;
  v_res := sumar_amigo(p_nombre, p_clave, p_amigo, p_juega, p_come);
  insert into registros (partido_id, jugador_id, dispositivo, equipo, accion)
  values (v_p, (v_res->>'amigo')::bigint, left(p_dispositivo, 64), left(coalesce(p_equipo, ''), 80), 'amigo');
  return v_res;
end $$;

-- Desde el link solo se puede usar la versión con control de celular
revoke execute on function responder(text, text, uuid), sumar_amigo(text, uuid, text, boolean, boolean)
  from public, anon, authenticated;
revoke execute on function responder_cel(text, text, uuid, text, text),
                           sumar_amigo_cel(text, uuid, text, boolean, boolean, text, text) from public;
grant execute on function responder_cel(text, text, uuid, text, text),
                          sumar_amigo_cel(text, uuid, text, boolean, boolean, text, text) to anon, authenticated;

-- ---------- Nombre de cada celular (solo el organizador) ----------
create table if not exists celulares (
  dispositivo  text primary key check (char_length(dispositivo) between 4 and 64),
  etiqueta     text not null default '' check (char_length(etiqueta) <= 60),
  actualizado  timestamptz not null default now()
);
alter table celulares enable row level security;
drop policy if exists "solo el organizador" on celulares;
create policy "solo el organizador" on celulares for all using (es_admin()) with check (es_admin());
revoke all on celulares from anon;
grant select, insert, update, delete on celulares to authenticated;

-- ---------- Corregir nombres y dueño de cada celular (solo el organizador) ----------

-- De quién es cada celular
alter table celulares add column if not exists jugador_id bigint references jugadores(id) on delete set null;
alter table celulares alter column etiqueta set default '';

-- La página pregunta "¿de quién es este celular?" y recibe solo el nombre del jugador
create or replace function quien_soy(p_dispositivo text) returns text
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  if char_length(coalesce(p_dispositivo, '')) < 8 then return null; end if;
  select j.nombre into v from celulares c join jugadores j on j.id = c.jugador_id where c.dispositivo = p_dispositivo;
  if v is null then
    select j.nombre into v from registros r join jugadores j on j.id = r.jugador_id
     where r.dispositivo = p_dispositivo and r.accion = 'voy' order by r.id desc limit 1;
  end if;
  return v;
end $$;
revoke execute on function quien_soy(text) from public;
grant execute on function quien_soy(text) to anon, authenticated;

-- "Voy" / "No voy" con control de celular: un celular, una persona (en todos los partidos)
create or replace function responder_cel(p_nombre text, p_respuesta text, p_clave uuid,
                                         p_dispositivo text, p_equipo text default '') returns json
language plpgsql security definer set search_path = public as $$
declare
  v_p      bigint := exigir_partido();
  v_j      bigint;
  v_dueno  bigint;
  v_nomdue text;
  v_otro   text;
  v_clave  uuid := p_clave;
  v_res    json;
begin
  if char_length(coalesce(p_dispositivo, '')) < 8 then
    raise exception 'Actualizá la página e intentá de nuevo.';
  end if;
  select id into v_j from jugadores
   where lower(nombre) = lower(regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g'));
  select c.jugador_id, j.nombre into v_dueno, v_nomdue
    from celulares c left join jugadores j on j.id = c.jugador_id where c.dispositivo = p_dispositivo;

  if p_respuesta = 'voy' then
    if v_dueno is not null and v_dueno is distinct from v_j then
      raise exception 'Este celular es de %. Si no sos vos, pedile al organizador que te anote.', v_nomdue;
    end if;
    -- Celular sin dueño asignado: en este partido no puede anotar a otra persona
    if v_dueno is null then
      select j.nombre into v_otro
        from registros r join jugadores j on j.id = r.jugador_id
       where r.partido_id = v_p and r.dispositivo = p_dispositivo and r.accion = 'voy'
         and r.jugador_id is distinct from v_j
       order by r.id limit 1;
      if v_otro is not null then
        raise exception 'Desde este celular ya se anotó %. Para anotar a otra persona, pedíselo al organizador.', v_otro;
      end if;
    end if;
  end if;

  -- Si este celular es del jugador, vale como su clave (por si se perdió en el navegador)
  if v_dueno is not null and v_dueno = v_j then
    select clave into v_clave from claves where jugador_id = v_j;
  end if;

  v_res := responder(p_nombre, p_respuesta, v_clave);
  insert into registros (partido_id, jugador_id, dispositivo, equipo, accion)
  values (v_p, (v_res->>'jugador')::bigint, left(p_dispositivo, 64), left(coalesce(p_equipo, ''), 80), left(p_respuesta, 20));

  -- La primera vez que este celular dice "voy", queda asociado a ese jugador
  if p_respuesta = 'voy' then
    insert into celulares (dispositivo, jugador_id) values (left(p_dispositivo, 64), (v_res->>'jugador')::bigint)
    on conflict (dispositivo) do update set jugador_id = coalesce(celulares.jugador_id, excluded.jugador_id);
  end if;
  return v_res;
end $$;

-- Asignar a mano de quién es un celular (y su nombre o teléfono)
create or replace function asignar_celular(p_dispositivo text, p_etiqueta text, p_jugador bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  insert into celulares (dispositivo, etiqueta, jugador_id, actualizado)
  values (left(p_dispositivo, 64), left(coalesce(p_etiqueta, ''), 60), p_jugador, now())
  on conflict (dispositivo) do update
    set etiqueta = excluded.etiqueta, jugador_id = excluded.jugador_id, actualizado = now();
end $$;
revoke execute on function asignar_celular(text, text, bigint) from public, anon;
grant execute on function asignar_celular(text, text, bigint) to authenticated;

create or replace function renombrar_jugador(p_jugador bigint, p_nombre text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_nombre text := regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v_otro   bigint;
  v_actual bigint := partido_actual();
  orden    text[] := array['anotado', 'suplente', 'bajado', 'no_va'];
  pr       record;
  a jsonb; b jsonb;
begin
  perform exigir_admin();
  if char_length(v_nombre) < 2 or char_length(v_nombre) > 30 then
    raise exception 'Poné un nombre de 2 a 30 letras';
  end if;
  if not exists (select 1 from jugadores where id = p_jugador) then
    raise exception 'Ese jugador ya no existe';
  end if;

  select id into v_otro from jugadores where lower(nombre) = lower(v_nombre) and id <> p_jugador;
  if v_otro is null then
    update jugadores set nombre = v_nombre where id = p_jugador;
    return 'renombrado';
  end if;

  -- Ya existe otro con ese nombre: todo pasa a ese jugador y se borra el repetido.
  -- Si en un mismo partido estaban los dos, queda el mejor estado (anotado > suplente > bajado > no va).
  update inscripciones t
     set estado = s.estado, creado = least(t.creado, s.creado),
         invitado_por = coalesce(t.invitado_por, s.invitado_por)
    from inscripciones s
   where t.jugador_id = v_otro and s.jugador_id = p_jugador and s.partido_id = t.partido_id
     and array_position(orden, s.estado) < array_position(orden, t.estado);
  update inscripciones t set pago = true
    from inscripciones s
   where t.jugador_id = v_otro and s.jugador_id = p_jugador and s.partido_id = t.partido_id and s.pago;
  delete from inscripciones s using inscripciones t
   where s.jugador_id = p_jugador and t.jugador_id = v_otro and t.partido_id = s.partido_id;
  update inscripciones set jugador_id = v_otro where jugador_id = p_jugador;
  update inscripciones set invitado_por = v_otro where invitado_por = p_jugador;
  update inscripciones set invitado_por = null where invitado_por = jugador_id;

  delete from comida s using comida t
   where s.jugador_id = p_jugador and t.jugador_id = v_otro and t.partido_id = s.partido_id;
  update comida set jugador_id = v_otro where jugador_id = p_jugador;
  update comida set invitado_por = v_otro where invitado_por = p_jugador;
  update comida set invitado_por = null where invitado_por = jugador_id;

  update bajas set jugador_id = v_otro where jugador_id = p_jugador;
  update registros set jugador_id = v_otro where jugador_id = p_jugador;
  update celulares set jugador_id = v_otro where jugador_id = p_jugador;
  delete from claves where jugador_id = p_jugador;

  -- Equipos: se reemplaza el repetido por el que queda, sin duplicarlo
  for pr in select id, equipos from partidos
             where equipos is not null
               and (equipos->'a' @> jsonb_build_array(p_jugador) or equipos->'b' @> jsonb_build_array(p_jugador)) loop
    select coalesce(jsonb_agg(v order by o), '[]') into a from (
      select v, min(o) o from (
        select case when (x #>> '{}')::bigint = p_jugador then to_jsonb(v_otro) else x end v, o
          from jsonb_array_elements(pr.equipos->'a') with ordinality t(x, o)) z group by v) y;
    select coalesce(jsonb_agg(v order by o), '[]') into b from (
      select v, min(o) o from (
        select case when (x #>> '{}')::bigint = p_jugador then to_jsonb(v_otro) else x end v, o
          from jsonb_array_elements(pr.equipos->'b') with ordinality t(x, o)) z
       where not (a @> jsonb_build_array(v)) group by v) y;
    update partidos set equipos = jsonb_build_object('a', a, 'b', b) where id = pr.id;
  end loop;

  delete from jugadores where id = p_jugador;
  if v_actual is not null then perform reacomodar(v_actual); end if;
  return 'unido';
end $$;
revoke execute on function renombrar_jugador(bigint, text) from public, anon;
grant execute on function renombrar_jugador(bigint, text) to authenticated;

-- ---------- Borrar equipos (solo el organizador) ----------
create or replace function borrar_equipos(p_partido bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  update partidos set equipos = null where id = p_partido;
end $$;
revoke execute on function borrar_equipos(bigint) from public, anon;
grant execute on function borrar_equipos(bigint) to authenticated;

-- ---------- Resultado de cada partido y ganados/perdidos ----------
alter table partidos add column if not exists resultado text;
alter table partidos drop constraint if exists partidos_resultado_check;
alter table partidos add constraint partidos_resultado_check check (resultado in ('a', 'b', 'empate'));

-- p_resultado: 'a' = ganó Pecheras, 'b' = ganó Sin pechera, 'empate', o null para borrarlo
create or replace function cargar_resultado(p_partido bigint, p_resultado text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  if p_resultado is not null and p_resultado not in ('a', 'b', 'empate') then
    raise exception 'Resultado inválido';
  end if;
  if p_resultado is not null and not exists (select 1 from partidos where id = p_partido and equipos is not null) then
    raise exception 'Primero tienen que estar armados los equipos';
  end if;
  update partidos set resultado = p_resultado where id = p_partido;
end $$;
revoke execute on function cargar_resultado(bigint, text) from public, anon;
grant execute on function cargar_resultado(bigint, text) to authenticated;

-- Estadísticas con ganados y perdidos (según el equipo en el que jugó cada uno)
create or replace view estadisticas as
with jugados as (
  select id, fecha from partidos where estado <> 'cancelado' and fin_partido(fecha, hora) <= ahora()
)
select j.id,
       j.nombre,
       count(i.jugador_id) filter (where i.estado = 'anotado')                      as jugados,
       count(i.jugador_id) filter (where i.estado = 'no_va')                        as no_fue,
       (select count(*) from bajas b where b.jugador_id = j.id)                     as bajas,
       max(p.fecha) filter (where i.estado = 'anotado')                             as ultimo,
       (select count(*) from jugados q
         where q.fecha >= (select min(p2.fecha) from inscripciones i2
                             join jugados p2 on p2.id = i2.partido_id
                            where i2.jugador_id = j.id))                             as posibles,
       (select count(*) from partidos x
         where x.estado <> 'cancelado' and x.resultado in ('a', 'b')
           and coalesce(x.equipos -> x.resultado, '[]') @> jsonb_build_array(j.id))  as ganados,
       (select count(*) from partidos x
         where x.estado <> 'cancelado' and x.resultado in ('a', 'b')
           and coalesce(x.equipos -> (case x.resultado when 'a' then 'b' else 'a' end), '[]')
               @> jsonb_build_array(j.id))                                           as perdidos
  from jugadores j
  left join (inscripciones i join jugados p on p.id = i.partido_id) on i.jugador_id = j.id
 group by j.id, j.nombre;
grant select on estadisticas to anon, authenticated;

-- ---------- Cuentas del tercer tiempo ----------

-- Partido del tercer tiempo: el abierto, o el último jugado hace menos de 2 días
create or replace function partido_comida() returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(partido_actual(),
    (select id from partidos
      where estado <> 'cancelado'
        and fecha + coalesce(nullif(hora, '')::time, '21:00'::time) + interval '48 hours' > ahora()
      order by fecha desc, id desc limit 1))
$$;

create or replace function exigir_partido_comida() returns bigint
language plpgsql stable security definer set search_path = public as $$
declare v bigint := partido_comida();
begin
  if v is null then raise exception 'No hay un tercer tiempo abierto'; end if;
  return v;
end $$;

-- "Me quedo a comer" ahora funciona también después del partido
create or replace function comer(p_nombre text, p_si boolean, p_clave uuid default null) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_p bigint := exigir_partido_comida();
  yo record;
begin
  select * into yo from identificar(p_nombre, p_clave);
  if p_si then
    insert into comida (partido_id, jugador_id) values (v_p, yo.o_jugador) on conflict do nothing;
  else
    if not yo.o_valido then raise exception 'Solo te podés sacar desde el celular con el que te anotaste.'; end if;
    delete from comida where partido_id = v_p and jugador_id = yo.o_jugador;
  end if;
  return json_build_object('clave', yo.o_clave, 'jugador', yo.o_jugador);
end $$;

-- Sumar al tercer tiempo a alguien que no se anotó (lo puede hacer cualquiera)
create or replace function sumar_a_comida(p_nombre text) returns void
language plpgsql security definer set search_path = public as $$
declare v_p bigint := exigir_partido_comida();
begin
  insert into comida (partido_id, jugador_id) values (v_p, jugador_por_nombre(p_nombre))
  on conflict do nothing;
end $$;

-- Gastos del tercer tiempo
create table if not exists gastos (
  id           bigint generated always as identity primary key,
  partido_id   bigint not null references partidos(id) on delete cascade,
  jugador_id   bigint not null references jugadores(id) on delete cascade,   -- quién puso la plata
  monto        int not null check (monto between 1 and 10000000),
  detalle      text not null default '' check (char_length(detalle) <= 60),
  dispositivo  text not null default '',                                     -- quién lo cargó (no se muestra)
  creado       timestamptz not null default now()
);
create index if not exists gastos_partido on gastos (partido_id);
alter table gastos enable row level security;
drop policy if exists "ver gastos" on gastos;
create policy "ver gastos" on gastos for select using (true);
revoke all on gastos from anon, authenticated;
grant select (id, partido_id, jugador_id, monto, detalle, creado) on gastos to anon, authenticated;

create or replace function agregar_gasto(p_pagador text, p_monto int, p_detalle text, p_dispositivo text) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_p bigint := exigir_partido_comida();
  v_j bigint;
  v_id bigint;
begin
  if coalesce(p_monto, 0) < 1 or p_monto > 10000000 then raise exception 'Poné un monto válido'; end if;
  v_j := jugador_por_nombre(p_pagador);
  -- El que puso plata entra en la división
  insert into comida (partido_id, jugador_id) values (v_p, v_j) on conflict do nothing;
  insert into gastos (partido_id, jugador_id, monto, detalle, dispositivo)
  values (v_p, v_j, p_monto, left(trim(coalesce(p_detalle, '')), 60), left(coalesce(p_dispositivo, ''), 64))
  returning id into v_id;
  return v_id;
end $$;

-- Borrar un gasto: quien lo cargó (desde ese celular) o el organizador
create or replace function borrar_gasto(p_gasto bigint, p_dispositivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from gastos
   where id = p_gasto
     and (es_admin() or (char_length(coalesce(p_dispositivo, '')) >= 8 and dispositivo = p_dispositivo));
  if not found then raise exception 'Solo quien cargó ese gasto o el organizador lo puede borrar.'; end if;
end $$;

revoke execute on function partido_comida(), exigir_partido_comida() from public, anon, authenticated;
revoke execute on function sumar_a_comida(text), agregar_gasto(text, int, text, text), borrar_gasto(bigint, text) from public;
grant execute on function sumar_a_comida(text), agregar_gasto(text, int, text, text), borrar_gasto(bigint, text),
                          comer(text, boolean, uuid) to anon, authenticated;

-- ---------- Estado del partido (se juega / consultando / suspendido) ----------
alter table partidos add column if not exists juego text not null default 'se_juega';
alter table partidos drop constraint if exists partidos_juego_check;
alter table partidos add constraint partidos_juego_check check (juego in ('se_juega', 'consultando'));

-- p_estado: 'se_juega', 'consultando' o 'suspendido'
create or replace function estado_juego(p_partido bigint, p_estado text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  if p_estado = 'suspendido' then
    update partidos set estado = 'cancelado' where id = p_partido;
  elsif p_estado in ('se_juega', 'consultando') then
    update partidos set estado = 'abierto', juego = p_estado where id = p_partido;
  else
    raise exception 'Estado inválido';
  end if;
end $$;
revoke execute on function estado_juego(bigint, text) from public, anon;
grant execute on function estado_juego(bigint, text) to authenticated;

-- =====================================================================
-- ===== Actualización 8: tercer tiempo cuando se suspende =====
alter table partidos add column if not exists comida_sigue boolean;   -- null = a confirmar, true = sigue, false = también suspendido

-- El tercer tiempo vale para el partido abierto, o el último de los 2 días (si se suspendió, solo si el tercer tiempo sigue)
create or replace function partido_comida() returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(partido_actual(),
    (select id from partidos
      where (estado <> 'cancelado' or comida_sigue is true)
        and fecha + coalesce(nullif(hora, '')::time, '21:00'::time) + interval '48 hours' > ahora()
      order by fecha desc, id desc limit 1))
$$;
revoke execute on function partido_comida() from public, anon, authenticated;

-- Al suspender, el tercer tiempo queda "a confirmar" hasta que elijas
create or replace function estado_juego(p_partido bigint, p_estado text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  if p_estado = 'suspendido' then
    update partidos set estado = 'cancelado', comida_sigue = null where id = p_partido;
  elsif p_estado in ('se_juega', 'consultando') then
    update partidos set estado = 'abierto', juego = p_estado, comida_sigue = null where id = p_partido;
  else
    raise exception 'Estado inválido';
  end if;
end $$;
revoke execute on function estado_juego(bigint, text) from public, anon;
grant execute on function estado_juego(bigint, text) to authenticated;

create or replace function tercer_tiempo_sigue(p_partido bigint, p_sigue boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  update partidos set comida_sigue = p_sigue where id = p_partido and estado = 'cancelado';
  if not found then raise exception 'Primero suspendé el partido'; end if;
end $$;
revoke execute on function tercer_tiempo_sigue(bigint, boolean) from public, anon;
grant execute on function tercer_tiempo_sigue(bigint, boolean) to authenticated;

-- ===== Actualización 9: encuestas y sugerencias =====
-- ---------- Encuestas ----------
create table if not exists encuestas (
  id          bigint generated always as identity primary key,
  pregunta    text not null check (char_length(pregunta) between 3 and 120),
  opciones    jsonb not null check (jsonb_typeof(opciones) = 'array' and jsonb_array_length(opciones) between 2 and 8),
  creado_por  bigint references jugadores(id) on delete set null,
  dispositivo text not null default '',
  cerrada     boolean not null default false,
  cerrada_en  timestamptz,
  creado      timestamptz not null default now()
);
create table if not exists votos (
  encuesta_id bigint not null references encuestas(id) on delete cascade,
  dispositivo text not null check (char_length(dispositivo) between 4 and 64),
  jugador_id  bigint not null references jugadores(id) on delete cascade,
  opcion      int not null check (opcion between 0 and 7),
  creado      timestamptz not null default now(),
  primary key (encuesta_id, dispositivo)
);
alter table encuestas enable row level security;
alter table votos enable row level security;
drop policy if exists "ver encuestas" on encuestas;
create policy "ver encuestas" on encuestas for select using (true);
drop policy if exists "ver votos" on votos;
create policy "ver votos" on votos for select using (true);
-- El celular de cada uno no se muestra
revoke all on encuestas, votos from anon, authenticated;
grant select (id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado) on encuestas to anon, authenticated;
grant select (encuesta_id, jugador_id, opcion, creado) on votos to anon, authenticated;

create or replace function crear_encuesta(p_pregunta text, p_opciones jsonb, p_nombre text, p_dispositivo text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_ops jsonb := '[]'; v_o text; v_j bigint;
begin
  if char_length(trim(coalesce(p_pregunta, ''))) < 3 then raise exception 'Escribí la pregunta'; end if;
  if char_length(coalesce(p_dispositivo, '')) < 4 then raise exception 'No se pudo identificar el celular'; end if;
  if jsonb_typeof(p_opciones) <> 'array' then raise exception 'Opciones inválidas'; end if;
  for v_o in select trim(x) from jsonb_array_elements_text(p_opciones) x loop
    if v_o <> '' then v_ops := v_ops || to_jsonb(left(v_o, 60)); end if;
  end loop;
  if jsonb_array_length(v_ops) < 2 then raise exception 'Poné al menos 2 opciones'; end if;
  if jsonb_array_length(v_ops) > 8 then raise exception 'Máximo 8 opciones'; end if;
  if (select count(*) from encuestas where not cerrada) >= 10 then raise exception 'Hay muchas encuestas abiertas. Cerrá alguna primero.'; end if;
  if (select count(*) from encuestas where dispositivo = p_dispositivo and creado > now() - interval '1 day') >= 5 then
    raise exception 'Ya creaste varias encuestas hoy'; end if;
  v_j := case when char_length(trim(coalesce(p_nombre, ''))) >= 2 then jugador_por_nombre(p_nombre) end;
  insert into encuestas (pregunta, opciones, creado_por, dispositivo)
  values (left(trim(p_pregunta), 120), v_ops, v_j, p_dispositivo) returning id into v_id;
  return v_id;
end $$;

create or replace function votar(p_encuesta bigint, p_opcion int, p_nombre text, p_dispositivo text) returns void
language plpgsql security definer set search_path = public as $$
declare e record;
begin
  select * into e from encuestas where id = p_encuesta;
  if e is null then raise exception 'Esa encuesta ya no existe'; end if;
  if e.cerrada then raise exception 'La encuesta está cerrada'; end if;
  if p_opcion is null or p_opcion < 0 or p_opcion >= jsonb_array_length(e.opciones) then raise exception 'Opción inválida'; end if;
  if char_length(coalesce(p_dispositivo, '')) < 4 then raise exception 'No se pudo identificar el celular'; end if;
  insert into votos (encuesta_id, dispositivo, jugador_id, opcion)
  values (p_encuesta, p_dispositivo, jugador_por_nombre(p_nombre), p_opcion)
  on conflict (encuesta_id, dispositivo) do update set opcion = excluded.opcion, jugador_id = excluded.jugador_id, creado = now();
end $$;

create or replace function quitar_voto(p_encuesta bigint, p_dispositivo text) returns void
language sql security definer set search_path = public as $$
  delete from votos where encuesta_id = p_encuesta and dispositivo = p_dispositivo
    and not exists (select 1 from encuestas where id = p_encuesta and cerrada);
$$;

-- Qué votó este celular y qué encuestas creó (para mostrarle sus botones)
create or replace function mis_encuestas(p_dispositivo text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'votos', coalesce((select json_object_agg(encuesta_id, opcion) from votos where dispositivo = p_dispositivo), '{}'::json),
    'creadas', coalesce((select json_agg(id) from encuestas where dispositivo = p_dispositivo and char_length(p_dispositivo) >= 4), '[]'::json))
$$;

-- Cerrar, reabrir o borrar: el organizador o quien la creó
create or replace function cerrar_encuesta(p_encuesta bigint, p_cerrada boolean, p_dispositivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update encuestas set cerrada = p_cerrada, cerrada_en = case when p_cerrada then now() end
   where id = p_encuesta and (es_admin() or (dispositivo = p_dispositivo and char_length(coalesce(p_dispositivo, '')) >= 4));
  if not found then raise exception 'Solo quien la creó o el organizador'; end if;
end $$;
create or replace function borrar_encuesta(p_encuesta bigint, p_dispositivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from encuestas
   where id = p_encuesta and (es_admin() or (dispositivo = p_dispositivo and char_length(coalesce(p_dispositivo, '')) >= 4));
  if not found then raise exception 'Solo quien la creó o el organizador'; end if;
end $$;

revoke execute on function crear_encuesta(text, jsonb, text, text), votar(bigint, int, text, text), quitar_voto(bigint, text),
  mis_encuestas(text), cerrar_encuesta(bigint, boolean, text), borrar_encuesta(bigint, text) from public;
grant execute on function crear_encuesta(text, jsonb, text, text), votar(bigint, int, text, text), quitar_voto(bigint, text),
  mis_encuestas(text), cerrar_encuesta(bigint, boolean, text), borrar_encuesta(bigint, text) to anon, authenticated;

-- ---------- Sugerencias (solo las ve el organizador) ----------
create table if not exists sugerencias (
  id          bigint generated always as identity primary key,
  texto       text not null check (char_length(texto) between 3 and 500),
  nombre      text not null default '' check (char_length(nombre) <= 40),
  dispositivo text not null default '',
  leida       boolean not null default false,
  creado      timestamptz not null default now()
);
alter table sugerencias enable row level security;
drop policy if exists "solo el organizador" on sugerencias;
create policy "solo el organizador" on sugerencias for all using (es_admin()) with check (es_admin());
revoke all on sugerencias from anon, authenticated;
grant select (id, texto, nombre, leida, creado), update (leida), delete on sugerencias to authenticated;

create or replace function enviar_sugerencia(p_texto text, p_nombre text, p_dispositivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if char_length(trim(coalesce(p_texto, ''))) < 3 then raise exception 'Escribí tu sugerencia'; end if;
  if (select count(*) from sugerencias where dispositivo = coalesce(p_dispositivo, '') and creado > now() - interval '1 day') >= 5 then
    raise exception 'Ya mandaste varias hoy. Gracias, mañana podés mandar más.'; end if;
  insert into sugerencias (texto, nombre, dispositivo)
  values (left(trim(p_texto), 500), left(trim(coalesce(p_nombre, '')), 40), left(coalesce(p_dispositivo, ''), 64));
end $$;
revoke execute on function enviar_sugerencia(text, text, text) from public;
grant execute on function enviar_sugerencia(text, text, text) to anon, authenticated;

-- ===== Actualización 10: aviso de pago, celulares y nombres =====
alter table inscripciones add column if not exists aviso_pago boolean not null default false;

-- El jugador avisa (o des-avisa) que transfirió. Solo desde el celular con el que se anotó.
create or replace function avisar_pago(p_nombre text, p_clave uuid, p_si boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_p bigint := coalesce(partido_actual(),
    (select id from partidos where estado <> 'cancelado'
       and fecha + coalesce(nullif(hora, '')::time, '21:00'::time) + interval '48 hours' > ahora()
     order by fecha desc, id desc limit 1));
  yo record;
begin
  if v_p is null then raise exception 'No hay partido para pagar'; end if;
  select * into yo from identificar(p_nombre, p_clave);
  if not yo.o_valido then raise exception 'Avisá desde el celular con el que te anotaste'; end if;
  update inscripciones set aviso_pago = p_si
   where partido_id = v_p and jugador_id = yo.o_jugador and estado = 'anotado' and not pago;
  if not found then raise exception 'No estás anotado o ya figura como pagado'; end if;
end $$;
revoke execute on function avisar_pago(text, uuid, boolean) from public;
grant execute on function avisar_pago(text, uuid, boolean) to anon, authenticated;

-- ---------- Sugerencias: ver desde qué celular la mandaron ----------
alter table sugerencias add column if not exists equipo text not null default '';

drop function if exists enviar_sugerencia(text, text, text);
create or replace function enviar_sugerencia(p_texto text, p_nombre text, p_dispositivo text, p_equipo text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if char_length(trim(coalesce(p_texto, ''))) < 3 then raise exception 'Escribí tu sugerencia'; end if;
  if (select count(*) from sugerencias where dispositivo = coalesce(p_dispositivo, '') and creado > now() - interval '1 day') >= 5 then
    raise exception 'Ya mandaste varias hoy. Gracias, mañana podés mandar más.'; end if;
  insert into sugerencias (texto, nombre, dispositivo, equipo)
  values (left(trim(p_texto), 500), left(trim(coalesce(p_nombre, '')), 40), left(coalesce(p_dispositivo, ''), 64), left(coalesce(p_equipo, ''), 80));
end $$;
revoke execute on function enviar_sugerencia(text, text, text, text) from public;
grant execute on function enviar_sugerencia(text, text, text, text) to anon, authenticated;

-- Solo el organizador: cada sugerencia con los datos del celular que la mandó
create or replace function sugerencias_admin() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform exigir_admin();
  return coalesce((select json_agg(x order by x.id desc) from (
    select s.id, s.texto, s.nombre, s.leida, s.creado, s.equipo,
           s.dispositivo as cel_disp,
           c.etiqueta as cel_etiqueta,
           (select j.nombre from jugadores j where j.id = c.jugador_id) as cel_dueno,
           (select string_agg(distinct j.nombre, ', ') from registros r join jugadores j on j.id = r.jugador_id
             where r.dispositivo = s.dispositivo and s.dispositivo <> '' and r.accion <> 'amigo') as cel_nombres
      from sugerencias s left join celulares c on c.dispositivo = s.dispositivo and s.dispositivo <> ''
     order by s.id desc limit 100) x), '[]'::json);
end $$;
revoke execute on function sugerencias_admin() from public, anon;
grant execute on function sugerencias_admin() to authenticated;

-- ---------- Borrar los datos de un celular (nombre, dueño y desde dónde se anotó) ----------
create or replace function borrar_celular(p_dispositivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  delete from celulares where dispositivo = p_dispositivo;
  delete from registros where dispositivo = p_dispositivo;
end $$;
revoke execute on function borrar_celular(text) from public, anon;
grant execute on function borrar_celular(text) to authenticated;

-- ---------- Borrar un nombre del todo (con sus partidos, estadísticas y gastos) ----------
create or replace function borrar_jugador(p_jugador bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  delete from jugadores where id = p_jugador;
  if not found then raise exception 'Ese nombre ya no existe'; end if;
end $$;
revoke execute on function borrar_jugador(bigint) from public, anon;
grant execute on function borrar_jugador(bigint) to authenticated;

-- ===== Actualización 11: editar y reiniciar estadísticas =====
alter table config add column if not exists stats_desde date;   -- null = cuenta todos los partidos

create table if not exists ajustes_stats (
  jugador_id  bigint primary key references jugadores(id) on delete cascade,
  jugados     int not null default 0,
  ganados     int not null default 0,
  perdidos    int not null default 0,
  actualizado timestamptz not null default now()
);
alter table ajustes_stats enable row level security;
drop policy if exists "solo el organizador" on ajustes_stats;
create policy "solo el organizador" on ajustes_stats for all using (es_admin()) with check (es_admin());
revoke all on ajustes_stats from anon, authenticated;

-- Las estadísticas cuentan desde stats_desde y suman los ajustes a mano
drop view if exists estadisticas;
create view estadisticas as
with cfg as (select coalesce((select stats_desde from config where id = 1), '-infinity'::date) as desde),
jugados as (
  select id, fecha from partidos, cfg
   where estado <> 'cancelado' and fin_partido(fecha, hora) <= ahora() and fecha >= cfg.desde
)
select j.id,
       j.nombre,
       (count(i.jugador_id) filter (where i.estado = 'anotado')) + coalesce(a.jugados, 0)   as jugados,
       count(i.jugador_id) filter (where i.estado = 'no_va')                                as no_fue,
       (select count(*) from bajas b join partidos pb on pb.id = b.partido_id, cfg
         where b.jugador_id = j.id and pb.fecha >= cfg.desde)                               as bajas,
       max(p.fecha) filter (where i.estado = 'anotado')                                     as ultimo,
       (select count(*) from jugados q
         where q.fecha >= (select min(p2.fecha) from inscripciones i2
                             join jugados p2 on p2.id = i2.partido_id
                            where i2.jugador_id = j.id)) + coalesce(a.jugados, 0)           as posibles,
       (select count(*) from partidos x, cfg
         where x.estado <> 'cancelado' and x.resultado in ('a', 'b') and x.fecha >= cfg.desde
           and coalesce(x.equipos -> x.resultado, '[]') @> jsonb_build_array(j.id)) + coalesce(a.ganados, 0) as ganados,
       (select count(*) from partidos x, cfg
         where x.estado <> 'cancelado' and x.resultado in ('a', 'b') and x.fecha >= cfg.desde
           and coalesce(x.equipos -> (case x.resultado when 'a' then 'b' else 'a' end), '[]')
               @> jsonb_build_array(j.id)) + coalesce(a.perdidos, 0)                        as perdidos,
       coalesce(a.jugados, 0)  as aj_jugados,
       coalesce(a.ganados, 0)  as aj_ganados,
       coalesce(a.perdidos, 0) as aj_perdidos
  from jugadores j
  left join ajustes_stats a on a.jugador_id = j.id
  left join (inscripciones i join jugados p on p.id = i.partido_id) on i.jugador_id = j.id
 group by j.id, j.nombre, a.jugados, a.ganados, a.perdidos;
grant select on estadisticas to anon, authenticated;

-- Guardar el ajuste a mano de un jugador (lo que se suma o resta a lo que cuenta la app)
create or replace function ajustar_stats(p_jugador bigint, p_jugados int, p_ganados int, p_perdidos int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  if coalesce(p_jugados, 0) = 0 and coalesce(p_ganados, 0) = 0 and coalesce(p_perdidos, 0) = 0 then
    delete from ajustes_stats where jugador_id = p_jugador;
  else
    insert into ajustes_stats (jugador_id, jugados, ganados, perdidos)
    values (p_jugador, coalesce(p_jugados, 0), coalesce(p_ganados, 0), coalesce(p_perdidos, 0))
    on conflict (jugador_id) do update set jugados = excluded.jugados, ganados = excluded.ganados, perdidos = excluded.perdidos, actualizado = now();
  end if;
end $$;

-- Reiniciar: cuenta desde hoy y borra los ajustes. Devuelve una copia para poder deshacer.
create or replace function reiniciar_stats() returns json
language plpgsql security definer set search_path = public as $$
declare v json;
begin
  perform exigir_admin();
  select json_build_object('desde', (select stats_desde from config where id = 1),
                           'ajustes', coalesce((select json_agg(row_to_json(a)) from ajustes_stats a), '[]'::json)) into v;
  -- Si el partido de hoy ya se jugó, se empieza a contar desde mañana
  update config set stats_desde = case when exists (select 1 from partidos where fecha = hoy() and estado <> 'cancelado' and fin_partido(fecha, hora) <= ahora())
                                       then hoy() + 1 else hoy() end where id = 1;
  delete from ajustes_stats;
  return v;
end $$;

-- Deshacer el reinicio (o volver a contar desde siempre con p_copia = '{"desde": null, "ajustes": null}')
create or replace function restaurar_stats(p_copia json) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  update config set stats_desde = nullif(p_copia ->> 'desde', '')::date where id = 1;
  if json_typeof(p_copia -> 'ajustes') = 'array' then
    delete from ajustes_stats;
    insert into ajustes_stats (jugador_id, jugados, ganados, perdidos)
    select (x ->> 'jugador_id')::bigint, (x ->> 'jugados')::int, (x ->> 'ganados')::int, (x ->> 'perdidos')::int
      from json_array_elements(p_copia -> 'ajustes') x
     where exists (select 1 from jugadores where id = (x ->> 'jugador_id')::bigint);
  end if;
end $$;

revoke execute on function ajustar_stats(bigint, int, int, int), reiniciar_stats(), restaurar_stats(json) from public, anon;
grant execute on function ajustar_stats(bigint, int, int, int), reiniciar_stats(), restaurar_stats(json) to authenticated;

-- ===== Actualización 12: multi-grupo =====
-- ---------- 1. Un rol dueño de todo, que SIEMPRE respeta el grupo ----------
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'app_owner') then
    create role app_owner nologin nobypassrls;
  end if;
end $$;
grant app_owner to current_user;
grant usage, create on schema public to app_owner;
grant usage on schema auth to app_owner;
grant execute on function auth.uid() to app_owner;

-- ---------- 2. Los grupos ----------
create table if not exists grupos (
  id         bigint generated always as identity primary key,
  slug       text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  nombre     text not null check (char_length(nombre) between 2 and 40),
  owner      uuid unique,                       -- el organizador (un grupo por mail)
  activo     boolean not null default true,
  pagado_en  timestamptz,
  creado     timestamptz not null default now()
);
-- Tu grupo: el primero, con tu usuario de organizador
insert into grupos (slug, nombre, owner, activo, pagado_en)
select 'jueves', coalesce((select nombre from config limit 1), 'Fútbol de los jueves'),
       (select user_id from admins limit 1), true, now()
 where not exists (select 1 from grupos);

alter table grupos enable row level security;
drop policy if exists "app lee grupos" on grupos;
create policy "app lee grupos" on grupos for select to app_owner using (true);
drop policy if exists "app crea grupos" on grupos;
create policy "app crea grupos" on grupos for insert to app_owner with check (owner = auth.uid());
drop policy if exists "app edita grupos" on grupos;
create policy "app edita grupos" on grupos for update to app_owner using (owner = auth.uid()) with check (owner = auth.uid());
revoke all on grupos from anon, authenticated;
grant select, insert, update on grupos to app_owner;

-- El grupo de cada pedido: el del link (?g=…). Sin link: el del organizador que entró, o el primero.
create or replace function grupo_actual() returns bigint
language plpgsql stable security definer set search_path = public as $$
declare h json; s text;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  s := lower(nullif(trim(h ->> 'x-grupo'), ''));
  if s is not null then
    return (select id from grupos where slug = s and (activo or owner = auth.uid()));
  end if;
  return coalesce((select id from grupos where owner = auth.uid()), (select min(id) from grupos));
end $$;
grant execute on function grupo_actual() to anon, authenticated, app_owner;

-- ---------- 3. Cada tabla con su grupo ----------
do $$
declare t text;
begin
  foreach t in array array['config','jugadores','claves','partidos','inscripciones','bajas','comida','registros',
                           'celulares','gastos','encuestas','votos','sugerencias','ajustes_stats'] loop
    execute format('alter table %I add column if not exists grupo_id bigint references grupos(id) on delete cascade', t);
    execute format('update %I set grupo_id = (select min(id) from grupos) where grupo_id is null', t);
    execute format('alter table %I alter column grupo_id set not null', t);
    execute format('alter table %I alter column grupo_id set default grupo_actual()', t);
    execute format('create index if not exists %I on %I (grupo_id)', t || '_grupo_idx', t);
  end loop;
end $$;

-- config: una fila por grupo (todas con id = 1, así las funciones de siempre siguen andando)
alter table config drop constraint if exists config_id_check;
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'config_pkey'
              and pg_get_constraintdef(oid) not like '%grupo_id%') then
    alter table config drop constraint config_pkey;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'config_pkey') then
    alter table config add constraint config_pkey primary key (grupo_id);
  end if;
end $$;

-- El mismo nombre puede estar en dos grupos distintos
drop index if exists jugadores_nombre_unico;
create unique index if not exists jugadores_nombre_grupo on jugadores (grupo_id, lower(nombre));

-- El mismo celular puede estar en dos grupos distintos
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'celulares_pkey'
              and pg_get_constraintdef(oid) not like '%grupo_id%') then
    alter table celulares drop constraint celulares_pkey;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'celulares_pkey') then
    alter table celulares add constraint celulares_pkey primary key (grupo_id, dispositivo);
  end if;
end $$;
do $$
declare r record;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prokind = 'f'
              and pg_get_functiondef(p.oid) like '%on conflict (dispositivo)%' loop
    execute replace(pg_get_functiondef(r.oid), 'on conflict (dispositivo)', 'on conflict (grupo_id, dispositivo)');
  end loop;
end $$;

-- ---------- 4. Organizador = dueño del grupo ----------
create or replace function es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from grupos where id = grupo_actual() and owner = auth.uid())
$$;

-- ---------- 5. Reglas: cada uno ve solo su grupo ----------
do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public'
            and tablename in ('config','jugadores','claves','partidos','inscripciones','bajas','comida','registros',
                              'celulares','gastos','encuestas','votos','sugerencias','ajustes_stats') loop
    execute format('drop policy %I on %I', r.policyname, r.tablename);
  end loop;
end $$;

do $$
declare t text;
begin
  foreach t in array array['config','jugadores','claves','partidos','inscripciones','bajas','comida','registros',
                           'celulares','gastos','encuestas','votos','sugerencias','ajustes_stats'] loop
    execute format('alter table %I enable row level security', t);
    -- Las funciones de la app trabajan solo dentro del grupo
    execute format('create policy "app: solo su grupo" on %I for all to app_owner
                      using (grupo_id = (select grupo_actual())) with check (grupo_id = (select grupo_actual()))', t);
  end loop;
  -- Lo que ven los jugadores de su grupo
  foreach t in array array['config','jugadores','partidos','inscripciones','bajas','comida','gastos','encuestas','votos'] loop
    execute format('create policy "ver su grupo" on %I for select to anon, authenticated
                      using (grupo_id = (select grupo_actual()))', t);
  end loop;
  -- Lo que ve solo el organizador de ese grupo
  foreach t in array array['celulares','sugerencias','ajustes_stats'] loop
    execute format('create policy "organizador de su grupo" on %I for all to authenticated
                      using (grupo_id = (select grupo_actual()) and es_admin())
                      with check (grupo_id = (select grupo_actual()) and es_admin())', t);
  end loop;
end $$;
create policy "organizador ve los celulares" on registros for select to authenticated
  using (grupo_id = (select grupo_actual()) and es_admin());
create policy "organizador edita su config" on config for update to authenticated
  using (grupo_id = (select grupo_actual()) and es_admin())
  with check (grupo_id = (select grupo_actual()) and es_admin());
-- Al crear un grupo nuevo, su configuración se guarda aunque todavía no sea "el grupo del pedido"
drop policy if exists "app: solo su grupo" on config;
create policy "app: solo su grupo" on config for all to app_owner
  using (grupo_id = (select grupo_actual()))
  with check (grupo_id = (select grupo_actual())
              or exists (select 1 from grupos g where g.id = grupo_id and g.owner = auth.uid()));

-- ---------- 6. Crear un grupo nuevo (para los organizadores que se registran) ----------
create or replace function slug_libre(p_slug text) returns boolean
language sql stable security definer set search_path = public as $$
  select lower(p_slug) ~ '^[a-z0-9][a-z0-9-]{2,39}$'
     and lower(p_slug) not in ('admin','api','www','demo','ayuda','soporte','jugadores','inicio','app','futbol')
     and not exists (select 1 from grupos where slug = lower(p_slug))
$$;

create or replace function crear_grupo(p_slug text, p_nombre text) returns text
language plpgsql security definer set search_path = public as $$
declare v_id bigint; s text := lower(trim(p_slug));
begin
  if auth.uid() is null then raise exception 'Entrá con tu cuenta primero'; end if;
  if exists (select 1 from grupos where owner = auth.uid()) then
    raise exception 'Tu mail ya tiene un grupo. Para otro grupo hay que registrarse con otro mail.';
  end if;
  if char_length(trim(coalesce(p_nombre, ''))) < 2 then raise exception 'Poné el nombre del grupo'; end if;
  if not slug_libre(s) then raise exception 'Ese link ya está en uso o no es válido. Probá con otro.'; end if;
  insert into grupos (slug, nombre, owner) values (s, left(trim(p_nombre), 40), auth.uid()) returning id into v_id;
  insert into config (grupo_id, id, nombre, cupo, precio, alias_pago) values (v_id, 1, left(trim(p_nombre), 40), 10, 0, '');
  return s;
end $$;

-- Datos del grupo de este link (para la página)
create or replace function mi_grupo() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('slug', g.slug, 'nombre', g.nombre, 'activo', g.activo, 'admin', g.owner = auth.uid() and auth.uid() is not null,
                           'mio', (select slug from grupos where owner = auth.uid()))
    from grupos g where g.id = grupo_actual()
  union all
  select json_build_object('slug', null, 'nombre', null, 'activo', false, 'admin', false,
                           'mio', (select slug from grupos where owner = auth.uid()))
   where grupo_actual() is null
  limit 1
$$;

revoke execute on function slug_libre(text), mi_grupo() from public;
grant execute on function slug_libre(text), mi_grupo() to anon, authenticated;
revoke execute on function crear_grupo(text, text) from public, anon;
grant execute on function crear_grupo(text, text) to authenticated;

-- ---------- 7. Todo pasa a ser del rol que respeta el grupo ----------
-- (al final de cada actualización futura se vuelve a correr esto)
create or replace function arreglar_duenos() returns void
language plpgsql set search_path = public as $$
declare r record;
begin
  for r in select c.relname, c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r', 'v') and c.relname not in ('grupos', 'admins') loop
    execute format('alter %s %I owner to app_owner', case r.relkind when 'v' then 'view' else 'table' end, r.relname);
    if r.relkind = 'r' then execute format('alter table %I force row level security', r.relname); end if;
  end loop;
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prokind = 'f' and p.proname <> 'arreglar_duenos' loop
    execute format('alter function %s owner to app_owner', r.f);
  end loop;
end $$;
revoke execute on function arreglar_duenos() from public, anon, authenticated;
select arreglar_duenos();

-- ============================================================
-- Actualización 13: arreglo de la 12 para Supabase.
-- En Supabase, el rol "app_owner" no puede entrar al esquema "auth",
-- así que todo daba "permission denied for schema auth".
-- Acá cambiamos auth.uid() por yo(), que lee lo mismo (quién está logueado)
-- sin tocar el esquema auth. Se puede correr más de una vez.
-- ============================================================

create or replace function public.yo() returns uuid language sql stable as $$
  select nullif(coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  ), '')::uuid
$$;
grant execute on function public.yo() to anon, authenticated, app_owner;

-- Funciones: reemplazar auth.uid() por yo()
do $$
declare f record; def text;
begin
  for f in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and p.proname <> 'yo'
      and (case when p.prokind = 'f' then pg_get_functiondef(p.oid) end) like '%auth.uid()%'
  loop
    def := replace(pg_get_functiondef(f.oid), 'auth.uid()', 'public.yo()');
    execute def;
  end loop;
end $$;

-- Reglas de acceso (policies) de las tablas: lo mismo
do $$
declare p record; q text;
begin
  for p in
    select * from pg_policies
    where schemaname = 'public'
      and (coalesce(qual, '') like '%auth.uid()%' or coalesce(with_check, '') like '%auth.uid()%')
  loop
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    q := format('create policy %I on %I.%I as %s for %s to %s', p.policyname, p.schemaname, p.tablename,
                p.permissive, p.cmd,
                (select string_agg(case when r = 'public' then 'public' else quote_ident(r) end, ', ') from unnest(p.roles) r));
    if p.qual is not null then q := q || ' using (' || replace(p.qual, 'auth.uid()', 'public.yo()') || ')'; end if;
    if p.with_check is not null then q := q || ' with check (' || replace(p.with_check, 'auth.uid()', 'public.yo()') || ')'; end if;
    execute q;
  end loop;
end $$;

-- Valores por defecto de columnas que usen auth.uid()
do $$
declare c record;
begin
  for c in
    select table_name, column_name, column_default from information_schema.columns
    where table_schema = 'public' and column_default like '%auth.uid()%'
  loop
    execute format('alter table public.%I alter column %I set default %s', c.table_name, c.column_name,
                   replace(c.column_default, 'auth.uid()', 'public.yo()'));
  end loop;
end $$;

select arreglar_duenos();


-- ============================================================
-- Actualización 14: panel del dueño de la app.
-- El dueño es la cuenta que figura en "admins" (vos).
-- Ve todos los grupos, el mail de quien lo creó, si pagó y cuánto lo usan.
-- Puede marcar pagado y activar o desactivar grupos.
-- Se puede correr más de una vez.
-- ============================================================

alter table grupos add column if not exists email text;
alter table grupos add column if not exists nota text;
update grupos g set email = u.email from auth.users u where u.id = g.owner and g.email is null;

-- Guardar el mail de quien crea el grupo
create or replace function grupos_email() returns trigger language plpgsql as $$
begin
  if new.email is null then
    begin
      new.email := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email';
    exception when others then null;
    end;
  end if;
  return new;
end $$;
drop trigger if exists grupos_email on grupos;
create trigger grupos_email before insert on grupos for each row execute function grupos_email();

grant select on admins to app_owner;

create or replace function es_dueno() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = public.yo())
$$;
grant execute on function es_dueno() to anon, authenticated;

drop policy if exists "dueno edita grupos" on grupos;
create policy "dueno edita grupos" on grupos for update to app_owner
  using (exists (select 1 from admins where user_id = public.yo())) with check (true);

-- Lista de grupos para el panel del dueño
create or replace function dueno_grupos() returns json
language plpgsql volatile security definer set search_path = public as $$
declare g record; res json[] := '{}'; antes text := current_setting('request.headers', true);
  nj int; np int; ult date;
begin
  if not es_dueno() then raise exception 'Solo el dueño de la app puede ver esto'; end if;
  for g in select * from grupos order by creado desc, id desc loop
    -- Mira los datos de cada grupo como si entrara por su link
    perform set_config('request.headers', json_build_object('x-grupo', g.slug)::text, true);
    select count(*) into nj from jugadores;
    select count(*), max(fecha) into np, ult from partidos;
    res := res || json_build_object('id', g.id, 'slug', g.slug, 'nombre', g.nombre, 'email', g.email,
      'activo', g.activo, 'pagado_en', g.pagado_en, 'creado', g.creado, 'nota', g.nota,
      'mio', g.owner = public.yo(), 'jugadores', nj, 'partidos', np, 'ultimo', ult);
  end loop;
  perform set_config('request.headers', coalesce(antes, ''), true);
  return array_to_json(res);
end $$;

create or replace function dueno_grupo(p_id bigint, p_activo boolean, p_pagado boolean, p_nota text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_dueno() then raise exception 'Solo el dueño de la app puede hacer esto'; end if;
  update grupos set
    activo = coalesce(p_activo, activo),
    pagado_en = case when p_pagado is null then pagado_en when p_pagado then coalesce(pagado_en, now()) else null end,
    nota = coalesce(left(p_nota, 200), nota)
  where id = p_id;
  if not found then raise exception 'No encontré ese grupo'; end if;
end $$;

revoke execute on function dueno_grupos() from public, anon;
revoke execute on function dueno_grupo(bigint, boolean, boolean, text) from public, anon;
grant execute on function dueno_grupos() to authenticated;
grant execute on function dueno_grupo(bigint, boolean, boolean, text) to authenticated;

-- Colores de la app que elige cada organizador
alter table config add column if not exists tema text not null default 'verde';

select arreglar_duenos();


-- ============================================================
-- Actualización 15: cobro único con Mercado Pago.
-- Los grupos nuevos arrancan sin activar hasta que pagan.
-- Los grupos que ya existen no cambian.
-- Se puede correr más de una vez.
-- ============================================================

alter table grupos alter column activo set default false;
alter table grupos add column if not exists mp_pago text;

-- Registro de pagos que avisa Mercado Pago (solo lo escriben las funciones de Supabase)
create table if not exists pagos_app (
  id        bigint generated always as identity primary key,
  mp_pago   text not null unique,
  grupo_id  bigint references grupos(id) on delete set null,
  estado    text,
  monto     numeric,
  email     text,
  creado    timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
alter table pagos_app enable row level security;
revoke all on pagos_app from anon, authenticated;

-- Datos del grupo de este link. Si el grupo existe pero no está activo, lo avisa (pendiente).
drop function if exists mi_grupo();
create function mi_grupo() returns json
language plpgsql stable security definer set search_path = public as $$
declare g grupos; h json; s text; mio text;
begin
  mio := (select slug from grupos where owner = public.yo());
  select * into g from grupos where id = grupo_actual();
  if found then
    return json_build_object('slug', g.slug, 'nombre', g.nombre, 'activo', g.activo, 'pagado', g.pagado_en is not null,
                             'admin', public.yo() is not null and g.owner = public.yo(), 'mio', mio);
  end if;
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  s := lower(nullif(trim(h ->> 'x-grupo'), ''));
  if s is not null and exists (select 1 from grupos where slug = s) then
    return json_build_object('slug', null, 'pendiente', true, 'nombre', (select nombre from grupos where slug = s),
                             'activo', false, 'admin', false, 'mio', mio);
  end if;
  return json_build_object('slug', null, 'nombre', null, 'activo', false, 'admin', false, 'mio', mio);
end $$;
revoke execute on function mi_grupo() from public;
grant execute on function mi_grupo() to anon, authenticated;

select arreglar_duenos();


-- ============================================================
-- Actualización 16: sacarse del tercer tiempo (y bajarse) desde el mismo celular.
-- Problema: si alguien se anotó desde otro navegador (por ejemplo, el que se abre
-- dentro de WhatsApp), este celular no tenía su "clave" y no lo dejaba sacarse.
-- Ahora, si este celular ya se anotó antes con ese nombre, vale como su clave.
-- Se puede correr más de una vez.
-- ============================================================

-- ¿Este celular ya actuó como este jugador? (es su celular o se anotó desde acá)
create or replace function clave_por_celular(p_jugador bigint, p_dispositivo text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare d text := left(coalesce(p_dispositivo, ''), 64);
begin
  if p_jugador is null or char_length(d) < 8 then return null; end if;
  if exists (select 1 from celulares where dispositivo = d and jugador_id = p_jugador)
     or exists (select 1 from registros where dispositivo = d and jugador_id = p_jugador and accion in ('voy', 'come')) then
    return (select clave from claves where jugador_id = p_jugador);
  end if;
  return null;
end $$;
revoke execute on function clave_por_celular(bigint, text) from public, anon, authenticated;

-- Tercer tiempo con el celular
create or replace function comer_cel(p_nombre text, p_si boolean, p_clave uuid, p_dispositivo text) returns json
language plpgsql security definer set search_path = public as $$
declare v_j bigint; v_clave uuid;
begin
  select id into v_j from jugadores
   where lower(nombre) = lower(regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g'));
  v_clave := coalesce(clave_por_celular(v_j, p_dispositivo), p_clave);
  return comer(p_nombre, p_si, v_clave);
end $$;
revoke execute on function comer_cel(text, boolean, uuid, text) from public;
grant execute on function comer_cel(text, boolean, uuid, text) to anon, authenticated;

-- "Voy / No voy": además del celular asignado, vale el celular desde el que se anotó
do $$
declare def text; viejo text := 'if v_dueno is not null and v_dueno = v_j then';
begin
  def := pg_get_functiondef('responder_cel(text,text,uuid,text,text)'::regprocedure);
  if position(viejo in def) > 0 then
    execute replace(def, viejo, 'if v_j is not null and ((v_dueno is not null and v_dueno = v_j) or clave_por_celular(v_j, p_dispositivo) is not null) then');
  end if;
end $$;

select arreglar_duenos();


-- ============================================================
-- Actualización 17: posiciones de juego y equipos parejos.
-- - Cada jugador puede elegir una o varias posiciones al anotarse.
-- - Solo las ve (y las puede cambiar) el organizador.
-- - Los equipos se sortean parejos: un arquero por lado y las demás
--   posiciones repartidas mitad y mitad.
-- - El organizador puede sacar un titular y poner un suplente en su lugar.
-- Se puede correr más de una vez.
-- ============================================================

create table if not exists posiciones (
  jugador_id  bigint primary key references jugadores(id) on delete cascade,
  grupo_id    bigint not null references grupos(id) on delete cascade default grupo_actual(),
  pos         text[] not null default '{}',
  actualizado timestamptz not null default now(),
  constraint posiciones_validas check (pos <@ array['arquero','defensor','medio','delantero']::text[])
);
alter table posiciones enable row level security;
revoke all on posiciones from anon, authenticated;
grant select on posiciones to authenticated;
drop policy if exists "app: solo su grupo" on posiciones;
create policy "app: solo su grupo" on posiciones for all to app_owner
  using (grupo_id = (select grupo_actual())) with check (grupo_id = (select grupo_actual()));
drop policy if exists "organizador de su grupo" on posiciones;
create policy "organizador de su grupo" on posiciones for select to authenticated
  using (grupo_id = (select grupo_actual()) and es_admin());

-- Deja solo posiciones válidas, sin repetir
create or replace function limpiar_pos(p text[]) returns text[]
language sql immutable set search_path = public as $$
  select coalesce(array_agg(distinct x order by x), '{}')
    from unnest(coalesce(p, '{}'::text[])) x
   where x in ('arquero', 'defensor', 'medio', 'delantero')
$$;

-- El jugador guarda sus posiciones (desde el celular con el que se anotó)
create or replace function mis_posiciones(p_nombre text, p_clave uuid, p_pos text[], p_dispositivo text default '')
returns void language plpgsql security definer set search_path = public as $$
declare v_j bigint;
begin
  if char_length(trim(coalesce(p_nombre, ''))) < 2 then raise exception 'Poné tu nombre'; end if;
  v_j := jugador_por_nombre(p_nombre);   -- si es nuevo, lo crea (se guarda antes de anotarse)
  if not (exists (select 1 from claves where jugador_id = v_j and clave = p_clave)
          or clave_por_celular(v_j, p_dispositivo) is not null
          or not exists (select 1 from claves where jugador_id = v_j)) then
    raise exception 'Cambiá tus posiciones desde el celular con el que te anotaste.';
  end if;
  insert into posiciones (jugador_id, pos) values (v_j, limpiar_pos(p_pos))
  on conflict (jugador_id) do update set pos = excluded.pos, actualizado = now();
end $$;
revoke execute on function mis_posiciones(text, uuid, text[], text) from public;
grant execute on function mis_posiciones(text, uuid, text[], text) to anon, authenticated;

-- El organizador pone o corrige las posiciones de cualquiera
create or replace function admin_posiciones(p_jugador bigint, p_pos text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  if not exists (select 1 from jugadores where id = p_jugador) then raise exception 'No encontré ese jugador'; end if;
  insert into posiciones (jugador_id, pos) values (p_jugador, limpiar_pos(p_pos))
  on conflict (jugador_id) do update set pos = excluded.pos, actualizado = now();
end $$;
revoke execute on function admin_posiciones(bigint, text[]) from public, anon;
grant execute on function admin_posiciones(bigint, text[]) to authenticated;

-- Sorteo parejo por posición
-- 1) Arqueros: primero los que solo atajan, después los que también atajan. Uno por equipo.
-- 2) El resto juega en una de las posiciones que eligió (la que menos gente eligió).
-- 3) Cada grupo de posición se reparte mitad y mitad; el que sobra va al equipo con menos jugadores.
create or replace function sortear_interno(p_partido bigint) returns void
language plpgsql security definer set search_path = public as $$
declare
  r record; x text; rol text; mejor int; c int;
  cnt jsonb := '{}';                 -- cuántos eligieron cada posición
  roles jsonb := '{}';               -- jugador -> posición asignada
  arqs bigint[] := '{}';             -- arqueros elegidos (máx. 2)
  a jsonb := '[]'; b jsonb := '[]';
  ra int; rb int; n int := 0;
  grupo text;
begin
  -- Cuántos eligieron cada posición (sin contar arquero)
  for r in
    select i.jugador_id id, coalesce(p.pos, '{}') pos
      from inscripciones i left join posiciones p on p.jugador_id = i.jugador_id
     where i.partido_id = p_partido and i.estado = 'anotado'
  loop
    n := n + 1;
    foreach x in array r.pos loop
      if x <> 'arquero' then cnt := jsonb_set(cnt, array[x], to_jsonb(coalesce((cnt->>x)::int, 0) + 1)); end if;
    end loop;
  end loop;
  if n = 0 then update partidos set equipos = null where id = p_partido; return; end if;

  -- Dos arqueros: primero los que solo atajan, después los que también atajan (al azar)
  select coalesce(array_agg(id), '{}') into arqs from (
    select i.jugador_id id
      from inscripciones i join posiciones p on p.jugador_id = i.jugador_id
     where i.partido_id = p_partido and i.estado = 'anotado' and 'arquero' = any(p.pos)
     order by (p.pos = array['arquero']) desc, random()
     limit 2) s;

  -- Posición de cada uno
  for r in
    select i.jugador_id id, coalesce(p.pos, '{}') pos
      from inscripciones i left join posiciones p on p.jugador_id = i.jugador_id
     where i.partido_id = p_partido and i.estado = 'anotado'
  loop
    if r.id = any(arqs) or r.pos = array['arquero'] then
      rol := 'arquero';
    else
      rol := 'libre'; mejor := null;
      for x in select y from unnest(r.pos) y where y <> 'arquero' order by random() loop
        c := coalesce((cnt->>x)::int, 0);
        if mejor is null or c < mejor then mejor := c; rol := x; end if;
      end loop;
    end if;
    roles := jsonb_set(roles, array[r.id::text], to_jsonb(rol));
  end loop;

  -- Repartir cada posición mitad y mitad (los arqueros primero)
  foreach grupo in array array['arquero', 'defensor', 'delantero', 'medio', 'libre'] loop
    for r in
      select key::bigint id from jsonb_each_text(roles) where value = grupo order by random()
    loop
      ra := (select count(*) from jsonb_array_elements_text(a) e where roles->>e = grupo);
      rb := (select count(*) from jsonb_array_elements_text(b) e where roles->>e = grupo);
      if ra < rb or (ra = rb and (jsonb_array_length(a) < jsonb_array_length(b)
                                  or (jsonb_array_length(a) = jsonb_array_length(b) and random() < .5))) then
        a := a || to_jsonb(r.id);
      else
        b := b || to_jsonb(r.id);
      end if;
    end loop;
  end loop;

  -- Que los equipos no difieran en más de uno
  while jsonb_array_length(a) - jsonb_array_length(b) > 1 loop
    b := b || (a -> -1); a := a - (jsonb_array_length(a) - 1);
  end loop;
  while jsonb_array_length(b) - jsonb_array_length(a) > 1 loop
    a := a || (b -> -1); b := b - (jsonb_array_length(b) - 1);
  end loop;

  update partidos set equipos = jsonb_build_object('a', a, 'b', b) where id = p_partido;
end $$;

-- El organizador saca a un titular y pone a un suplente en su lugar (y en su equipo).
-- El que sale queda primero en la fila de suplentes.
create or replace function cambiar_titular(p_partido bigint, p_sale bigint, p_entra bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_creado timestamptz; v_primero timestamptz; v jsonb; s jsonb := to_jsonb(p_sale); e jsonb := to_jsonb(p_entra);
begin
  perform exigir_admin();
  perform 1 from partidos where id = p_partido and estado = 'abierto' for update;
  if not found then raise exception 'No hay un partido abierto'; end if;
  select creado into v_creado from inscripciones where partido_id = p_partido and jugador_id = p_sale and estado = 'anotado';
  if v_creado is null then raise exception 'Ese jugador no está entre los titulares'; end if;
  if not exists (select 1 from inscripciones where partido_id = p_partido and jugador_id = p_entra and estado = 'suplente') then
    raise exception 'Ese jugador no está entre los suplentes';
  end if;
  select min(creado) into v_primero from inscripciones where partido_id = p_partido and estado = 'suplente';
  update inscripciones set estado = 'suplente', creado = v_primero - interval '1 second', pago = false
   where partido_id = p_partido and jugador_id = p_sale;
  update inscripciones set estado = 'anotado', creado = v_creado
   where partido_id = p_partido and jugador_id = p_entra;
  -- En los equipos, el que entra ocupa el lugar del que sale
  select equipos into v from partidos where id = p_partido;
  if v is not null then
    update partidos set equipos = jsonb_build_object(
      'a', (select coalesce(jsonb_agg(case when x = s then e else x end), '[]') from jsonb_array_elements(v->'a') x),
      'b', (select coalesce(jsonb_agg(case when x = s then e else x end), '[]') from jsonb_array_elements(v->'b') x))
     where id = p_partido;
  end if;
end $$;
revoke execute on function cambiar_titular(bigint, bigint, bigint) from public, anon;
grant execute on function cambiar_titular(bigint, bigint, bigint) to authenticated;

select arreglar_duenos();


-- ============================================================
-- Actualización 18: perfil de cada jugador.
-- - Cada uno guarda su fecha de nacimiento y hasta 3 equipos de los que es hincha.
-- - Los ven todos los del grupo (edad, equipos y aviso de cumpleaños).
-- - Solo lo puede cambiar el mismo jugador, desde el celular con el que se anotó.
-- Se puede correr más de una vez.
-- ============================================================

create table if not exists perfiles (
  jugador_id  bigint primary key references jugadores(id) on delete cascade,
  grupo_id    bigint not null references grupos(id) on delete cascade default grupo_actual(),
  nacimiento  date,
  clubes      jsonb not null default '[]',
  actualizado timestamptz not null default now(),
  constraint perfiles_nac_valida check (nacimiento is null or nacimiento between date '1920-01-01' and date '2030-01-01'),
  constraint perfiles_clubes_validos check (jsonb_typeof(clubes) = 'array' and jsonb_array_length(clubes) <= 3)
);
alter table perfiles enable row level security;
revoke all on perfiles from anon, authenticated;
grant select on perfiles to anon, authenticated;
drop policy if exists "app: solo su grupo" on perfiles;
create policy "app: solo su grupo" on perfiles for all to app_owner
  using (grupo_id = (select grupo_actual())) with check (grupo_id = (select grupo_actual()));
drop policy if exists "ver su grupo" on perfiles;
create policy "ver su grupo" on perfiles for select to anon, authenticated
  using (grupo_id = (select grupo_actual()));

-- Deja hasta 3 equipos con el formato [{"c": "talleres", "o": ""}, ...]
create or replace function limpiar_clubes(p jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('c', left(x->>'c', 30), 'o', left(coalesce(x->>'o', ''), 40)) order by n), '[]')
    from (select x, n from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]' end) with ordinality as e(x, n)
           where jsonb_typeof(x) = 'object' and coalesce(x->>'c', '') ~ '^[a-z0-9-]{2,30}$'
           order by n limit 3) s
$$;

-- El jugador guarda su perfil (desde el celular con el que se anotó)
create or replace function mi_perfil(p_nombre text, p_clave uuid, p_nacimiento date, p_clubes jsonb, p_dispositivo text default '')
returns void language plpgsql security definer set search_path = public as $$
declare v_j bigint;
begin
  if char_length(trim(coalesce(p_nombre, ''))) < 2 then raise exception 'Poné tu nombre'; end if;
  select id into v_j from jugadores where lower(nombre) = lower(regexp_replace(trim(p_nombre), '\s+', ' ', 'g'));
  if v_j is null then raise exception 'Anotate a un partido para que el grupo vea tu perfil.'; end if;
  if not (exists (select 1 from claves where jugador_id = v_j and clave = p_clave)
          or clave_por_celular(v_j, p_dispositivo) is not null
          or not exists (select 1 from claves where jugador_id = v_j)) then
    raise exception 'Cambiá tu perfil desde el celular con el que te anotaste.';
  end if;
  if p_nacimiento is not null and (p_nacimiento < date '1920-01-01' or p_nacimiento > (now() at time zone 'America/Argentina/Cordoba')::date) then
    raise exception 'Fecha de nacimiento inválida';
  end if;
  insert into perfiles (jugador_id, nacimiento, clubes) values (v_j, p_nacimiento, limpiar_clubes(p_clubes))
  on conflict (jugador_id) do update set nacimiento = excluded.nacimiento, clubes = excluded.clubes, actualizado = now();
end $$;
revoke execute on function mi_perfil(text, uuid, date, jsonb, text) from public;
grant execute on function mi_perfil(text, uuid, date, jsonb, text) to anon, authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 19: prueba gratis para los grupos nuevos.
-- - Cada grupo nuevo funciona completo durante unos días de prueba (7 al principio).
-- - Cuando termina la prueba, el organizador ve la pantalla de pago y los
--   jugadores no pueden entrar hasta que pague. No se borra nada.
-- - El dueño de la app elige cuántos días de prueba tienen los grupos nuevos
--   (0 = sin prueba) y le puede dar más días a un grupo puntual.
-- Se puede correr más de una vez.
-- ============================================================

alter table grupos add column if not exists prueba_hasta timestamptz;

-- Ajustes generales de la app (una sola fila)
create table if not exists app_ajustes (
  id          int primary key default 1 check (id = 1),
  dias_prueba int not null default 7 check (dias_prueba between 0 and 90)
);
insert into app_ajustes (id) values (1) on conflict (id) do nothing;
alter table app_ajustes enable row level security;
revoke all on app_ajustes from anon, authenticated;
drop policy if exists "app lee ajustes" on app_ajustes;
create policy "app lee ajustes" on app_ajustes for select to app_owner using (true);
drop policy if exists "dueno edita ajustes" on app_ajustes;
create policy "dueno edita ajustes" on app_ajustes for update to app_owner
  using (exists (select 1 from admins where user_id = public.yo())) with check (true);

-- Al crear un grupo, arranca la prueba
create or replace function grupos_prueba() returns trigger
language plpgsql security definer set search_path = public as $$
declare d int;
begin
  if new.prueba_hasta is null and not coalesce(new.activo, false) and new.pagado_en is null then
    select dias_prueba into d from app_ajustes where id = 1;
    if coalesce(d, 0) > 0 then new.prueba_hasta := now() + make_interval(days => d); end if;
  end if;
  return new;
end $$;
drop trigger if exists grupos_prueba on grupos;
create trigger grupos_prueba before insert on grupos for each row execute function grupos_prueba();

-- Los grupos que ya estaban creados y todavía no pagaron también tienen su prueba, desde hoy
update grupos set prueba_hasta = now() + make_interval(days => (select dias_prueba from app_ajustes where id = 1))
 where not activo and pagado_en is null and prueba_hasta is null
   and (select dias_prueba from app_ajustes where id = 1) > 0;

-- El grupo del link: activo (pagó), en prueba, o el organizador entrando a su panel
create or replace function grupo_actual() returns bigint
language plpgsql stable security definer set search_path = public as $$
declare h json; s text;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  s := lower(nullif(trim(h ->> 'x-grupo'), ''));
  if s is not null then
    return (select id from grupos where slug = s
              and (activo or prueba_hasta > now() or (public.yo() is not null and owner = public.yo())));
  end if;
  return coalesce((select id from grupos where public.yo() is not null and owner = public.yo()), (select min(id) from grupos));
end $$;
grant execute on function grupo_actual() to anon, authenticated, app_owner;

-- Datos del grupo de este link, con la prueba
drop function if exists mi_grupo();
create function mi_grupo() returns json
language plpgsql stable security definer set search_path = public as $$
declare g grupos; h json; s text; mio text; prueba boolean;
begin
  mio := (select slug from grupos where public.yo() is not null and owner = public.yo());
  select * into g from grupos where id = grupo_actual();
  if found then
    prueba := not g.activo and g.prueba_hasta is not null and g.prueba_hasta > now();
    return json_build_object('slug', g.slug, 'nombre', g.nombre, 'activo', g.activo, 'pagado', g.pagado_en is not null,
                             'admin', public.yo() is not null and g.owner = public.yo(), 'mio', mio,
                             'en_prueba', prueba, 'prueba_hasta', g.prueba_hasta,
                             'prueba_vencida', not g.activo and g.pagado_en is null and g.prueba_hasta is not null and g.prueba_hasta <= now());
  end if;
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  s := lower(nullif(trim(h ->> 'x-grupo'), ''));
  if s is not null and exists (select 1 from grupos where slug = s) then
    return json_build_object('slug', null, 'pendiente', true, 'nombre', (select nombre from grupos where slug = s),
                             'prueba_vencida', (select prueba_hasta is not null and prueba_hasta <= now() and pagado_en is null from grupos where slug = s),
                             'activo', false, 'admin', false, 'mio', mio);
  end if;
  return json_build_object('slug', null, 'nombre', null, 'activo', false, 'admin', false, 'mio', mio);
end $$;
revoke execute on function mi_grupo() from public;
grant execute on function mi_grupo() to anon, authenticated;

-- Cuántos días de prueba hay (lo usa la página de información)
create or replace function dias_prueba() returns int
language sql stable security definer set search_path = public as $$
  select dias_prueba from app_ajustes where id = 1
$$;
revoke execute on function dias_prueba() from public;
grant execute on function dias_prueba() to anon, authenticated;

-- Panel del dueño: ahora también muestra la prueba
create or replace function dueno_grupos() returns json
language plpgsql volatile security definer set search_path = public as $$
declare g record; res json[] := '{}'; antes text := current_setting('request.headers', true);
  nj int; np int; ult date;
begin
  if not es_dueno() then raise exception 'Solo el dueño de la app puede ver esto'; end if;
  for g in select * from grupos order by creado desc, id desc loop
    perform set_config('request.headers', json_build_object('x-grupo', g.slug)::text, true);
    select count(*) into nj from jugadores;
    select count(*), max(fecha) into np, ult from partidos;
    res := res || json_build_object('id', g.id, 'slug', g.slug, 'nombre', g.nombre, 'email', g.email,
      'activo', g.activo, 'pagado_en', g.pagado_en, 'creado', g.creado, 'nota', g.nota,
      'prueba_hasta', g.prueba_hasta, 'en_prueba', not g.activo and g.prueba_hasta is not null and g.prueba_hasta > now(),
      'mio', g.owner = public.yo(), 'jugadores', nj, 'partidos', np, 'ultimo', ult);
  end loop;
  perform set_config('request.headers', coalesce(antes, ''), true);
  return array_to_json(res);
end $$;

-- Desactivar un grupo también corta su prueba
create or replace function dueno_grupo(p_id bigint, p_activo boolean, p_pagado boolean, p_nota text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not es_dueno() then raise exception 'Solo el dueño de la app puede hacer esto'; end if;
  update grupos set
    activo = coalesce(p_activo, activo),
    pagado_en = case when p_pagado is null then pagado_en when p_pagado then coalesce(pagado_en, now()) else null end,
    prueba_hasta = case when p_activo = false and prueba_hasta > now() then now() else prueba_hasta end,
    nota = coalesce(left(p_nota, 200), nota)
  where id = p_id;
  if not found then raise exception 'No encontré ese grupo'; end if;
end $$;

-- El dueño le da más días de prueba a un grupo (desde hoy o desde donde estaba, lo que sea más tarde)
create or replace function dueno_extender_prueba(p_id bigint, p_dias int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_dueno() then raise exception 'Solo el dueño de la app puede hacer esto'; end if;
  if p_dias is null or p_dias < 1 or p_dias > 90 then raise exception 'Poné entre 1 y 90 días'; end if;
  update grupos set prueba_hasta = greatest(coalesce(prueba_hasta, now()), now()) + make_interval(days => p_dias)
   where id = p_id;
  if not found then raise exception 'No encontré ese grupo'; end if;
end $$;

-- El dueño elige cuántos días de prueba tienen los grupos nuevos
create or replace function dueno_dias_prueba(p_dias int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_dueno() then raise exception 'Solo el dueño de la app puede hacer esto'; end if;
  if p_dias is null or p_dias < 0 or p_dias > 90 then raise exception 'Poné entre 0 y 90 días'; end if;
  update app_ajustes set dias_prueba = p_dias where id = 1;
end $$;

revoke execute on function dueno_grupos() from public, anon;
revoke execute on function dueno_grupo(bigint, boolean, boolean, text) from public, anon;
revoke execute on function dueno_extender_prueba(bigint, int) from public, anon;
revoke execute on function dueno_dias_prueba(int) from public, anon;
grant execute on function dueno_grupos() to authenticated;
grant execute on function dueno_grupo(bigint, boolean, boolean, text) to authenticated;
grant execute on function dueno_extender_prueba(bigint, int) to authenticated;
grant execute on function dueno_dias_prueba(int) to authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 20: el organizador elige si las cuentas se redondean.
-- - Redondeadas: cada uno pone un número redondo (a los $100 de arriba).
-- - Exactas: se divide al peso.
-- Vale para la cancha y para el tercer tiempo. Se puede correr más de una vez.
-- ============================================================
alter table config add column if not exists redondear boolean not null default true;

select arreglar_duenos();

-- ============================================================
-- Actualización 21: los organizadores le escriben al dueño de la app.
-- - Cada organizador (el que creó un grupo) manda un problema, una sugerencia u otra consulta.
-- - El dueño los ve en su panel, los marca como leídos y contesta por mail.
-- - Cada organizador ve solo los suyos; nadie más los puede leer.
-- - Además: el tercer tiempo tiene su propio "redondeado / exacto", aparte del de la cancha.
-- Se puede correr más de una vez.
-- ============================================================

alter table config add column if not exists redondear_tercer boolean not null default true;

create table if not exists mensajes_dueno (
  id       bigint generated always as identity primary key,
  grupo_id bigint references grupos(id) on delete set null,
  autor    uuid not null,
  email    text,
  tipo     text not null check (tipo in ('problema', 'sugerencia', 'otro')),
  texto    text not null check (char_length(texto) between 3 and 2000),
  creado   timestamptz not null default now(),
  leido    boolean not null default false
);
create index if not exists mensajes_dueno_autor on mensajes_dueno (autor, creado desc);
alter table mensajes_dueno enable row level security;
revoke all on mensajes_dueno from anon, authenticated;
drop policy if exists "app maneja mensajes" on mensajes_dueno;
create policy "app maneja mensajes" on mensajes_dueno for all to app_owner using (true) with check (true);

-- El organizador manda un mensaje (hasta 10 por día, para evitar abusos)
create or replace function contactar_dueno(p_tipo text, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare v_yo uuid := public.yo(); g grupos; t text := trim(coalesce(p_texto, ''));
begin
  if v_yo is null then raise exception 'Entrá con tu cuenta para escribir'; end if;
  select * into g from grupos where owner = v_yo order by id limit 1;
  if not found then raise exception 'Solo los organizadores pueden escribir desde acá'; end if;
  if p_tipo not in ('problema', 'sugerencia', 'otro') then raise exception 'Elegí si es un problema, una sugerencia u otra cosa'; end if;
  if char_length(t) < 3 then raise exception 'Escribí tu mensaje'; end if;
  if (select count(*) from mensajes_dueno where autor = v_yo and creado > now() - interval '1 day') >= 10 then
    raise exception 'Ya mandaste varios mensajes hoy. Probá de nuevo mañana.';
  end if;
  insert into mensajes_dueno (grupo_id, autor, email, tipo, texto)
  values (g.id, v_yo, coalesce(g.email, nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email'), p_tipo, left(t, 2000));
end $$;

-- El organizador ve los que mandó (y si ya los leíste)
create or replace function mis_mensajes_dueno() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', id, 'tipo', tipo, 'texto', texto, 'creado', creado, 'leido', leido) order by creado desc), '[]')
    from (select * from mensajes_dueno where autor = public.yo() order by creado desc limit 20) m
$$;

-- El dueño ve todos
create or replace function dueno_mensajes() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_dueno() then raise exception 'Solo el dueño de la app puede ver esto'; end if;
  return (select coalesce(json_agg(json_build_object('id', m.id, 'tipo', m.tipo, 'texto', m.texto, 'creado', m.creado, 'leido', m.leido,
                   'email', m.email, 'grupo', g.nombre, 'slug', g.slug) order by m.creado desc), '[]')
            from (select * from mensajes_dueno order by creado desc limit 200) m left join grupos g on g.id = m.grupo_id);
end $$;

-- El dueño marca un mensaje como leído (o no leído)
create or replace function dueno_mensaje_leido(p_id bigint, p_leido boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_dueno() then raise exception 'Solo el dueño de la app puede hacer esto'; end if;
  update mensajes_dueno set leido = coalesce(p_leido, true) where id = p_id;
end $$;

revoke execute on function contactar_dueno(text, text) from public, anon;
revoke execute on function mis_mensajes_dueno() from public, anon;
revoke execute on function dueno_mensajes() from public, anon;
revoke execute on function dueno_mensaje_leido(bigint, boolean) from public, anon;
grant execute on function contactar_dueno(text, text) to authenticated;
grant execute on function mis_mensajes_dueno() to authenticated;
grant execute on function dueno_mensajes() to authenticated;
grant execute on function dueno_mensaje_leido(bigint, boolean) to authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 22: el organizador carga o cambia el perfil de cualquier jugador
-- de su grupo (equipos de los que es hincha y fecha de nacimiento).
-- Si el jugador y el organizador lo cambian, queda el cambio más reciente.
-- Se puede correr más de una vez.
-- ============================================================

create or replace function admin_perfil(p_jugador bigint, p_nacimiento date, p_clubes jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'Solo el organizador puede hacer esto'; end if;
  if not exists (select 1 from jugadores where id = p_jugador) then raise exception 'No encontré ese jugador'; end if;
  if p_nacimiento is not null and (p_nacimiento < date '1920-01-01' or p_nacimiento > (now() at time zone 'America/Argentina/Cordoba')::date) then
    raise exception 'Fecha de nacimiento inválida';
  end if;
  insert into perfiles (jugador_id, nacimiento, clubes) values (p_jugador, p_nacimiento, limpiar_clubes(p_clubes))
  on conflict (jugador_id) do update set nacimiento = excluded.nacimiento, clubes = excluded.clubes, actualizado = now();
end $$;
revoke execute on function admin_perfil(bigint, date, jsonb) from public, anon;
grant execute on function admin_perfil(bigint, date, jsonb) to authenticated;

select arreglar_duenos();

-- =====================================================================
-- ============================================================
-- Actualización 23: el celular reconoce al jugador aunque el organizador
-- le haya corregido el nombre (o lo haya unido con otro repetido).
-- Antes, en ese caso, el celular seguía con el nombre viejo y al tocar
-- "Me quedo a comer y tomar" no quedaba anotado con su nombre.
-- Se puede correr más de una vez.
-- ============================================================

create or replace function mi_nombre(p_clave uuid, p_dispositivo text default '') returns json
language plpgsql stable security definer set search_path = public as $$
declare v_j bigint; d text := left(coalesce(p_dispositivo, ''), 64);
begin
  -- 1) Por la clave que guarda el celular
  if p_clave is not null then
    select c.jugador_id into v_j from claves c join jugadores j on j.id = c.jugador_id
     where c.clave = p_clave and j.grupo_id = grupo_actual();
  end if;
  -- 2) Si se unió con otro jugador, la clave vieja ya no existe: se busca por el celular
  if v_j is null and char_length(d) >= 8 then
    select j.id into v_j from celulares c join jugadores j on j.id = c.jugador_id
     where c.dispositivo = d and j.grupo_id = grupo_actual();
    if v_j is null then
      select r.jugador_id into v_j from registros r join jugadores j on j.id = r.jugador_id
       where r.dispositivo = d and r.accion in ('voy', 'come') and j.grupo_id = grupo_actual()
       order by r.creado desc limit 1;
    end if;
  end if;
  if v_j is null then return null; end if;
  return json_build_object('nombre', (select nombre from jugadores where id = v_j),
                           'clave', (select clave from claves where jugador_id = v_j));
end $$;
revoke execute on function mi_nombre(uuid, text) from public;
grant execute on function mi_nombre(uuid, text) to anon, authenticated;

select arreglar_duenos();

-- =====================================================================
-- ============================================================
-- Actualización 24: el organizador puede sacar a alguien de la lista de
-- cumpleaños (por ejemplo, alguien que vino una vez de paso) y volver a
-- agregarlo cuando quiera. No se borra la fecha de nacimiento del jugador.
-- Se puede correr más de una vez.
-- ============================================================

alter table config add column if not exists cumples_ocultos bigint[] not null default '{}';

select arreglar_duenos();

-- =====================================================================
-- ============================================================
-- Actualización 25: modo "Convocatoria de equipo" y formación en la cancha.
--  * config.modo: 'amigos' (como siempre) o 'convocatoria' (el organizador elige
--    a los convocados de su plantel; nadie se anota solo para jugar).
--  * partidos: rival, local/visitante y la formación (dónde juega cada uno).
--  * El tercer tiempo sigue igual en los dos modos.
-- Se puede correr más de una vez.
-- ============================================================

alter table config add column if not exists modo text not null default 'amigos';
alter table config drop constraint if exists config_modo_chk;
alter table config add constraint config_modo_chk check (modo in ('amigos', 'convocatoria'));
alter table config add column if not exists plantel_fuera bigint[] not null default '{}';

alter table partidos add column if not exists rival text not null default '';
alter table partidos add column if not exists condicion text not null default '';
alter table partidos drop constraint if exists partidos_condicion_chk;
alter table partidos add constraint partidos_condicion_chk check (condicion in ('', 'local', 'visitante'));
alter table partidos add column if not exists formacion jsonb not null default '{}';
alter table partidos drop constraint if exists partidos_formacion_chk;
alter table partidos add constraint partidos_formacion_chk check (jsonb_typeof(formacion) = 'object' and pg_column_size(formacion) < 8000);

-- ¿El grupo de este partido usa el modo convocatoria?
create or replace function es_convocatoria(p_partido bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select c.modo = 'convocatoria' from partidos p join config c on c.grupo_id = p.grupo_id where p.id = p_partido), false)
$$;

create or replace function reacomodar(p_partido bigint) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_cupo int; v_eq jsonb; ids bigint[]; a jsonb; b jsonb; j bigint; v_conv boolean;
begin
  select cupo, equipos into v_cupo, v_eq from partidos where id = p_partido for update;
  v_conv := es_convocatoria(p_partido);

  update inscripciones set estado = 'suplente'
   where partido_id = p_partido and jugador_id in (
     select jugador_id from inscripciones
      where partido_id = p_partido and estado = 'anotado'
      order by creado desc, jugador_id desc
      limit greatest((select count(*) from inscripciones
                       where partido_id = p_partido and estado = 'anotado') - v_cupo, 0));

  -- En convocatoria el organizador elige quién es titular: no se sube a nadie ni se arman equipos
  if v_conv then return; end if;

  update inscripciones set estado = 'anotado'
   where partido_id = p_partido and jugador_id in (
     select jugador_id from inscripciones
      where partido_id = p_partido and estado = 'suplente'
      order by creado asc, jugador_id asc
      limit greatest(v_cupo - (select count(*) from inscripciones
                               where partido_id = p_partido and estado = 'anotado'), 0));

  select coalesce(array_agg(jugador_id order by creado, jugador_id), '{}') into ids
    from inscripciones where partido_id = p_partido and estado = 'anotado';

  if v_eq is null then
    if cardinality(ids) >= v_cupo then perform sortear_interno(p_partido); end if;
    return;
  end if;

  if cardinality(ids) = 0 then
    update partidos set equipos = null where id = p_partido;
    return;
  end if;

  select coalesce(jsonb_agg(x), '[]') into a
    from jsonb_array_elements(v_eq->'a') x where (x #>> '{}')::bigint = any(ids);
  select coalesce(jsonb_agg(x), '[]') into b
    from jsonb_array_elements(v_eq->'b') x where (x #>> '{}')::bigint = any(ids);

  for j in
    select u from unnest(ids) with ordinality t(u, o)
     where u not in (select (x #>> '{}')::bigint from jsonb_array_elements(a || b) x)
     order by o
  loop
    if jsonb_array_length(a) <= jsonb_array_length(b) then a := a || to_jsonb(j);
    else b := b || to_jsonb(j); end if;
  end loop;

  update partidos set equipos = jsonb_build_object('a', a, 'b', b) where id = p_partido;
end $$;

-- Editar partido: ahora también rival y local/visitante
create or replace function editar_partido(p_partido bigint, p_datos jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  update partidos set
    fecha       = coalesce((p_datos->>'fecha')::date, fecha),
    hora        = coalesce(p_datos->>'hora', hora),
    lugar       = coalesce(p_datos->>'lugar', lugar),
    direccion   = coalesce(p_datos->>'direccion', direccion),
    maps_url    = coalesce(p_datos->>'maps_url', maps_url),
    foto_url    = coalesce(p_datos->>'foto_url', foto_url),
    comida_nota = coalesce(p_datos->>'comida_nota', comida_nota),
    cupo        = coalesce((p_datos->>'cupo')::int, cupo),
    precio      = coalesce((p_datos->>'precio')::int, precio),
    rival       = coalesce(left(trim(p_datos->>'rival'), 40), rival),
    condicion   = case when p_datos ? 'condicion' and p_datos->>'condicion' in ('', 'local', 'visitante') then p_datos->>'condicion' else condicion end
  where id = p_partido;
  perform reacomodar(p_partido);
end $$;

-- Convocatoria: el organizador pone a un jugador de titular, de suplente o lo saca
create or replace function convocar(p_partido bigint, p_jugador bigint, p_rol text) returns void
language plpgsql security definer set search_path = public as $$
declare v_cupo int; v_tit int;
begin
  perform exigir_admin();
  if p_rol not in ('titular', 'suplente', 'no') then raise exception 'Opción no válida'; end if;
  select cupo into v_cupo from partidos where id = p_partido for update;
  if v_cupo is null then raise exception 'No hay partido'; end if;
  if not exists (select 1 from jugadores where id = p_jugador) then raise exception 'Ese jugador no es de este grupo'; end if;
  if p_rol = 'no' then
    delete from inscripciones where partido_id = p_partido and jugador_id = p_jugador;
  else
    if p_rol = 'titular' then
      select count(*) into v_tit from inscripciones where partido_id = p_partido and estado = 'anotado' and jugador_id <> p_jugador;
      if v_tit >= v_cupo then raise exception 'Ya tenés % titulares. Pasá uno a suplente primero.', v_cupo; end if;
    end if;
    insert into inscripciones (partido_id, jugador_id, estado)
      values (p_partido, p_jugador, case when p_rol = 'titular' then 'anotado' else 'suplente' end)
      on conflict (partido_id, jugador_id) do update set estado = excluded.estado;
  end if;
end $$;

-- Agregar a alguien al plantel (sin convocarlo)
create or replace function plantel_agregar(p_nombre text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  perform exigir_admin();
  v := jugador_por_nombre(p_nombre);
  update config set plantel_fuera = array_remove(plantel_fuera, v);
  return v;
end $$;

-- Guarda la formación: {"a": {"e": "4-4-2", "p": {"0-0": 12, ...}}, "b": {...}}
create or replace function guardar_formacion(p_partido bigint, p_formacion jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v jsonb := '{}'; k text; eq jsonb; pos jsonb; x record;
begin
  perform exigir_admin();
  if jsonb_typeof(p_formacion) <> 'object' then raise exception 'Formación no válida'; end if;
  foreach k in array array['a', 'b'] loop
    eq := p_formacion->k;
    continue when eq is null or jsonb_typeof(eq) <> 'object';
    pos := '{}';
    if jsonb_typeof(eq->'p') = 'object' then
      for x in select key, value from jsonb_each(eq->'p') loop
        if x.key ~ '^[0-9]-[0-9]$' and jsonb_typeof(x.value) = 'number' then pos := pos || jsonb_build_object(x.key, x.value); end if;
      end loop;
    end if;
    v := v || jsonb_build_object(k, jsonb_build_object('e', case when coalesce(eq->>'e', '') ~ '^[1-6](-[1-6]){1,3}$' then eq->>'e' else '' end, 'p', pos));
  end loop;
  update partidos set formacion = v where id = p_partido;
  if not found then raise exception 'No hay partido'; end if;
end $$;

revoke execute on function convocar(bigint, bigint, text), plantel_agregar(text), guardar_formacion(bigint, jsonb) from public, anon;
grant execute on function convocar(bigint, bigint, text), plantel_agregar(text), guardar_formacion(bigint, jsonb) to authenticated;
grant execute on function es_convocatoria(bigint) to anon, authenticated;

select arreglar_duenos();

-- =====================================================================
-- ============================================================
-- Actualización 26: MVP del partido.
-- Después de cada partido, cada uno de los que jugaron vota al mejor
-- (desde que empieza el partido y hasta 48 horas después).
-- Un voto por jugador (lo puede cambiar); no se puede votar a sí mismo.
-- En modo convocatoria también votan los suplentes. Requiere la actualización 25.
-- Se puede correr más de una vez.
-- ============================================================

create table if not exists mvp_votos (
  partido_id bigint not null references partidos(id) on delete cascade,
  votante    bigint not null references jugadores(id) on delete cascade,
  elegido    bigint not null references jugadores(id) on delete cascade,
  grupo_id   bigint not null references grupos(id) on delete cascade default grupo_actual(),
  creado     timestamptz not null default now(),
  primary key (partido_id, votante),
  constraint mvp_no_a_si_mismo check (votante <> elegido)
);
alter table mvp_votos enable row level security;
revoke all on mvp_votos from anon, authenticated;
grant select on mvp_votos to anon, authenticated;
drop policy if exists "app: solo su grupo" on mvp_votos;
create policy "app: solo su grupo" on mvp_votos for all to app_owner
  using (grupo_id = (select grupo_actual())) with check (grupo_id = (select grupo_actual()));
drop policy if exists "ver su grupo" on mvp_votos;
create policy "ver su grupo" on mvp_votos for select to anon, authenticated
  using (grupo_id = (select grupo_actual()));

-- ¿Se puede votar el MVP de este partido? Desde que empieza hasta 48 horas después.
create or replace function mvp_abierto(p_partido bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select estado <> 'cancelado'
                      and ahora() >= fecha + coalesce(nullif(hora, '')::time, '21:00'::time)
                      and ahora() <  fecha + coalesce(nullif(hora, '')::time, '21:00'::time) + interval '48 hours'
                     from partidos where id = p_partido), false)
$$;

-- Votar (o cambiar el voto). Devuelve la clave del celular si se la acaba de dar.
create or replace function votar_mvp(p_partido bigint, p_nombre text, p_clave uuid, p_elegido bigint, p_dispositivo text default '')
returns json language plpgsql security definer set search_path = public as $$
declare v_j bigint; v_nueva uuid;
begin
  if not mvp_abierto(p_partido) then raise exception 'La votación del MVP de este partido está cerrada'; end if;
  select id into v_j from jugadores where lower(nombre) = lower(regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g'));
  if v_j is null or not exists (select 1 from inscripciones where partido_id = p_partido and jugador_id = v_j and (estado = 'anotado' or (estado = 'suplente' and es_convocatoria(p_partido)))) then
    raise exception 'Solo votan los que jugaron este partido';
  end if;
  if not (exists (select 1 from claves where jugador_id = v_j and clave = p_clave) or clave_por_celular(v_j, p_dispositivo) is not null) then
    if exists (select 1 from claves where jugador_id = v_j) then raise exception 'Votá desde el celular con el que te anotaste'; end if;
    insert into claves (jugador_id) values (v_j) returning clave into v_nueva;
  end if;
  if p_elegido = v_j then raise exception 'No te podés votar a vos mismo'; end if;
  if not exists (select 1 from inscripciones where partido_id = p_partido and jugador_id = p_elegido and (estado = 'anotado' or (estado = 'suplente' and es_convocatoria(p_partido)))) then
    raise exception 'Ese jugador no jugó este partido';
  end if;
  insert into mvp_votos (partido_id, votante, elegido) values (p_partido, v_j, p_elegido)
    on conflict (partido_id, votante) do update set elegido = excluded.elegido, creado = now();
  return json_build_object('clave', v_nueva);
end $$;
revoke execute on function votar_mvp(bigint, text, uuid, bigint, text) from public;
grant execute on function votar_mvp(bigint, text, uuid, bigint, text) to anon, authenticated;
grant execute on function mvp_abierto(bigint) to anon, authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 27: avisos al celular (notificaciones)
-- Le llega un aviso al organizador cuando un jugador avisa que le transfirió o le manda una sugerencia,
-- y al dueño de la app cuando un organizador le escribe o paga un grupo.
-- Los avisos los manda la función "avisar" (Supabase → Edge Functions).
-- Se puede correr más de una vez.
-- ============================================================

-- Celulares donde cada organizador activó los avisos
create table if not exists avisos_celular (
  id       bigint generated always as identity primary key,
  user_id  uuid not null,
  endpoint text not null unique check (char_length(endpoint) between 10 and 1000 and endpoint like 'https://%'),
  p256dh   text not null check (char_length(p256dh) between 10 and 200),
  auth     text not null check (char_length(auth) between 8 and 100),
  creado   timestamptz not null default now()
);
create index if not exists avisos_celular_user on avisos_celular (user_id);
alter table avisos_celular enable row level security;
revoke all on avisos_celular from anon, authenticated;
drop policy if exists "app maneja avisos" on avisos_celular;
create policy "app maneja avisos" on avisos_celular for all to app_owner using (true) with check (true);

-- Claves de los avisos: las crea y las lee solo la función "avisar". Nadie más las puede ver.
create table if not exists avisos_claves (
  id      int primary key default 1 check (id = 1),
  publica text not null,
  privada text not null
);
alter table avisos_claves enable row level security;
revoke all on avisos_claves from anon, authenticated;

-- Avisos de prueba pedidos desde Ajustes
create table if not exists avisos_prueba (
  id      bigint generated always as identity primary key,
  user_id uuid not null,
  creado  timestamptz not null default now()
);
alter table avisos_prueba enable row level security;
revoke all on avisos_prueba from anon, authenticated;
drop policy if exists "app maneja pruebas" on avisos_prueba;
create policy "app maneja pruebas" on avisos_prueba for all to app_owner using (true) with check (true);

-- Qué falta avisar. Lo que ya existía queda como avisado, para que no lleguen avisos viejos.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'inscripciones' and column_name = 'aviso_notificado') then
    alter table inscripciones add column aviso_notificado boolean not null default true;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sugerencias' and column_name = 'notificada') then
    alter table sugerencias add column notificada boolean not null default false;
    update sugerencias set notificada = true;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'mensajes_dueno' and column_name = 'notificado') then
    alter table mensajes_dueno add column notificado boolean not null default false;
    update mensajes_dueno set notificado = true;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pagos_app' and column_name = 'notificado') then
    alter table pagos_app add column notificado boolean not null default false;
    update pagos_app set notificado = true;
  end if;
end $$;

-- Cuando un jugador avisa que transfirió, queda pendiente de avisarle al organizador
create or replace function aviso_pago_pendiente() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.aviso_pago and not coalesce(old.aviso_pago, false) then new.aviso_notificado := false; end if;
  if not new.aviso_pago then new.aviso_notificado := true; end if;
  return new;
end $$;
drop trigger if exists inscripciones_aviso_pendiente on inscripciones;
create trigger inscripciones_aviso_pendiente before update of aviso_pago on inscripciones
  for each row execute function aviso_pago_pendiente();

-- El organizador (o el dueño de la app) activa los avisos en este celular
create or replace function avisos_activar(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
declare v_yo uuid := public.yo();
begin
  if v_yo is null then raise exception 'Entrá con tu cuenta para activar los avisos'; end if;
  if not exists (select 1 from grupos where owner = v_yo) and not es_dueno() then
    raise exception 'Los avisos son para los organizadores';
  end if;
  if coalesce(p_endpoint, '') not like 'https://%' or char_length(p_endpoint) > 1000 then raise exception 'Este celular no permite avisos'; end if;
  if (select count(*) from avisos_celular where user_id = v_yo) >= 10 then
    delete from avisos_celular where id in (select id from avisos_celular where user_id = v_yo order by creado limit 1);
  end if;
  insert into avisos_celular (user_id, endpoint, p256dh, auth) values (v_yo, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, creado = now();
end $$;

create or replace function avisos_desactivar(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from avisos_celular where endpoint = p_endpoint and user_id = public.yo();
$$;

-- ¿Este celular tiene los avisos activados para mi cuenta?
create or replace function avisos_estado(p_endpoint text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from avisos_celular where endpoint = p_endpoint and user_id = public.yo());
$$;

-- Pide un aviso de prueba (hasta 5 por hora)
create or replace function avisos_probar() returns void
language plpgsql security definer set search_path = public as $$
declare v_yo uuid := public.yo();
begin
  if v_yo is null then raise exception 'Entrá con tu cuenta'; end if;
  if not exists (select 1 from avisos_celular where user_id = v_yo) then raise exception 'Primero activá los avisos en este celular'; end if;
  if (select count(*) from avisos_prueba where user_id = v_yo and creado > now() - interval '1 hour') >= 5 then
    raise exception 'Ya mandaste varias pruebas. Probá de nuevo en un rato.';
  end if;
  insert into avisos_prueba (user_id) values (v_yo);
end $$;

revoke execute on function avisos_activar(text, text, text) from public, anon;
revoke execute on function avisos_desactivar(text) from public, anon;
revoke execute on function avisos_estado(text) from public, anon;
revoke execute on function avisos_probar() from public, anon;
revoke execute on function aviso_pago_pendiente() from public, anon, authenticated;
grant execute on function avisos_activar(text, text, text) to authenticated;
grant execute on function avisos_desactivar(text) to authenticated;
grant execute on function avisos_estado(text) to authenticated;
grant execute on function avisos_probar() to authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 28: menos carga para el servidor
-- 1) cargar_todo(): trae en UN solo pedido todo lo que la app pedía en unos 20.
--    Corre con los permisos de quien la llama: cada uno ve exactamente lo mismo que antes.
-- 2) Número de cambios por grupo: sube cada vez que alguien toca algo del grupo.
--    La app pregunta ese número (un pedido mínimo) y recarga todo solo si cambió.
-- Se puede correr más de una vez.
-- ============================================================

-- Número de cambios de cada grupo
create table if not exists grupo_version (
  grupo_id bigint primary key references grupos(id) on delete cascade,
  v        bigint not null default 0,
  cambiado timestamptz not null default now()
);
alter table grupo_version enable row level security;
revoke all on grupo_version from anon, authenticated;
drop policy if exists "app maneja versiones" on grupo_version;
create policy "app maneja versiones" on grupo_version for all to app_owner using (true) with check (true);

create or replace function marcar_cambio() returns trigger
language plpgsql security definer set search_path = public as $$
declare g bigint;
begin
  if TG_TABLE_NAME = 'grupos' then
    g := case when TG_OP = 'DELETE' then old.id else new.id end;
  elsif TG_OP = 'DELETE' then g := old.grupo_id;
  else g := new.grupo_id;
  end if;
  if g is not null then
    insert into grupo_version (grupo_id, v, cambiado) values (g, 1, now())
    on conflict (grupo_id) do update set v = grupo_version.v + 1, cambiado = now();
  end if;
  return null;
end $$;
revoke execute on function marcar_cambio() from public, anon, authenticated;

-- El aviso de cambio va en todas las tablas de los grupos
do $$
declare t text;
begin
  for t in select c.table_name from information_schema.columns c
             join information_schema.tables x on x.table_schema = c.table_schema and x.table_name = c.table_name and x.table_type = 'BASE TABLE'
            where c.table_schema = 'public' and c.column_name = 'grupo_id'
              and c.table_name not in ('grupo_version', 'mensajes_dueno', 'pagos_app', 'avisos_celular', 'avisos_prueba') loop
    execute format('drop trigger if exists %I on %I', t || '_cambio', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function marcar_cambio()', t || '_cambio', t);
  end loop;
end $$;
drop trigger if exists grupos_cambio on grupos;
create trigger grupos_cambio after update on grupos for each row execute function marcar_cambio();

-- ¿Cuántos cambios tiene el grupo de este link? (pedido mínimo)
create or replace function version_grupo() returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce((select v from grupo_version where grupo_id = grupo_actual()), 0)
$$;
revoke execute on function version_grupo() from public;
grant execute on function version_grupo() to anon, authenticated;

-- Todo lo que necesita la pantalla, en un solo pedido.
-- Sin "security definer": se ejecuta con los permisos de quien la llama (mismas reglas que antes).
create or replace function cargar_todo(p_hoy date, p_dispositivo text) returns json
language plpgsql stable set search_path = public as $$
declare
  r json; v_grupo json; v_actual bigint; v_partido partidos; v_pid bigint; v_es_actual boolean := false;
  v_cel json := '[]'; v_ins json := '[]'; v_com json := '[]'; v_reg json := '[]'; v_gas json := '[]';
  v_sug json := '[]'; v_pos json := '[]'; v_per json := '[]'; v_mvp json := '[]'; v_mis json;
  v_enc json; v_vot json := '[]'; v_ids bigint[]; v_hist json; v_conf json;
begin
  begin v_grupo := mi_grupo(); exception when others then v_grupo := null; end;
  if v_grupo is not null and (v_grupo ->> 'slug') is null then
    return json_build_object('sinGrupo', true, 'grupo', v_grupo);
  end if;

  select to_json(c) into v_conf from config c where c.id = 1 limit 1;
  if v_conf is null then raise exception 'No se encontró la configuración del grupo'; end if;

  v_actual := partido_actual();
  if v_actual is not null then
    select * into v_partido from partidos where id = v_actual;
    v_es_actual := found;
  end if;
  if not v_es_actual then
    select * into v_partido from partidos order by fecha desc, id desc limit 1;
  end if;
  v_pid := v_partido.id;

  select coalesce(json_agg(h order by h.fecha desc, h.id desc), '[]') into v_hist from (
    select id, fecha, hora, estado, equipos, resultado, lugar, maps_url from partidos
     where fecha <= p_hoy order by fecha desc, id desc limit 40) h;

  begin select coalesce(json_agg(x), '[]') into v_cel from (select dispositivo, etiqueta, jugador_id from celulares) x;
  exception when others then v_cel := '[]'; end;

  if v_pid is not null then
    select coalesce(json_agg(x order by x.creado, x.jugador_id), '[]') into v_ins from (
      select jugador_id, estado, pago, creado, invitado_por, aviso_pago from inscripciones where partido_id = v_pid) x;
    select coalesce(json_agg(x order by x.creado), '[]') into v_com from (
      select jugador_id, invitado_por, creado from comida where partido_id = v_pid) x;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_reg from (
      select jugador_id, dispositivo, equipo, accion, creado from registros where partido_id = v_pid) x;
    exception when others then v_reg := '[]'; end;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_gas from (
      select id, jugador_id, monto, detalle, creado from gastos where partido_id = v_pid) x;
    exception when others then v_gas := '[]'; end;
  end if;

  -- Encuestas: las abiertas (10) y el historial de las finalizadas (30)
  select (coalesce((select jsonb_agg(e order by e.creado desc) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where not cerrada order by creado desc limit 10) e), '[]')
        || coalesce((select jsonb_agg(e order by e.cerrada_en desc nulls last) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where cerrada order by cerrada_en desc nulls last limit 30) e), '[]'))::json
    into v_enc;
  select array_agg((e ->> 'id')::bigint) into v_ids from json_array_elements(v_enc) e;
  if v_ids is not null then
    select coalesce(json_agg(x order by x.creado), '[]') into v_vot from (
      select encuesta_id, jugador_id, opcion, creado from votos where encuesta_id = any (v_ids)) x;
  end if;
  begin v_mis := mis_encuestas(coalesce(p_dispositivo, '')); exception when others then v_mis := null; end;
  begin v_sug := coalesce(sugerencias_admin(), '[]'); exception when others then v_sug := '[]'; end;

  -- MVP del partido y del historial
  begin
    select coalesce(json_agg(x), '[]') into v_mvp from (
      select partido_id, votante, elegido from mvp_votos
       where partido_id = v_pid or partido_id in (select (h ->> 'id')::bigint from json_array_elements(v_hist) h)) x;
  exception when others then v_mvp := '[]'; end;
  begin select coalesce(json_agg(x), '[]') into v_pos from (select jugador_id, pos from posiciones) x;
  exception when others then v_pos := '[]'; end;
  begin select coalesce(json_agg(x), '[]') into v_per from (select jugador_id, nacimiento, clubes, actualizado from perfiles) x;
  exception when others then v_per := '[]'; end;

  return json_build_object(
    'version', version_grupo(),
    'grupo', v_grupo,
    'config', v_conf,
    'esActual', v_es_actual,
    'partido', case when v_pid is null then null else to_json(v_partido) end,
    'jugadores', coalesce((select json_agg(x) from (select id, nombre from jugadores) x), '[]'),
    'stats', coalesce((select json_agg(s) from estadisticas s), '[]'),
    'pasados', coalesce((select json_agg(x) from (select id, fecha, hora from partidos where estado <> 'cancelado' and fecha <= p_hoy) x), '[]'),
    'historial', v_hist,
    'celulares', v_cel, 'inscripciones', v_ins, 'comida', v_com, 'registros', v_reg, 'gastos', v_gas,
    'encuestas', v_enc, 'votos', v_vot, 'mis', coalesce(v_mis, json_build_object('votos', '{}'::json, 'creadas', '[]'::json)),
    'sugerencias', v_sug, 'mvp', v_mvp, 'posiciones', v_pos, 'perfiles', v_per);
end $$;
revoke execute on function cargar_todo(date, text) from public;
grant execute on function cargar_todo(date, text) to anon, authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 29: un voto por persona en las encuestas
-- Antes el voto se guardaba por celular: si alguien cambiaba de celular o de navegador
-- (por ejemplo con la mudanza a futbolconamigos.com.ar) podía votar dos veces.
-- Ahora, si la misma persona vota desde otro celular, su voto anterior se reemplaza.
-- También limpia los votos repetidos que ya existan (queda el más nuevo).
-- Se puede correr más de una vez.
-- ============================================================

create or replace function votar(p_encuesta bigint, p_opcion int, p_nombre text, p_dispositivo text) returns void
language plpgsql security definer set search_path = public as $$
declare e record; v_j bigint;
begin
  select * into e from encuestas where id = p_encuesta;
  if e is null then raise exception 'Esa encuesta ya no existe'; end if;
  if e.cerrada then raise exception 'La encuesta está cerrada'; end if;
  if p_opcion is null or p_opcion < 0 or p_opcion >= jsonb_array_length(e.opciones) then raise exception 'Opción inválida'; end if;
  if char_length(coalesce(p_dispositivo, '')) < 4 then raise exception 'No se pudo identificar el celular'; end if;
  v_j := jugador_por_nombre(p_nombre);
  -- Si ya votó desde otro celular, ese voto se reemplaza por este
  if v_j is not null then
    delete from votos where encuesta_id = p_encuesta and jugador_id = v_j and dispositivo <> p_dispositivo;
  end if;
  insert into votos (encuesta_id, dispositivo, jugador_id, opcion)
  values (p_encuesta, p_dispositivo, v_j, p_opcion)
  on conflict (encuesta_id, dispositivo) do update set opcion = excluded.opcion, jugador_id = excluded.jugador_id, creado = now();
end $$;

-- Votos repetidos de una misma persona en una misma encuesta: queda el más nuevo
delete from votos v using votos w
 where v.encuesta_id = w.encuesta_id and v.jugador_id = w.jugador_id and v.jugador_id is not null
   and (v.creado < w.creado or (v.creado = w.creado and v.dispositivo < w.dispositivo));

select arreglar_duenos();

-- ============================================================
-- Actualización 30: ningún grupo se abre "por defecto"
-- Antes, si alguien entraba a la dirección sin el código de grupo (?g=...) y sin cuenta,
-- la app abría el primer grupo (el de los jueves). Ahora no abre ninguno:
-- - el organizador que entra con su cuenta ve su propio grupo;
-- - el jugador entra con el link de su grupo;
-- - un visitante sin link ve la página de información.
-- Para los jugadores de cuando la app era de un solo grupo: grupo_legado() le dice a su celular
-- cuál es su grupo, solo si tiene una clave (o un celular) de ese grupo.
-- Se puede correr más de una vez.
-- ============================================================

create or replace function grupo_actual() returns bigint
language plpgsql stable security definer set search_path = public as $$
declare h json; s text;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  s := lower(nullif(trim(h ->> 'x-grupo'), ''));
  if s is not null then
    return (select id from grupos where slug = s
              and (activo or prueba_hasta > now() or (public.yo() is not null and owner = public.yo())));
  end if;
  -- Sin código de grupo: solo el organizador con su cuenta ve el suyo. Nadie más ve ninguno.
  return (select id from grupos where public.yo() is not null and owner = public.yo() order by id limit 1);
end $$;
grant execute on function grupo_actual() to anon, authenticated, app_owner;

-- ¿Este celular es de un jugador del primer grupo, de cuando la app era de un solo grupo?
-- Devuelve el código del grupo solo si alguna de sus claves (o su celular) es de ese grupo.
create or replace function grupo_legado(p_claves text[], p_dispositivo text) returns text
language plpgsql volatile security definer set search_path = public as $$
declare v_slug text; v_antes text; v_ok boolean := false;
begin
  select slug into v_slug from grupos order by id limit 1;
  if v_slug is null then return null; end if;
  v_antes := current_setting('request.headers', true);
  -- se mira solo dentro de ese grupo (las reglas de la base no dejan ver los demás)
  perform set_config('request.headers', json_build_object('x-grupo', v_slug)::text, true);
  begin
    select exists (select 1 from claves where clave::text = any (coalesce(p_claves[1:20], '{}'::text[])))
        or (char_length(coalesce(p_dispositivo, '')) >= 8
            and (exists (select 1 from registros where dispositivo = p_dispositivo)
                 or exists (select 1 from celulares where dispositivo = p_dispositivo)))
      into v_ok;
  exception when others then v_ok := false;
  end;
  perform set_config('request.headers', coalesce(v_antes, ''), true);
  return case when v_ok then v_slug end;
end $$;
revoke execute on function grupo_legado(text[], text) from public;
grant execute on function grupo_legado(text[], text) to anon, authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 31: cierre de la votación del MVP
-- - La votación cierra sola 24 horas después de que empieza el partido (antes eran 48).
-- - También cierra sola apenas votan todos los que jugaron.
-- - El organizador la puede cerrar antes, o reabrirla (queda abierta 24 horas más).
-- Requiere la actualización 28. Se puede correr más de una vez.
-- ============================================================

-- Hasta cuándo se vota (hora de Córdoba). Vacío = 24 horas después del inicio.
alter table partidos add column if not exists mvp_hasta timestamp;

create or replace function mvp_abierto(p_partido bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select estado <> 'cancelado'
                      and ahora() >= fecha + coalesce(nullif(hora, '')::time, '21:00'::time)
                      and ahora() <  coalesce(mvp_hasta, fecha + coalesce(nullif(hora, '')::time, '21:00'::time) + interval '24 hours')
                     from partidos where id = p_partido), false)
$$;

-- Votar (o cambiar el voto). Si con este voto ya votaron todos, se cierra.
create or replace function votar_mvp(p_partido bigint, p_nombre text, p_clave uuid, p_elegido bigint, p_dispositivo text default '')
returns json language plpgsql security definer set search_path = public as $$
declare v_j bigint; v_nueva uuid; v_jugaron int; v_votaron int;
begin
  if not mvp_abierto(p_partido) then raise exception 'La votación del MVP de este partido está cerrada'; end if;
  select id into v_j from jugadores where lower(nombre) = lower(regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g'));
  if v_j is null or not exists (select 1 from inscripciones where partido_id = p_partido and jugador_id = v_j and (estado = 'anotado' or (estado = 'suplente' and es_convocatoria(p_partido)))) then
    raise exception 'Solo votan los que jugaron este partido';
  end if;
  if not (exists (select 1 from claves where jugador_id = v_j and clave = p_clave) or clave_por_celular(v_j, p_dispositivo) is not null) then
    if exists (select 1 from claves where jugador_id = v_j) then raise exception 'Votá desde el celular con el que te anotaste'; end if;
    insert into claves (jugador_id) values (v_j) returning clave into v_nueva;
  end if;
  if p_elegido = v_j then raise exception 'No te podés votar a vos mismo'; end if;
  if not exists (select 1 from inscripciones where partido_id = p_partido and jugador_id = p_elegido and (estado = 'anotado' or (estado = 'suplente' and es_convocatoria(p_partido)))) then
    raise exception 'Ese jugador no jugó este partido';
  end if;
  insert into mvp_votos (partido_id, votante, elegido) values (p_partido, v_j, p_elegido)
    on conflict (partido_id, votante) do update set elegido = excluded.elegido, creado = now();
  -- ¿Ya votaron todos? Se cierra (salvo que el organizador la haya reabierto a mano)
  select count(*) into v_jugaron from inscripciones
   where partido_id = p_partido and (estado = 'anotado' or (estado = 'suplente' and es_convocatoria(p_partido)));
  select count(*) into v_votaron from mvp_votos v
   where v.partido_id = p_partido and exists (select 1 from inscripciones i where i.partido_id = p_partido and i.jugador_id = v.votante
                                               and (i.estado = 'anotado' or (i.estado = 'suplente' and es_convocatoria(p_partido))));
  if v_votaron >= v_jugaron then
    update partidos set mvp_hasta = ahora() where id = p_partido and mvp_hasta is null;
  end if;
  return json_build_object('clave', v_nueva);
end $$;
revoke execute on function votar_mvp(bigint, text, uuid, bigint, text) from public;
grant execute on function votar_mvp(bigint, text, uuid, bigint, text) to anon, authenticated;

-- El organizador cierra la votación ya, o la reabre por 24 horas más
create or replace function mvp_cerrar(p_partido bigint, p_cerrar boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  update partidos set mvp_hasta = case when p_cerrar then ahora() else ahora() + interval '24 hours' end
   where id = p_partido and estado <> 'cancelado';
  if not found then raise exception 'No se encontró el partido'; end if;
end $$;
revoke execute on function mvp_cerrar(bigint, boolean) from public, anon;
grant execute on function mvp_cerrar(bigint, boolean) to authenticated;

-- cargar_todo(): igual que antes, pero el historial trae también hasta cuándo se votó el MVP
create or replace function cargar_todo(p_hoy date, p_dispositivo text) returns json
language plpgsql stable set search_path = public as $$
declare
  r json; v_grupo json; v_actual bigint; v_partido partidos; v_pid bigint; v_es_actual boolean := false;
  v_cel json := '[]'; v_ins json := '[]'; v_com json := '[]'; v_reg json := '[]'; v_gas json := '[]';
  v_sug json := '[]'; v_pos json := '[]'; v_per json := '[]'; v_mvp json := '[]'; v_mis json;
  v_enc json; v_vot json := '[]'; v_ids bigint[]; v_hist json; v_conf json;
begin
  begin v_grupo := mi_grupo(); exception when others then v_grupo := null; end;
  if v_grupo is not null and (v_grupo ->> 'slug') is null then
    return json_build_object('sinGrupo', true, 'grupo', v_grupo);
  end if;

  select to_json(c) into v_conf from config c where c.id = 1 limit 1;
  if v_conf is null then raise exception 'No se encontró la configuración del grupo'; end if;

  v_actual := partido_actual();
  if v_actual is not null then
    select * into v_partido from partidos where id = v_actual;
    v_es_actual := found;
  end if;
  if not v_es_actual then
    select * into v_partido from partidos order by fecha desc, id desc limit 1;
  end if;
  v_pid := v_partido.id;

  select coalesce(json_agg(h order by h.fecha desc, h.id desc), '[]') into v_hist from (
    select id, fecha, hora, estado, equipos, resultado, lugar, maps_url, mvp_hasta from partidos
     where fecha <= p_hoy order by fecha desc, id desc limit 40) h;

  begin select coalesce(json_agg(x), '[]') into v_cel from (select dispositivo, etiqueta, jugador_id from celulares) x;
  exception when others then v_cel := '[]'; end;

  if v_pid is not null then
    select coalesce(json_agg(x order by x.creado, x.jugador_id), '[]') into v_ins from (
      select jugador_id, estado, pago, creado, invitado_por, aviso_pago from inscripciones where partido_id = v_pid) x;
    select coalesce(json_agg(x order by x.creado), '[]') into v_com from (
      select jugador_id, invitado_por, creado from comida where partido_id = v_pid) x;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_reg from (
      select jugador_id, dispositivo, equipo, accion, creado from registros where partido_id = v_pid) x;
    exception when others then v_reg := '[]'; end;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_gas from (
      select id, jugador_id, monto, detalle, creado from gastos where partido_id = v_pid) x;
    exception when others then v_gas := '[]'; end;
  end if;

  -- Encuestas: las abiertas (10) y el historial de las finalizadas (30)
  select (coalesce((select jsonb_agg(e order by e.creado desc) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where not cerrada order by creado desc limit 10) e), '[]')
        || coalesce((select jsonb_agg(e order by e.cerrada_en desc nulls last) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where cerrada order by cerrada_en desc nulls last limit 30) e), '[]'))::json
    into v_enc;
  select array_agg((e ->> 'id')::bigint) into v_ids from json_array_elements(v_enc) e;
  if v_ids is not null then
    select coalesce(json_agg(x order by x.creado), '[]') into v_vot from (
      select encuesta_id, jugador_id, opcion, creado from votos where encuesta_id = any (v_ids)) x;
  end if;
  begin v_mis := mis_encuestas(coalesce(p_dispositivo, '')); exception when others then v_mis := null; end;
  begin v_sug := coalesce(sugerencias_admin(), '[]'); exception when others then v_sug := '[]'; end;

  -- MVP del partido y del historial
  begin
    select coalesce(json_agg(x), '[]') into v_mvp from (
      select partido_id, votante, elegido from mvp_votos
       where partido_id = v_pid or partido_id in (select (h ->> 'id')::bigint from json_array_elements(v_hist) h)) x;
  exception when others then v_mvp := '[]'; end;
  begin select coalesce(json_agg(x), '[]') into v_pos from (select jugador_id, pos from posiciones) x;
  exception when others then v_pos := '[]'; end;
  begin select coalesce(json_agg(x), '[]') into v_per from (select jugador_id, nacimiento, clubes, actualizado from perfiles) x;
  exception when others then v_per := '[]'; end;

  return json_build_object(
    'version', version_grupo(),
    'grupo', v_grupo,
    'config', v_conf,
    'esActual', v_es_actual,
    'partido', case when v_pid is null then null else to_json(v_partido) end,
    'jugadores', coalesce((select json_agg(x) from (select id, nombre from jugadores) x), '[]'),
    'stats', coalesce((select json_agg(s) from estadisticas s), '[]'),
    'pasados', coalesce((select json_agg(x) from (select id, fecha, hora from partidos where estado <> 'cancelado' and fecha <= p_hoy) x), '[]'),
    'historial', v_hist,
    'celulares', v_cel, 'inscripciones', v_ins, 'comida', v_com, 'registros', v_reg, 'gastos', v_gas,
    'encuestas', v_enc, 'votos', v_vot, 'mis', coalesce(v_mis, json_build_object('votos', '{}'::json, 'creadas', '[]'::json)),
    'sugerencias', v_sug, 'mvp', v_mvp, 'posiciones', v_pos, 'perfiles', v_per);
end $$;
revoke execute on function cargar_todo(date, text) from public;
grant execute on function cargar_todo(date, text) to anon, authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 32: el celular de los que anota el organizador
-- Si el organizador anotó a alguien, ese jugador no tenía celular y no podía votar el MVP.
-- - Al votar el MVP, el jugador elige su nombre y el celular queda a su nombre
--   (si ese nombre todavía no estaba en otro celular).
-- - El organizador puede mandarle a cualquier jugador un link personal: al abrirlo,
--   ese celular queda a su nombre (sirve también si cambió de celular).
-- Requiere la actualización 31. Se puede correr más de una vez.
-- ============================================================

create or replace function votar_mvp(p_partido bigint, p_nombre text, p_clave uuid, p_elegido bigint, p_dispositivo text default '')
returns json language plpgsql security definer set search_path = public as $$
declare v_j bigint; v_nueva uuid; v_jugaron int; v_votaron int;
begin
  if not mvp_abierto(p_partido) then raise exception 'La votación del MVP de este partido está cerrada'; end if;
  select id into v_j from jugadores where lower(nombre) = lower(regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g'));
  if v_j is null or not exists (select 1 from inscripciones where partido_id = p_partido and jugador_id = v_j and (estado = 'anotado' or (estado = 'suplente' and es_convocatoria(p_partido)))) then
    raise exception 'Solo votan los que jugaron este partido';
  end if;
  if not (exists (select 1 from claves where jugador_id = v_j and clave = p_clave) or clave_por_celular(v_j, p_dispositivo) is not null) then
    if exists (select 1 from claves where jugador_id = v_j) then
      raise exception 'Este nombre ya está en otro celular. Pedile al organizador el link para votar desde este.';
    end if;
    insert into claves (jugador_id) values (v_j) returning clave into v_nueva;
  end if;
  -- Este celular queda a su nombre (si todavía no era de nadie)
  if char_length(coalesce(p_dispositivo, '')) >= 8 then
    insert into celulares (dispositivo, jugador_id) values (left(p_dispositivo, 64), v_j)
      on conflict (grupo_id, dispositivo) do update set jugador_id = coalesce(celulares.jugador_id, excluded.jugador_id), actualizado = now();
  end if;
  if p_elegido = v_j then raise exception 'No te podés votar a vos mismo'; end if;
  if not exists (select 1 from inscripciones where partido_id = p_partido and jugador_id = p_elegido and (estado = 'anotado' or (estado = 'suplente' and es_convocatoria(p_partido)))) then
    raise exception 'Ese jugador no jugó este partido';
  end if;
  insert into mvp_votos (partido_id, votante, elegido) values (p_partido, v_j, p_elegido)
    on conflict (partido_id, votante) do update set elegido = excluded.elegido, creado = now();
  -- ¿Ya votaron todos? Se cierra (salvo que el organizador la haya reabierto a mano)
  select count(*) into v_jugaron from inscripciones
   where partido_id = p_partido and (estado = 'anotado' or (estado = 'suplente' and es_convocatoria(p_partido)));
  select count(*) into v_votaron from mvp_votos v
   where v.partido_id = p_partido and exists (select 1 from inscripciones i where i.partido_id = p_partido and i.jugador_id = v.votante
                                               and (i.estado = 'anotado' or (i.estado = 'suplente' and es_convocatoria(p_partido))));
  if v_votaron >= v_jugaron then
    update partidos set mvp_hasta = ahora() where id = p_partido and mvp_hasta is null;
  end if;
  return json_build_object('clave', v_nueva);
end $$;
revoke execute on function votar_mvp(bigint, text, uuid, bigint, text) from public;
grant execute on function votar_mvp(bigint, text, uuid, bigint, text) to anon, authenticated;

-- Organizador: la clave del jugador para armar su link personal (la crea si no tiene)
create or replace function admin_link_jugador(p_jugador bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  perform exigir_admin();
  if not exists (select 1 from jugadores where id = p_jugador) then raise exception 'No se encontró el jugador'; end if;
  select clave into v from claves where jugador_id = p_jugador;
  if v is null then insert into claves (jugador_id) values (p_jugador) returning clave into v; end if;
  return v;
end $$;
revoke execute on function admin_link_jugador(bigint) from public, anon;
grant execute on function admin_link_jugador(bigint) to authenticated;

-- El jugador abre su link: si la clave es la suya, este celular queda a su nombre. Devuelve el nombre.
create or replace function vincular_celular(p_jugador bigint, p_clave uuid, p_dispositivo text) returns text
language plpgsql security definer set search_path = public as $$
declare v_nombre text;
begin
  if not exists (select 1 from claves where jugador_id = p_jugador and clave = p_clave) then
    raise exception 'El link no es válido. Pedile uno nuevo al organizador.';
  end if;
  select nombre into v_nombre from jugadores where id = p_jugador;
  if char_length(coalesce(p_dispositivo, '')) >= 8 then
    insert into celulares (dispositivo, jugador_id) values (left(p_dispositivo, 64), p_jugador)
      on conflict (grupo_id, dispositivo) do update set jugador_id = excluded.jugador_id, actualizado = now();
  end if;
  return v_nombre;
end $$;
revoke execute on function vincular_celular(bigint, uuid, text) from public;
grant execute on function vincular_celular(bigint, uuid, text) to anon, authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 33: foto del MVP
-- El organizador le pone una foto al MVP de cada partido. Sale en la tarjeta y en la imagen para el grupo.
-- Requiere la actualización 31. Se puede correr más de una vez.
-- ============================================================

alter table partidos add column if not exists mvp_foto text not null default '';

create or replace function mvp_foto(p_partido bigint, p_url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  if coalesce(p_url, '') <> '' and p_url !~ '^https://' then raise exception 'La foto no es válida'; end if;
  update partidos set mvp_foto = left(coalesce(p_url, ''), 500) where id = p_partido;
  if not found then raise exception 'No se encontró el partido'; end if;
end $$;
revoke execute on function mvp_foto(bigint, text) from public, anon;
grant execute on function mvp_foto(bigint, text) to authenticated;

-- cargar_todo(): el historial trae también la foto del MVP
create or replace function cargar_todo(p_hoy date, p_dispositivo text) returns json
language plpgsql stable set search_path = public as $$
declare
  r json; v_grupo json; v_actual bigint; v_partido partidos; v_pid bigint; v_es_actual boolean := false;
  v_cel json := '[]'; v_ins json := '[]'; v_com json := '[]'; v_reg json := '[]'; v_gas json := '[]';
  v_sug json := '[]'; v_pos json := '[]'; v_per json := '[]'; v_mvp json := '[]'; v_mis json;
  v_enc json; v_vot json := '[]'; v_ids bigint[]; v_hist json; v_conf json;
begin
  begin v_grupo := mi_grupo(); exception when others then v_grupo := null; end;
  if v_grupo is not null and (v_grupo ->> 'slug') is null then
    return json_build_object('sinGrupo', true, 'grupo', v_grupo);
  end if;

  select to_json(c) into v_conf from config c where c.id = 1 limit 1;
  if v_conf is null then raise exception 'No se encontró la configuración del grupo'; end if;

  v_actual := partido_actual();
  if v_actual is not null then
    select * into v_partido from partidos where id = v_actual;
    v_es_actual := found;
  end if;
  if not v_es_actual then
    select * into v_partido from partidos order by fecha desc, id desc limit 1;
  end if;
  v_pid := v_partido.id;

  select coalesce(json_agg(h order by h.fecha desc, h.id desc), '[]') into v_hist from (
    select id, fecha, hora, estado, equipos, resultado, lugar, maps_url, mvp_hasta, mvp_foto from partidos
     where fecha <= p_hoy order by fecha desc, id desc limit 40) h;

  begin select coalesce(json_agg(x), '[]') into v_cel from (select dispositivo, etiqueta, jugador_id from celulares) x;
  exception when others then v_cel := '[]'; end;

  if v_pid is not null then
    select coalesce(json_agg(x order by x.creado, x.jugador_id), '[]') into v_ins from (
      select jugador_id, estado, pago, creado, invitado_por, aviso_pago from inscripciones where partido_id = v_pid) x;
    select coalesce(json_agg(x order by x.creado), '[]') into v_com from (
      select jugador_id, invitado_por, creado from comida where partido_id = v_pid) x;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_reg from (
      select jugador_id, dispositivo, equipo, accion, creado from registros where partido_id = v_pid) x;
    exception when others then v_reg := '[]'; end;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_gas from (
      select id, jugador_id, monto, detalle, creado from gastos where partido_id = v_pid) x;
    exception when others then v_gas := '[]'; end;
  end if;

  -- Encuestas: las abiertas (10) y el historial de las finalizadas (30)
  select (coalesce((select jsonb_agg(e order by e.creado desc) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where not cerrada order by creado desc limit 10) e), '[]')
        || coalesce((select jsonb_agg(e order by e.cerrada_en desc nulls last) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where cerrada order by cerrada_en desc nulls last limit 30) e), '[]'))::json
    into v_enc;
  select array_agg((e ->> 'id')::bigint) into v_ids from json_array_elements(v_enc) e;
  if v_ids is not null then
    select coalesce(json_agg(x order by x.creado), '[]') into v_vot from (
      select encuesta_id, jugador_id, opcion, creado from votos where encuesta_id = any (v_ids)) x;
  end if;
  begin v_mis := mis_encuestas(coalesce(p_dispositivo, '')); exception when others then v_mis := null; end;
  begin v_sug := coalesce(sugerencias_admin(), '[]'); exception when others then v_sug := '[]'; end;

  -- MVP del partido y del historial
  begin
    select coalesce(json_agg(x), '[]') into v_mvp from (
      select partido_id, votante, elegido from mvp_votos
       where partido_id = v_pid or partido_id in (select (h ->> 'id')::bigint from json_array_elements(v_hist) h)) x;
  exception when others then v_mvp := '[]'; end;
  begin select coalesce(json_agg(x), '[]') into v_pos from (select jugador_id, pos from posiciones) x;
  exception when others then v_pos := '[]'; end;
  begin select coalesce(json_agg(x), '[]') into v_per from (select jugador_id, nacimiento, clubes, actualizado from perfiles) x;
  exception when others then v_per := '[]'; end;

  return json_build_object(
    'version', version_grupo(),
    'grupo', v_grupo,
    'config', v_conf,
    'esActual', v_es_actual,
    'partido', case when v_pid is null then null else to_json(v_partido) end,
    'jugadores', coalesce((select json_agg(x) from (select id, nombre from jugadores) x), '[]'),
    'stats', coalesce((select json_agg(s) from estadisticas s), '[]'),
    'pasados', coalesce((select json_agg(x) from (select id, fecha, hora from partidos where estado <> 'cancelado' and fecha <= p_hoy) x), '[]'),
    'historial', v_hist,
    'celulares', v_cel, 'inscripciones', v_ins, 'comida', v_com, 'registros', v_reg, 'gastos', v_gas,
    'encuestas', v_enc, 'votos', v_vot, 'mis', coalesce(v_mis, json_build_object('votos', '{}'::json, 'creadas', '[]'::json)),
    'sugerencias', v_sug, 'mvp', v_mvp, 'posiciones', v_pos, 'perfiles', v_per);
end $$;
revoke execute on function cargar_todo(date, text) from public;
grant execute on function cargar_todo(date, text) to anon, authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 34: varios amigos, y respuestas a las sugerencias
-- - Desde un celular se pueden sumar hasta 5 amigos por partido (antes, 1).
-- - El organizador responde cada sugerencia (por ejemplo "Ya está solucionado").
--   El jugador ve la respuesta cuando vuelve a entrar al link.
-- Requiere la actualización 33. Se puede correr más de una vez.
-- ============================================================

-- Hasta 5 amigos por celular en cada partido
create or replace function sumar_amigo_cel(p_nombre text, p_clave uuid, p_amigo text, p_juega boolean, p_come boolean,
                                           p_dispositivo text, p_equipo text default '') returns json
language plpgsql security definer set search_path = public as $$
declare
  v_p   bigint := exigir_partido();
  v_res json;
begin
  if char_length(coalesce(p_dispositivo, '')) < 8 then
    raise exception 'Actualizá la página e intentá de nuevo.';
  end if;
  if (select count(*) from registros where partido_id = v_p and dispositivo = p_dispositivo and accion = 'amigo') >= 5 then
    raise exception 'Ya sumaste 5 amigos. Si traés a alguien más, pedile al organizador que lo agregue.';
  end if;
  v_res := sumar_amigo(p_nombre, p_clave, p_amigo, p_juega, p_come);
  insert into registros (partido_id, jugador_id, dispositivo, equipo, accion)
  values (v_p, (v_res->>'amigo')::bigint, left(p_dispositivo, 64), left(coalesce(p_equipo, ''), 80), 'amigo');
  return v_res;
end $$;
revoke execute on function sumar_amigo_cel(text, uuid, text, boolean, boolean, text, text) from public;
grant execute on function sumar_amigo_cel(text, uuid, text, boolean, boolean, text, text) to anon, authenticated;

-- Respuesta del organizador
alter table sugerencias add column if not exists respuesta text not null default '';
alter table sugerencias add column if not exists respondida timestamptz;

create or replace function responder_sugerencia(p_id bigint, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare v text := left(trim(coalesce(p_texto, '')), 500);
begin
  perform exigir_admin();
  update sugerencias set respuesta = v, respondida = case when v = '' then null else now() end, leida = true where id = p_id;
  if not found then raise exception 'No se encontró la sugerencia'; end if;
end $$;
revoke execute on function responder_sugerencia(bigint, text) from public, anon;
grant execute on function responder_sugerencia(bigint, text) to authenticated;

-- El buzón del organizador trae también la respuesta
create or replace function sugerencias_admin() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform exigir_admin();
  return coalesce((select json_agg(x order by x.id desc) from (
    select s.id, s.texto, s.nombre, s.leida, s.creado, s.equipo, s.respuesta, s.respondida,
           s.dispositivo as cel_disp,
           c.etiqueta as cel_etiqueta,
           (select j.nombre from jugadores j where j.id = c.jugador_id) as cel_dueno,
           (select string_agg(distinct j.nombre, ', ') from registros r join jugadores j on j.id = r.jugador_id
             where r.dispositivo = s.dispositivo and s.dispositivo <> '' and r.accion <> 'amigo') as cel_nombres
      from sugerencias s left join celulares c on c.dispositivo = s.dispositivo and s.dispositivo <> ''
     order by s.id desc limit 100) x), '[]'::json);
end $$;

-- Las sugerencias que mandó este jugador (desde este celular o desde otro celular suyo), con la respuesta
create or replace function mis_sugerencias(p_dispositivo text) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_j bigint;
begin
  if char_length(coalesce(p_dispositivo, '')) < 8 then return '[]'::json; end if;
  select jugador_id into v_j from celulares where dispositivo = p_dispositivo;
  return coalesce((select json_agg(x order by x.id desc) from (
    select s.id, s.texto, s.creado, s.respuesta, s.respondida from sugerencias s
     where s.creado > now() - interval '120 days'
       and (s.dispositivo = p_dispositivo
            or (v_j is not null and s.dispositivo in (select dispositivo from celulares where jugador_id = v_j)))
     order by s.id desc limit 20) x), '[]'::json);
end $$;
revoke execute on function mis_sugerencias(text) from public;
grant execute on function mis_sugerencias(text) to anon, authenticated;

-- cargar_todo(): agrega las sugerencias propias con su respuesta
create or replace function cargar_todo(p_hoy date, p_dispositivo text) returns json
language plpgsql stable set search_path = public as $$
declare
  r json; v_grupo json; v_actual bigint; v_partido partidos; v_pid bigint; v_es_actual boolean := false;
  v_cel json := '[]'; v_ins json := '[]'; v_com json := '[]'; v_reg json := '[]'; v_gas json := '[]';
  v_sug json := '[]'; v_pos json := '[]'; v_per json := '[]'; v_mvp json := '[]'; v_mis json; v_msug json := '[]';
  v_enc json; v_vot json := '[]'; v_ids bigint[]; v_hist json; v_conf json;
begin
  begin v_grupo := mi_grupo(); exception when others then v_grupo := null; end;
  if v_grupo is not null and (v_grupo ->> 'slug') is null then
    return json_build_object('sinGrupo', true, 'grupo', v_grupo);
  end if;

  select to_json(c) into v_conf from config c where c.id = 1 limit 1;
  if v_conf is null then raise exception 'No se encontró la configuración del grupo'; end if;

  v_actual := partido_actual();
  if v_actual is not null then
    select * into v_partido from partidos where id = v_actual;
    v_es_actual := found;
  end if;
  if not v_es_actual then
    select * into v_partido from partidos order by fecha desc, id desc limit 1;
  end if;
  v_pid := v_partido.id;

  select coalesce(json_agg(h order by h.fecha desc, h.id desc), '[]') into v_hist from (
    select id, fecha, hora, estado, equipos, resultado, lugar, maps_url, mvp_hasta, mvp_foto from partidos
     where fecha <= p_hoy order by fecha desc, id desc limit 40) h;

  begin select coalesce(json_agg(x), '[]') into v_cel from (select dispositivo, etiqueta, jugador_id from celulares) x;
  exception when others then v_cel := '[]'; end;

  if v_pid is not null then
    select coalesce(json_agg(x order by x.creado, x.jugador_id), '[]') into v_ins from (
      select jugador_id, estado, pago, creado, invitado_por, aviso_pago from inscripciones where partido_id = v_pid) x;
    select coalesce(json_agg(x order by x.creado), '[]') into v_com from (
      select jugador_id, invitado_por, creado from comida where partido_id = v_pid) x;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_reg from (
      select jugador_id, dispositivo, equipo, accion, creado from registros where partido_id = v_pid) x;
    exception when others then v_reg := '[]'; end;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_gas from (
      select id, jugador_id, monto, detalle, creado from gastos where partido_id = v_pid) x;
    exception when others then v_gas := '[]'; end;
  end if;

  -- Encuestas: las abiertas (10) y el historial de las finalizadas (30)
  select (coalesce((select jsonb_agg(e order by e.creado desc) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where not cerrada order by creado desc limit 10) e), '[]')
        || coalesce((select jsonb_agg(e order by e.cerrada_en desc nulls last) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where cerrada order by cerrada_en desc nulls last limit 30) e), '[]'))::json
    into v_enc;
  select array_agg((e ->> 'id')::bigint) into v_ids from json_array_elements(v_enc) e;
  if v_ids is not null then
    select coalesce(json_agg(x order by x.creado), '[]') into v_vot from (
      select encuesta_id, jugador_id, opcion, creado from votos where encuesta_id = any (v_ids)) x;
  end if;
  begin v_mis := mis_encuestas(coalesce(p_dispositivo, '')); exception when others then v_mis := null; end;
  begin v_sug := coalesce(sugerencias_admin(), '[]'); exception when others then v_sug := '[]'; end;
  begin v_msug := coalesce(mis_sugerencias(coalesce(p_dispositivo, '')), '[]'); exception when others then v_msug := '[]'; end;

  -- MVP del partido y del historial
  begin
    select coalesce(json_agg(x), '[]') into v_mvp from (
      select partido_id, votante, elegido from mvp_votos
       where partido_id = v_pid or partido_id in (select (h ->> 'id')::bigint from json_array_elements(v_hist) h)) x;
  exception when others then v_mvp := '[]'; end;
  begin select coalesce(json_agg(x), '[]') into v_pos from (select jugador_id, pos from posiciones) x;
  exception when others then v_pos := '[]'; end;
  begin select coalesce(json_agg(x), '[]') into v_per from (select jugador_id, nacimiento, clubes, actualizado from perfiles) x;
  exception when others then v_per := '[]'; end;

  return json_build_object(
    'version', version_grupo(),
    'grupo', v_grupo,
    'config', v_conf,
    'esActual', v_es_actual,
    'partido', case when v_pid is null then null else to_json(v_partido) end,
    'jugadores', coalesce((select json_agg(x) from (select id, nombre from jugadores) x), '[]'),
    'stats', coalesce((select json_agg(s) from estadisticas s), '[]'),
    'pasados', coalesce((select json_agg(x) from (select id, fecha, hora from partidos where estado <> 'cancelado' and fecha <= p_hoy) x), '[]'),
    'historial', v_hist,
    'celulares', v_cel, 'inscripciones', v_ins, 'comida', v_com, 'registros', v_reg, 'gastos', v_gas,
    'encuestas', v_enc, 'votos', v_vot, 'mis', coalesce(v_mis, json_build_object('votos', '{}'::json, 'creadas', '[]'::json)),
    'sugerencias', v_sug, 'misSugerencias', v_msug, 'mvp', v_mvp, 'posiciones', v_pos, 'perfiles', v_per);
end $$;
revoke execute on function cargar_todo(date, text) from public;
grant execute on function cargar_todo(date, text) to anon, authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 35: jugadores borrados y votos del MVP privados
-- - Si se borró un jugador que ya había jugado, en los equipos viejos queda su lugar
--   ("Jugador borrado"). El organizador puede decir quién era: se le suman esos
--   partidos, victorias y derrotas a ese jugador.
-- - A quién votó cada uno en el MVP lo ve solo el organizador. Los demás ven los totales
--   (y su propio voto).
-- Requiere la actualización 34. Se puede correr más de una vez.
-- ============================================================

-- El organizador dice quién era un jugador borrado
create or replace function reasignar_borrado(p_viejo bigint, p_jugador bigint) returns int
language plpgsql security definer set search_path = public as $$
declare pr record; a jsonb; b jsonb; n int := 0;
begin
  perform exigir_admin();
  if exists (select 1 from jugadores where id = p_viejo) then raise exception 'Ese jugador no está borrado'; end if;
  if not exists (select 1 from jugadores where id = p_jugador) then raise exception 'Elegí un jugador de la lista'; end if;
  for pr in select id, equipos, estado from partidos
             where equipos is not null
               and (equipos->'a' @> jsonb_build_array(p_viejo) or equipos->'b' @> jsonb_build_array(p_viejo)) loop
    if pr.equipos->'a' @> jsonb_build_array(p_jugador) or pr.equipos->'b' @> jsonb_build_array(p_jugador) then
      raise exception 'Ese jugador ya estaba en uno de esos partidos. Elegí a otro.';
    end if;
    -- En los equipos, el lugar del borrado pasa a ser de este jugador
    select coalesce(jsonb_agg(v order by o), '[]') into a from (
      select v, min(o) o from (
        select case when (x #>> '{}')::bigint = p_viejo then to_jsonb(p_jugador) else x end v, o
          from jsonb_array_elements(pr.equipos->'a') with ordinality t(x, o)) z group by v) y;
    select coalesce(jsonb_agg(v order by o), '[]') into b from (
      select v, min(o) o from (
        select case when (x #>> '{}')::bigint = p_viejo then to_jsonb(p_jugador) else x end v, o
          from jsonb_array_elements(pr.equipos->'b') with ordinality t(x, o)) z
       where not (a @> jsonb_build_array(v)) group by v) y;
    update partidos set equipos = jsonb_build_object('a', a, 'b', b) where id = pr.id;
    -- Y cuenta como que jugó ese partido
    if pr.estado <> 'cancelado' then
      insert into inscripciones (partido_id, jugador_id, estado) values (pr.id, p_jugador, 'anotado')
        on conflict (partido_id, jugador_id) do update set estado = 'anotado';
    end if;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'No se encontró ese jugador borrado en los equipos'; end if;
  return n;
end $$;
revoke execute on function reasignar_borrado(bigint, bigint) from public, anon;
grant execute on function reasignar_borrado(bigint, bigint) to authenticated;

-- Votos del MVP: el organizador ve todo; los demás, a quién se votó pero no quién (salvo su propio voto)
create or replace function mvp_publico(p_partidos bigint[], p_dispositivo text) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_admin boolean := false; v_yo bigint;
begin
  begin v_admin := es_admin(); exception when others then v_admin := false; end;
  if char_length(coalesce(p_dispositivo, '')) >= 8 then
    select jugador_id into v_yo from celulares where dispositivo = p_dispositivo;
  end if;
  return coalesce((select json_agg(x) from (
    select partido_id,
           case when v_admin or votante = v_yo then votante end as votante,
           elegido
      from mvp_votos where partido_id = any (p_partidos)
     order by partido_id, elegido, md5(votante::text || creado::text)) x), '[]'::json);
end $$;
revoke execute on function mvp_publico(bigint[], text) from public;
grant execute on function mvp_publico(bigint[], text) to anon, authenticated;

-- La tabla ya no se puede leer directo desde el link
revoke select on mvp_votos from anon, authenticated;
drop policy if exists "ver su grupo" on mvp_votos;

-- cargar_todo(): los votos del MVP salen de mvp_publico()
create or replace function cargar_todo(p_hoy date, p_dispositivo text) returns json
language plpgsql stable set search_path = public as $$
declare
  r json; v_grupo json; v_actual bigint; v_partido partidos; v_pid bigint; v_es_actual boolean := false;
  v_cel json := '[]'; v_ins json := '[]'; v_com json := '[]'; v_reg json := '[]'; v_gas json := '[]';
  v_sug json := '[]'; v_pos json := '[]'; v_per json := '[]'; v_mvp json := '[]'; v_mis json; v_msug json := '[]';
  v_enc json; v_vot json := '[]'; v_ids bigint[]; v_hist json; v_conf json;
begin
  begin v_grupo := mi_grupo(); exception when others then v_grupo := null; end;
  if v_grupo is not null and (v_grupo ->> 'slug') is null then
    return json_build_object('sinGrupo', true, 'grupo', v_grupo);
  end if;

  select to_json(c) into v_conf from config c where c.id = 1 limit 1;
  if v_conf is null then raise exception 'No se encontró la configuración del grupo'; end if;

  v_actual := partido_actual();
  if v_actual is not null then
    select * into v_partido from partidos where id = v_actual;
    v_es_actual := found;
  end if;
  if not v_es_actual then
    select * into v_partido from partidos order by fecha desc, id desc limit 1;
  end if;
  v_pid := v_partido.id;

  select coalesce(json_agg(h order by h.fecha desc, h.id desc), '[]') into v_hist from (
    select id, fecha, hora, estado, equipos, resultado, lugar, maps_url, mvp_hasta, mvp_foto from partidos
     where fecha <= p_hoy order by fecha desc, id desc limit 40) h;

  begin select coalesce(json_agg(x), '[]') into v_cel from (select dispositivo, etiqueta, jugador_id from celulares) x;
  exception when others then v_cel := '[]'; end;

  if v_pid is not null then
    select coalesce(json_agg(x order by x.creado, x.jugador_id), '[]') into v_ins from (
      select jugador_id, estado, pago, creado, invitado_por, aviso_pago from inscripciones where partido_id = v_pid) x;
    select coalesce(json_agg(x order by x.creado), '[]') into v_com from (
      select jugador_id, invitado_por, creado from comida where partido_id = v_pid) x;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_reg from (
      select jugador_id, dispositivo, equipo, accion, creado from registros where partido_id = v_pid) x;
    exception when others then v_reg := '[]'; end;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_gas from (
      select id, jugador_id, monto, detalle, creado from gastos where partido_id = v_pid) x;
    exception when others then v_gas := '[]'; end;
  end if;

  -- Encuestas: las abiertas (10) y el historial de las finalizadas (30)
  select (coalesce((select jsonb_agg(e order by e.creado desc) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where not cerrada order by creado desc limit 10) e), '[]')
        || coalesce((select jsonb_agg(e order by e.cerrada_en desc nulls last) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where cerrada order by cerrada_en desc nulls last limit 30) e), '[]'))::json
    into v_enc;
  select array_agg((e ->> 'id')::bigint) into v_ids from json_array_elements(v_enc) e;
  if v_ids is not null then
    select coalesce(json_agg(x order by x.creado), '[]') into v_vot from (
      select encuesta_id, jugador_id, opcion, creado from votos where encuesta_id = any (v_ids)) x;
  end if;
  begin v_mis := mis_encuestas(coalesce(p_dispositivo, '')); exception when others then v_mis := null; end;
  begin v_sug := coalesce(sugerencias_admin(), '[]'); exception when others then v_sug := '[]'; end;
  begin v_msug := coalesce(mis_sugerencias(coalesce(p_dispositivo, '')), '[]'); exception when others then v_msug := '[]'; end;

  -- MVP del partido y del historial
  begin
    v_mvp := mvp_publico(array_append(array(select (h ->> 'id')::bigint from json_array_elements(v_hist) h), v_pid), coalesce(p_dispositivo, ''));
  exception when others then v_mvp := '[]'; end;
  begin select coalesce(json_agg(x), '[]') into v_pos from (select jugador_id, pos from posiciones) x;
  exception when others then v_pos := '[]'; end;
  begin select coalesce(json_agg(x), '[]') into v_per from (select jugador_id, nacimiento, clubes, actualizado from perfiles) x;
  exception when others then v_per := '[]'; end;

  return json_build_object(
    'version', version_grupo(),
    'grupo', v_grupo,
    'config', v_conf,
    'esActual', v_es_actual,
    'partido', case when v_pid is null then null else to_json(v_partido) end,
    'jugadores', coalesce((select json_agg(x) from (select id, nombre from jugadores) x), '[]'),
    'stats', coalesce((select json_agg(s) from estadisticas s), '[]'),
    'pasados', coalesce((select json_agg(x) from (select id, fecha, hora from partidos where estado <> 'cancelado' and fecha <= p_hoy) x), '[]'),
    'historial', v_hist,
    'celulares', v_cel, 'inscripciones', v_ins, 'comida', v_com, 'registros', v_reg, 'gastos', v_gas,
    'encuestas', v_enc, 'votos', v_vot, 'mis', coalesce(v_mis, json_build_object('votos', '{}'::json, 'creadas', '[]'::json)),
    'sugerencias', v_sug, 'misSugerencias', v_msug, 'mvp', v_mvp, 'posiciones', v_pos, 'perfiles', v_per);
end $$;
revoke execute on function cargar_todo(date, text) from public;
grant execute on function cargar_todo(date, text) to anon, authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 36: privacidad del perfil, jugadores archivados, nombres del tercer tiempo
--                   y resumen del año
-- - Desde el link se ve la edad y el día del cumpleaños, no la fecha de nacimiento completa
--   (la completa la ven solo el organizador y el propio jugador).
-- - "Borrar" un jugador ahora lo archiva: deja de aparecer en las listas, pero el historial
--   y las estadísticas no pierden nada. Se puede restaurar.
-- - En el tercer tiempo, desde el link solo se pueden poner nombres que ya están en el grupo.
-- - resumen_anio(): los números del año para el resumen tipo "Wrapped".
-- Requiere la actualización 35. Se puede correr más de una vez.
-- ============================================================

-- ---------- Perfiles: edad y cumpleaños, sin la fecha completa ----------
create or replace function perfiles_publicos(p_dispositivo text) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_admin boolean := false; v_yo bigint; v_hoy date := ahora()::date;
begin
  begin v_admin := es_admin(); exception when others then v_admin := false; end;
  begin v_yo := (select id from jugadores where lower(nombre) = lower(quien_soy(coalesce(p_dispositivo, '')))); exception when others then v_yo := null; end;
  return coalesce((select json_agg(x) from (
    select jugador_id,
           case when v_admin or jugador_id = v_yo then nacimiento end as nacimiento,
           case when nacimiento is not null then extract(year from age(v_hoy, nacimiento))::int end as edad,
           case when nacimiento is not null then to_char(nacimiento, 'MM-DD') end as cumple,
           clubes, actualizado
      from perfiles) x), '[]'::json);
end $$;
revoke execute on function perfiles_publicos(text) from public;
grant execute on function perfiles_publicos(text) to anon, authenticated;

-- La tabla ya no se puede leer directo desde el link
revoke select on perfiles from anon, authenticated;
drop policy if exists "ver su grupo" on perfiles;

-- ---------- Jugadores archivados ----------
alter table jugadores add column if not exists archivado boolean not null default false;

-- "Borrar" ahora archiva: no se pierde nada del historial ni de las estadísticas
create or replace function borrar_jugador(p_jugador bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  update jugadores set archivado = true where id = p_jugador;
  if not found then raise exception 'Ese nombre ya no existe'; end if;
end $$;
revoke execute on function borrar_jugador(bigint) from public, anon;
grant execute on function borrar_jugador(bigint) to authenticated;

create or replace function restaurar_jugador(p_jugador bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  update jugadores set archivado = false where id = p_jugador;
  if not found then raise exception 'Ese nombre ya no existe'; end if;
end $$;
revoke execute on function restaurar_jugador(bigint) from public, anon;
grant execute on function restaurar_jugador(bigint) to authenticated;

-- Si un archivado vuelve a anotarse (o el organizador lo agrega), deja de estar archivado
create or replace function jugador_por_nombre(p_nombre text) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_nombre text := regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v bigint;
begin
  if char_length(v_nombre) < 2 or char_length(v_nombre) > 30 then
    raise exception 'Poné un nombre de 2 a 30 letras';
  end if;
  select id into v from jugadores where lower(nombre) = lower(v_nombre);
  if v is null then
    insert into jugadores (nombre) values (v_nombre) on conflict do nothing returning id into v;
    if v is null then select id into v from jugadores where lower(nombre) = lower(v_nombre); end if;
  else
    update jugadores set archivado = false where id = v and archivado;
  end if;
  return v;
end $$;

-- ---------- Tercer tiempo: desde el link, solo nombres del grupo ----------
create or replace function exigir_del_grupo(p_nombre text) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_nombre text := regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g'); v_admin boolean := false;
begin
  begin v_admin := es_admin(); exception when others then v_admin := false; end;
  if v_admin then return; end if;
  if not exists (select 1 from jugadores where lower(nombre) = lower(v_nombre) and not archivado) then
    raise exception '% no está en el grupo. Elegí un nombre de la lista o pedile al organizador que lo agregue.', v_nombre;
  end if;
end $$;

create or replace function sumar_a_comida(p_nombre text) returns void
language plpgsql security definer set search_path = public as $$
declare v_p bigint := exigir_partido_comida();
begin
  perform exigir_del_grupo(p_nombre);
  insert into comida (partido_id, jugador_id) values (v_p, jugador_por_nombre(p_nombre))
  on conflict do nothing;
end $$;

create or replace function agregar_gasto(p_pagador text, p_monto integer, p_detalle text, p_dispositivo text) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_p bigint := exigir_partido_comida();
  v_j bigint;
  v_id bigint;
begin
  if coalesce(p_monto, 0) < 1 or p_monto > 10000000 then raise exception 'Poné un monto válido'; end if;
  perform exigir_del_grupo(p_pagador);
  v_j := jugador_por_nombre(p_pagador);
  -- El que puso plata entra en la división
  insert into comida (partido_id, jugador_id) values (v_p, v_j) on conflict do nothing;
  insert into gastos (partido_id, jugador_id, monto, detalle, dispositivo)
  values (v_p, v_j, p_monto, left(trim(coalesce(p_detalle, '')), 60), left(coalesce(p_dispositivo, ''), 64))
  returning id into v_id;
  return v_id;
end $$;

create or replace function comer_cel(p_nombre text, p_si boolean, p_clave uuid, p_dispositivo text) returns json
language plpgsql security definer set search_path = public as $$
declare v_j bigint; v_clave uuid;
begin
  if p_si then perform exigir_del_grupo(p_nombre); end if;
  select id into v_j from jugadores
   where lower(nombre) = lower(regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g'));
  v_clave := coalesce(clave_por_celular(v_j, p_dispositivo), p_clave);
  return comer(p_nombre, p_si, v_clave);
end $$;

-- ---------- Resumen del año ----------
create or replace function resumen_anio(p_anio int, p_dispositivo text) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_yo bigint; r json;
begin
  begin v_yo := (select id from jugadores where lower(nombre) = lower(quien_soy(coalesce(p_dispositivo, '')))); exception when others then v_yo := null; end;
  with par as (
    select id, fecha, equipos, resultado, mvp_hasta, hora from partidos
     where estado <> 'cancelado' and extract(year from fecha) = p_anio and fin_partido(fecha, hora) <= ahora()),
  jug as (select i.partido_id, i.jugador_id from inscripciones i join par on par.id = i.partido_id where i.estado = 'anotado'),
  asis as (select jugador_id, count(*) n from jug group by jugador_id),
  lado as (  -- de qué equipo fue cada uno en cada partido
    select par.id partido_id, (x #>> '{}')::bigint jugador_id, 'a' eq, par.resultado from par, jsonb_array_elements(coalesce(par.equipos->'a', '[]')) x
    union all
    select par.id, (x #>> '{}')::bigint, 'b', par.resultado from par, jsonb_array_elements(coalesce(par.equipos->'b', '[]')) x),
  gan as (select jugador_id, count(*) filter (where resultado = eq) g, count(*) filter (where resultado in ('a','b') and resultado <> eq) p,
                 count(*) filter (where resultado = 'empate') e from lado group by jugador_id),
  votos as (select v.partido_id, v.elegido, count(*) n from mvp_votos v join par on par.id = v.partido_id
             where coalesce(par.mvp_hasta, par.fecha + coalesce(nullif(par.hora, '')::time, '21:00'::time) + interval '24 hours') <= ahora()
             group by v.partido_id, v.elegido),
  mvps as (select elegido jugador_id, count(*) n from votos v
            where v.n = (select max(n) from votos w where w.partido_id = v.partido_id) group by elegido),
  mes as (select extract(month from fecha)::int m, count(*) n from par group by 1 order by 2 desc, 1 limit 1),
  com as (select c.partido_id, count(*) n from comida c join par on par.id = c.partido_id group by c.partido_id),
  comp as (  -- con quién compartí más veces el equipo
    select b.jugador_id, count(*) n from lado a join lado b on a.partido_id = b.partido_id and a.eq = b.eq and b.jugador_id <> a.jugador_id
     where a.jugador_id = v_yo group by b.jugador_id order by 2 desc limit 1),
  nom as (select id, nombre from jugadores)
  select json_build_object(
    'anio', p_anio,
    'partidos', (select count(*) from par),
    'jugadores', (select count(*) from asis),
    'presencias', (select coalesce(sum(n), 0) from asis),
    'asistencia', coalesce((select json_agg(json_build_object('nombre', nom.nombre, 'n', a.n) order by a.n desc, nom.nombre)
                              from (select * from asis order by n desc limit 5) a join nom on nom.id = a.jugador_id), '[]'),
    'mvp', coalesce((select json_agg(json_build_object('nombre', nom.nombre, 'n', m.n) order by m.n desc, nom.nombre)
                       from (select * from mvps order by n desc limit 5) m join nom on nom.id = m.jugador_id), '[]'),
    'ganadores', coalesce((select json_agg(json_build_object('nombre', nom.nombre, 'n', g.g) order by g.g desc, nom.nombre)
                             from (select * from gan where g > 0 order by g desc limit 5) g join nom on nom.id = g.jugador_id), '[]'),
    'pecheras', (select count(*) from par where resultado = 'a'),
    'sinPechera', (select count(*) from par where resultado = 'b'),
    'empates', (select count(*) from par where resultado = 'empate'),
    'mes', (select m from mes), 'mesPartidos', (select n from mes),
    'asados', (select count(*) from com), 'comensales', (select coalesce(round(avg(n)), 0) from com),
    'yo', case when v_yo is null then null else json_build_object(
      'nombre', (select nombre from nom where id = v_yo),
      'jugados', coalesce((select n from asis where jugador_id = v_yo), 0),
      'ganados', coalesce((select g from gan where jugador_id = v_yo), 0),
      'perdidos', coalesce((select p from gan where jugador_id = v_yo), 0),
      'empates', coalesce((select e from gan where jugador_id = v_yo), 0),
      'mvp', coalesce((select n from mvps where jugador_id = v_yo), 0),
      'puesto', (select count(*) + 1 from asis where n > coalesce((select n from asis where jugador_id = v_yo), 0)),
      'companero', (select nom.nombre from comp join nom on nom.id = comp.jugador_id),
      'companeroVeces', (select n from comp),
      'primero', (select min(par.fecha) from jug join par on par.id = jug.partido_id where jug.jugador_id = v_yo)) end
  ) into r;
  return r;
end $$;
revoke execute on function resumen_anio(int, text) from public;
grant execute on function resumen_anio(int, text) to anon, authenticated;

-- cargar_todo(): perfiles sin fecha completa y jugadores con su marca de archivado
create or replace function cargar_todo(p_hoy date, p_dispositivo text) returns json
language plpgsql stable set search_path = public as $$
declare
  r json; v_grupo json; v_actual bigint; v_partido partidos; v_pid bigint; v_es_actual boolean := false;
  v_cel json := '[]'; v_ins json := '[]'; v_com json := '[]'; v_reg json := '[]'; v_gas json := '[]';
  v_sug json := '[]'; v_pos json := '[]'; v_per json := '[]'; v_mvp json := '[]'; v_mis json; v_msug json := '[]';
  v_enc json; v_vot json := '[]'; v_ids bigint[]; v_hist json; v_conf json;
begin
  begin v_grupo := mi_grupo(); exception when others then v_grupo := null; end;
  if v_grupo is not null and (v_grupo ->> 'slug') is null then
    return json_build_object('sinGrupo', true, 'grupo', v_grupo);
  end if;

  select to_json(c) into v_conf from config c where c.id = 1 limit 1;
  if v_conf is null then raise exception 'No se encontró la configuración del grupo'; end if;

  v_actual := partido_actual();
  if v_actual is not null then
    select * into v_partido from partidos where id = v_actual;
    v_es_actual := found;
  end if;
  if not v_es_actual then
    select * into v_partido from partidos order by fecha desc, id desc limit 1;
  end if;
  v_pid := v_partido.id;

  select coalesce(json_agg(h order by h.fecha desc, h.id desc), '[]') into v_hist from (
    select id, fecha, hora, estado, equipos, resultado, lugar, maps_url, mvp_hasta, mvp_foto from partidos
     where fecha <= p_hoy order by fecha desc, id desc limit 40) h;

  begin select coalesce(json_agg(x), '[]') into v_cel from (select dispositivo, etiqueta, jugador_id from celulares) x;
  exception when others then v_cel := '[]'; end;

  if v_pid is not null then
    select coalesce(json_agg(x order by x.creado, x.jugador_id), '[]') into v_ins from (
      select jugador_id, estado, pago, creado, invitado_por, aviso_pago from inscripciones where partido_id = v_pid) x;
    select coalesce(json_agg(x order by x.creado), '[]') into v_com from (
      select jugador_id, invitado_por, creado from comida where partido_id = v_pid) x;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_reg from (
      select jugador_id, dispositivo, equipo, accion, creado from registros where partido_id = v_pid) x;
    exception when others then v_reg := '[]'; end;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_gas from (
      select id, jugador_id, monto, detalle, creado from gastos where partido_id = v_pid) x;
    exception when others then v_gas := '[]'; end;
  end if;

  -- Encuestas: las abiertas (10) y el historial de las finalizadas (30)
  select (coalesce((select jsonb_agg(e order by e.creado desc) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where not cerrada order by creado desc limit 10) e), '[]')
        || coalesce((select jsonb_agg(e order by e.cerrada_en desc nulls last) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where cerrada order by cerrada_en desc nulls last limit 30) e), '[]'))::json
    into v_enc;
  select array_agg((e ->> 'id')::bigint) into v_ids from json_array_elements(v_enc) e;
  if v_ids is not null then
    select coalesce(json_agg(x order by x.creado), '[]') into v_vot from (
      select encuesta_id, jugador_id, opcion, creado from votos where encuesta_id = any (v_ids)) x;
  end if;
  begin v_mis := mis_encuestas(coalesce(p_dispositivo, '')); exception when others then v_mis := null; end;
  begin v_sug := coalesce(sugerencias_admin(), '[]'); exception when others then v_sug := '[]'; end;
  begin v_msug := coalesce(mis_sugerencias(coalesce(p_dispositivo, '')), '[]'); exception when others then v_msug := '[]'; end;

  -- MVP del partido y del historial
  begin
    v_mvp := mvp_publico(array_append(array(select (h ->> 'id')::bigint from json_array_elements(v_hist) h), v_pid), coalesce(p_dispositivo, ''));
  exception when others then v_mvp := '[]'; end;
  begin select coalesce(json_agg(x), '[]') into v_pos from (select jugador_id, pos from posiciones) x;
  exception when others then v_pos := '[]'; end;
  begin v_per := perfiles_publicos(coalesce(p_dispositivo, ''));
  exception when others then v_per := '[]'; end;

  return json_build_object(
    'version', version_grupo(),
    'grupo', v_grupo,
    'config', v_conf,
    'esActual', v_es_actual,
    'partido', case when v_pid is null then null else to_json(v_partido) end,
    'jugadores', coalesce((select json_agg(x) from (select id, nombre, archivado from jugadores) x), '[]'),
    'stats', coalesce((select json_agg(s) from estadisticas s), '[]'),
    'pasados', coalesce((select json_agg(x) from (select id, fecha, hora from partidos where estado <> 'cancelado' and fecha <= p_hoy) x), '[]'),
    'historial', v_hist,
    'celulares', v_cel, 'inscripciones', v_ins, 'comida', v_com, 'registros', v_reg, 'gastos', v_gas,
    'encuestas', v_enc, 'votos', v_vot, 'mis', coalesce(v_mis, json_build_object('votos', '{}'::json, 'creadas', '[]'::json)),
    'sugerencias', v_sug, 'misSugerencias', v_msug, 'mvp', v_mvp, 'posiciones', v_pos, 'perfiles', v_per);
end $$;
revoke execute on function cargar_todo(date, text) from public;
grant execute on function cargar_todo(date, text) to anon, authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 37: resumen del año con empates
-- - Si varios empatan en el primer puesto (asistencia, MVP o victorias), vienen todos,
--   aunque sean más de 5.
-- Requiere la actualización 36. Se puede correr más de una vez.
-- ============================================================

create or replace function resumen_anio(p_anio int, p_dispositivo text) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_yo bigint; r json;
begin
  begin v_yo := (select id from jugadores where lower(nombre) = lower(quien_soy(coalesce(p_dispositivo, '')))); exception when others then v_yo := null; end;
  with par as (
    select id, fecha, equipos, resultado, mvp_hasta, hora from partidos
     where estado <> 'cancelado' and extract(year from fecha) = p_anio and fin_partido(fecha, hora) <= ahora()),
  jug as (select i.partido_id, i.jugador_id from inscripciones i join par on par.id = i.partido_id where i.estado = 'anotado'),
  asis as (select jugador_id, count(*) n from jug group by jugador_id),
  lado as (  -- de qué equipo fue cada uno en cada partido
    select par.id partido_id, (x #>> '{}')::bigint jugador_id, 'a' eq, par.resultado from par, jsonb_array_elements(coalesce(par.equipos->'a', '[]')) x
    union all
    select par.id, (x #>> '{}')::bigint, 'b', par.resultado from par, jsonb_array_elements(coalesce(par.equipos->'b', '[]')) x),
  gan as (select jugador_id, count(*) filter (where resultado = eq) g, count(*) filter (where resultado in ('a','b') and resultado <> eq) p,
                 count(*) filter (where resultado = 'empate') e from lado group by jugador_id),
  votos as (select v.partido_id, v.elegido, count(*) n from mvp_votos v join par on par.id = v.partido_id
             where coalesce(par.mvp_hasta, par.fecha + coalesce(nullif(par.hora, '')::time, '21:00'::time) + interval '24 hours') <= ahora()
             group by v.partido_id, v.elegido),
  mvps as (select elegido jugador_id, count(*) n from votos v
            where v.n = (select max(n) from votos w where w.partido_id = v.partido_id) group by elegido),
  mes as (select extract(month from fecha)::int m, count(*) n from par group by 1 order by 2 desc, 1 limit 1),
  com as (select c.partido_id, count(*) n from comida c join par on par.id = c.partido_id group by c.partido_id),
  comp as (  -- con quién compartí más veces el equipo
    select b.jugador_id, count(*) n from lado a join lado b on a.partido_id = b.partido_id and a.eq = b.eq and b.jugador_id <> a.jugador_id
     where a.jugador_id = v_yo group by b.jugador_id order by 2 desc limit 1),
  nom as (select id, nombre from jugadores)
  select json_build_object(
    'anio', p_anio,
    'partidos', (select count(*) from par),
    'jugadores', (select count(*) from asis),
    'presencias', (select coalesce(sum(n), 0) from asis),
    'asistencia', coalesce((select json_agg(json_build_object('nombre', nom.nombre, 'n', a.n) order by a.n desc, nom.nombre)
                              from (select * from (select *, row_number() over (order by n desc, jugador_id) rn, max(n) over () mx from asis) z where n = mx or rn <= 5) a join nom on nom.id = a.jugador_id), '[]'),
    'mvp', coalesce((select json_agg(json_build_object('nombre', nom.nombre, 'n', m.n) order by m.n desc, nom.nombre)
                       from (select * from (select *, row_number() over (order by n desc, jugador_id) rn, max(n) over () mx from mvps) z where n = mx or rn <= 5) m join nom on nom.id = m.jugador_id), '[]'),
    'ganadores', coalesce((select json_agg(json_build_object('nombre', nom.nombre, 'n', g.g) order by g.g desc, nom.nombre)
                             from (select * from (select *, row_number() over (order by g desc, jugador_id) rn, max(g) over () mx from gan where g > 0) z where g = mx or rn <= 5) g join nom on nom.id = g.jugador_id), '[]'),
    'pecheras', (select count(*) from par where resultado = 'a'),
    'sinPechera', (select count(*) from par where resultado = 'b'),
    'empates', (select count(*) from par where resultado = 'empate'),
    'mes', (select m from mes), 'mesPartidos', (select n from mes),
    'asados', (select count(*) from com), 'comensales', (select coalesce(round(avg(n)), 0) from com),
    'yo', case when v_yo is null then null else json_build_object(
      'nombre', (select nombre from nom where id = v_yo),
      'jugados', coalesce((select n from asis where jugador_id = v_yo), 0),
      'ganados', coalesce((select g from gan where jugador_id = v_yo), 0),
      'perdidos', coalesce((select p from gan where jugador_id = v_yo), 0),
      'empates', coalesce((select e from gan where jugador_id = v_yo), 0),
      'mvp', coalesce((select n from mvps where jugador_id = v_yo), 0),
      'puesto', (select count(*) + 1 from asis where n > coalesce((select n from asis where jugador_id = v_yo), 0)),
      'companero', (select nom.nombre from comp join nom on nom.id = comp.jugador_id),
      'companeroVeces', (select n from comp),
      'primero', (select min(par.fecha) from jug join par on par.id = jug.partido_id where jug.jugador_id = v_yo)) end
  ) into r;
  return r;
end $$;
revoke execute on function resumen_anio(int, text) from public;
grant execute on function resumen_anio(int, text) to anon, authenticated;

-- ============================================================
-- Actualización 38: el resumen cuenta apenas se carga el resultado
-- - resumen_rango(desde, hasta, dispositivo): los mismos números del resumen del año,
--   para cualquier período.
-- - Un partido cuenta para el resumen apenas el organizador carga quién ganó
--   (antes había que esperar a que terminara el horario del partido).
-- Requiere la actualización 37. Se puede correr más de una vez.
-- ============================================================

create or replace function resumen_rango(p_desde date, p_hasta date, p_dispositivo text) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_yo bigint; r json;
begin
  begin v_yo := (select id from jugadores where lower(nombre) = lower(quien_soy(coalesce(p_dispositivo, '')))); exception when others then v_yo := null; end;
  with par as (
    select id, fecha, equipos, resultado, mvp_hasta, hora from partidos
     where estado <> 'cancelado' and fecha between p_desde and p_hasta
       and (fin_partido(fecha, hora) <= ahora() or resultado is not null)),  -- con el resultado cargado ya cuenta
  jug as (select i.partido_id, i.jugador_id from inscripciones i join par on par.id = i.partido_id where i.estado = 'anotado'),
  asis as (select jugador_id, count(*) n from jug group by jugador_id),
  lado as (  -- de qué equipo fue cada uno en cada partido
    select par.id partido_id, (x #>> '{}')::bigint jugador_id, 'a' eq, par.resultado from par, jsonb_array_elements(coalesce(par.equipos->'a', '[]')) x
    union all
    select par.id, (x #>> '{}')::bigint, 'b', par.resultado from par, jsonb_array_elements(coalesce(par.equipos->'b', '[]')) x),
  gan as (select jugador_id, count(*) filter (where resultado = eq) g, count(*) filter (where resultado in ('a','b') and resultado <> eq) p,
                 count(*) filter (where resultado = 'empate') e from lado group by jugador_id),
  votos as (select v.partido_id, v.elegido, count(*) n from mvp_votos v join par on par.id = v.partido_id
             where coalesce(par.mvp_hasta, par.fecha + coalesce(nullif(par.hora, '')::time, '21:00'::time) + interval '24 hours') <= ahora()
             group by v.partido_id, v.elegido),
  mvps as (select elegido jugador_id, count(*) n from votos v
            where v.n = (select max(n) from votos w where w.partido_id = v.partido_id) group by elegido),
  mes as (select extract(month from fecha)::int m, count(*) n from par group by 1 order by 2 desc, 1 limit 1),
  com as (select c.partido_id, count(*) n from comida c join par on par.id = c.partido_id group by c.partido_id),
  comp as (  -- con quién compartí más veces el equipo
    select b.jugador_id, count(*) n from lado a join lado b on a.partido_id = b.partido_id and a.eq = b.eq and b.jugador_id <> a.jugador_id
     where a.jugador_id = v_yo group by b.jugador_id order by 2 desc limit 1),
  nom as (select id, nombre from jugadores)
  select json_build_object(
    'anio', extract(year from p_desde)::int,
    'partidos', (select count(*) from par),
    'jugadores', (select count(*) from asis),
    'presencias', (select coalesce(sum(n), 0) from asis),
    'asistencia', coalesce((select json_agg(json_build_object('nombre', nom.nombre, 'n', a.n) order by a.n desc, nom.nombre)
                              from (select * from (select *, row_number() over (order by n desc, jugador_id) rn, max(n) over () mx from asis) z where n = mx or rn <= 5) a join nom on nom.id = a.jugador_id), '[]'),
    'mvp', coalesce((select json_agg(json_build_object('nombre', nom.nombre, 'n', m.n) order by m.n desc, nom.nombre)
                       from (select * from (select *, row_number() over (order by n desc, jugador_id) rn, max(n) over () mx from mvps) z where n = mx or rn <= 5) m join nom on nom.id = m.jugador_id), '[]'),
    'ganadores', coalesce((select json_agg(json_build_object('nombre', nom.nombre, 'n', g.g) order by g.g desc, nom.nombre)
                             from (select * from (select *, row_number() over (order by g desc, jugador_id) rn, max(g) over () mx from gan where g > 0) z where g = mx or rn <= 5) g join nom on nom.id = g.jugador_id), '[]'),
    'pecheras', (select count(*) from par where resultado = 'a'),
    'sinPechera', (select count(*) from par where resultado = 'b'),
    'empates', (select count(*) from par where resultado = 'empate'),
    'mes', (select m from mes), 'mesPartidos', (select n from mes),
    'asados', (select count(*) from com), 'comensales', (select coalesce(round(avg(n)), 0) from com),
    'yo', case when v_yo is null then null else json_build_object(
      'nombre', (select nombre from nom where id = v_yo),
      'jugados', coalesce((select n from asis where jugador_id = v_yo), 0),
      'ganados', coalesce((select g from gan where jugador_id = v_yo), 0),
      'perdidos', coalesce((select p from gan where jugador_id = v_yo), 0),
      'empates', coalesce((select e from gan where jugador_id = v_yo), 0),
      'mvp', coalesce((select n from mvps where jugador_id = v_yo), 0),
      'puesto', (select count(*) + 1 from asis where n > coalesce((select n from asis where jugador_id = v_yo), 0)),
      'companero', (select nom.nombre from comp join nom on nom.id = comp.jugador_id),
      'companeroVeces', (select n from comp),
      'primero', (select min(par.fecha) from jug join par on par.id = jug.partido_id where jug.jugador_id = v_yo)) end
  ) into r;
  return r;
end $$;
revoke execute on function resumen_rango(date, date, text) from public;
grant execute on function resumen_rango(date, date, text) to anon, authenticated;

create or replace function resumen_anio(p_anio int, p_dispositivo text) returns json
language sql stable security definer set search_path = public as $$
  select resumen_rango(make_date(p_anio, 1, 1), make_date(p_anio, 12, 31), p_dispositivo);
$$;
revoke execute on function resumen_anio(int, text) from public;
grant execute on function resumen_anio(int, text) to anon, authenticated;
select arreglar_duenos();

-- ============================================================
-- Actualización 39: charla del partido y tarjetas del grupo
-- - Charla del partido: antes ("agitá el partido") y después ("comentá el partido").
--   Comentan los del grupo; el organizador puede borrar y cerrar la charla.
--   Avisos al celular: al organizador y a los jugadores que los activen.
-- - Tarjetas: cada jugador recibe un sobre en su primer partido y después cada 5 partidos.
--   El sobre sortea una tarjeta entre las que tiene desbloqueadas según sus partidos jugados.
--   Cada jugador puede poner su foto (y el organizador se la puede poner).
-- Requiere la actualización 38. Se puede correr más de una vez.
-- ============================================================

-- ---------- Charla del partido ----------
create table if not exists comentarios (
  id          bigint generated always as identity primary key,
  grupo_id    bigint not null references grupos(id) on delete cascade default grupo_actual(),
  partido_id  bigint not null references partidos(id) on delete cascade,
  jugador_id  bigint references jugadores(id) on delete set null,
  nombre      text not null check (char_length(nombre) between 1 and 40),
  texto       text not null check (char_length(texto) between 1 and 200),
  dispositivo text not null default '',
  organizador boolean not null default false,
  notificado  boolean not null default false,
  creado      timestamptz not null default now()
);
create index if not exists comentarios_partido on comentarios (partido_id, creado);
create index if not exists comentarios_sin_aviso on comentarios (notificado) where not notificado;
alter table comentarios enable row level security;
revoke all on comentarios from anon, authenticated;
drop policy if exists "app: solo su grupo" on comentarios;
create policy "app: solo su grupo" on comentarios for all to app_owner
  using (grupo_id = (select grupo_actual())) with check (grupo_id = (select grupo_actual()));

alter table partidos add column if not exists charla_cerrada boolean not null default false;

-- Los comentarios de un partido (sin datos del celular: solo si es tuyo)
create or replace function charla_publica(p_partido bigint, p_dispositivo text) returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x order by x.creado, x.id), '[]') from (
    select id, jugador_id, nombre, texto, organizador, creado,
           (char_length(coalesce(p_dispositivo, '')) >= 8 and dispositivo = p_dispositivo) as mio
      from comentarios where partido_id = p_partido order by creado desc, id desc limit 200) x
$$;
revoke execute on function charla_publica(bigint, text) from public;
grant execute on function charla_publica(bigint, text) to anon, authenticated;

create or replace function comentar(p_partido bigint, p_nombre text, p_texto text, p_dispositivo text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_p partidos; v_admin boolean := false; v_nombre text := regexp_replace(trim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v_texto text := regexp_replace(trim(coalesce(p_texto, '')), '[ \t]+', ' ', 'g'); v_j bigint; v_q text;
begin
  begin v_admin := es_admin(); exception when others then v_admin := false; end;
  select * into v_p from partidos where id = p_partido;
  if not found or v_p.estado = 'cancelado' then raise exception 'Ese partido no está disponible'; end if;
  if v_p.charla_cerrada and not v_admin then raise exception 'El organizador cerró la charla de este partido'; end if;
  if ahora() > fin_partido(v_p.fecha, v_p.hora) + interval '7 days' and not v_admin then raise exception 'La charla de este partido ya cerró'; end if;
  if char_length(v_texto) < 1 then raise exception 'Escribí algo para comentar'; end if;
  if char_length(v_texto) > 200 then raise exception 'El comentario puede tener hasta 200 letras'; end if;
  if v_admin then
    if v_nombre = '' then v_nombre := 'Organizador'; end if;
    insert into comentarios (partido_id, nombre, texto, dispositivo, organizador)
      values (p_partido, left(v_nombre, 40), v_texto, coalesce(p_dispositivo, ''), true);
    return;
  end if;
  if char_length(coalesce(p_dispositivo, '')) < 8 then raise exception 'No se pudo identificar este celular. Recargá la página.'; end if;
  if v_nombre = '' then raise exception 'Poné tu nombre para comentar'; end if;
  perform exigir_del_grupo(v_nombre);
  v_q := quien_soy(p_dispositivo);
  if v_q is not null and lower(v_q) <> lower(v_nombre) then raise exception 'Este celular es de %. Comentá con tu nombre.', v_q; end if;
  if exists (select 1 from comentarios where dispositivo = p_dispositivo and creado > now() - interval '6 seconds') then
    raise exception 'Esperá unos segundos antes de comentar de nuevo';
  end if;
  if (select count(*) from comentarios where partido_id = p_partido and dispositivo = p_dispositivo) >= 40 then
    raise exception 'Llegaste al máximo de comentarios para este partido';
  end if;
  select id into v_j from jugadores where lower(nombre) = lower(v_nombre) limit 1;
  insert into comentarios (partido_id, jugador_id, nombre, texto, dispositivo)
    values (p_partido, v_j, coalesce((select nombre from jugadores where id = v_j), v_nombre), v_texto, p_dispositivo);
end $$;
revoke execute on function comentar(bigint, text, text, text) from public;
grant execute on function comentar(bigint, text, text, text) to anon, authenticated;

-- Borrar: el propio (desde el mismo celular) o cualquiera si sos el organizador
create or replace function borrar_comentario(p_id bigint, p_dispositivo text) returns void
language plpgsql security definer set search_path = public as $$
declare v_admin boolean := false;
begin
  begin v_admin := es_admin(); exception when others then v_admin := false; end;
  delete from comentarios where id = p_id
     and (v_admin or (char_length(coalesce(p_dispositivo, '')) >= 8 and dispositivo = p_dispositivo));
  if not found then raise exception 'No podés borrar ese comentario'; end if;
end $$;
revoke execute on function borrar_comentario(bigint, text) from public;
grant execute on function borrar_comentario(bigint, text) to anon, authenticated;

create or replace function admin_charla(p_partido bigint, p_cerrada boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  update partidos set charla_cerrada = coalesce(p_cerrada, false) where id = p_partido;
end $$;
revoke execute on function admin_charla(bigint, boolean) from public, anon;
grant execute on function admin_charla(bigint, boolean) to authenticated;

-- ---------- Avisos al celular para los jugadores (charla) ----------
create table if not exists avisos_jugador (
  id          bigint generated always as identity primary key,
  grupo_id    bigint not null references grupos(id) on delete cascade default grupo_actual(),
  dispositivo text not null check (char_length(dispositivo) between 8 and 100),
  endpoint    text not null check (char_length(endpoint) between 10 and 1000 and endpoint like 'https://%'),
  p256dh      text not null check (char_length(p256dh) between 10 and 200),
  auth        text not null check (char_length(auth) between 8 and 100),
  creado      timestamptz not null default now(),
  unique (grupo_id, endpoint)
);
create index if not exists avisos_jugador_grupo on avisos_jugador (grupo_id);
alter table avisos_jugador enable row level security;
revoke all on avisos_jugador from anon, authenticated;
drop policy if exists "app: solo su grupo" on avisos_jugador;
create policy "app: solo su grupo" on avisos_jugador for all to app_owner
  using (grupo_id = (select grupo_actual())) with check (grupo_id = (select grupo_actual()));

create or replace function jugador_avisos(p_dispositivo text, p_endpoint text, p_p256dh text, p_auth text, p_si boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(p_si, false) then
    delete from avisos_jugador where endpoint = p_endpoint;
    return;
  end if;
  if char_length(coalesce(p_dispositivo, '')) < 8 then raise exception 'No se pudo identificar este celular. Recargá la página.'; end if;
  if (select count(*) from avisos_jugador) >= 500 and not exists (select 1 from avisos_jugador where endpoint = p_endpoint) then
    raise exception 'Este grupo llegó al máximo de celulares con avisos';
  end if;
  insert into avisos_jugador (dispositivo, endpoint, p256dh, auth) values (p_dispositivo, p_endpoint, p_p256dh, p_auth)
    on conflict (grupo_id, endpoint) do update set dispositivo = excluded.dispositivo, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
revoke execute on function jugador_avisos(text, text, text, text, boolean) from public;
grant execute on function jugador_avisos(text, text, text, text, boolean) to anon, authenticated;

create or replace function jugador_avisos_estado(p_endpoint text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from avisos_jugador where endpoint = p_endpoint)
$$;
revoke execute on function jugador_avisos_estado(text) from public;
grant execute on function jugador_avisos_estado(text) to anon, authenticated;

-- ---------- Tarjetas del grupo ----------
alter table jugadores add column if not exists foto text not null default '';

create table if not exists tarjetas (
  id         bigint generated always as identity primary key,
  grupo_id   bigint not null references grupos(id) on delete cascade default grupo_actual(),
  jugador_id bigint not null references jugadores(id) on delete cascade,
  hito       int not null check (hito >= 1),
  tipo       text not null check (tipo in ('bronce', 'plata', 'oro', 'fuego', 'noche', 'leyenda')),
  creado     timestamptz not null default now(),
  unique (jugador_id, hito)
);
alter table tarjetas enable row level security;
revoke all on tarjetas from anon, authenticated;
drop policy if exists "app: solo su grupo" on tarjetas;
create policy "app: solo su grupo" on tarjetas for all to app_owner
  using (grupo_id = (select grupo_actual())) with check (grupo_id = (select grupo_actual()));

-- Qué tan rara es cada tarjeta, desde cuántos partidos se puede sacar y su peso en el sorteo
create or replace function tarjeta_tipos() returns table (tipo text, orden int, desde int, peso int)
language sql immutable as $$
  values ('bronce', 1, 0, 33), ('plata', 2, 5, 27), ('oro', 3, 10, 22), ('fuego', 4, 20, 9), ('noche', 5, 30, 6), ('leyenda', 6, 50, 3)
$$;

-- Partidos jugados: anotado en un partido no cancelado que ya terminó o ya tiene el resultado cargado
create or replace function partidos_jugados(p_jugador bigint) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from inscripciones i join partidos p on p.id = i.partido_id
   where i.jugador_id = p_jugador and i.estado = 'anotado' and p.estado <> 'cancelado'
     and (fin_partido(p.fecha, p.hora) <= ahora() or p.resultado is not null)
$$;

-- Los sobres que le tocan a quien tiene tantos partidos: en el 1° y después cada 5 (5, 10, 15…)
create or replace function tarjeta_hitos(p_pj int) returns int[]
language sql immutable as $$
  select case when coalesce(p_pj, 0) < 1 then '{}'::int[]
              else array[1] || coalesce(array(select g * 5 from generate_series(1, p_pj / 5) g), '{}') end
$$;

create or replace function mi_tarjeta(p_dispositivo text) returns json
language plpgsql stable security definer set search_path = public as $$
declare v_nom text; v_j bigint; v_pj int; v_h int[];
begin
  v_nom := quien_soy(p_dispositivo);
  if v_nom is null then return null; end if;
  select id into v_j from jugadores where lower(nombre) = lower(v_nom) limit 1;
  if v_j is null then return null; end if;
  v_pj := partidos_jugados(v_j); v_h := tarjeta_hitos(v_pj);
  return json_build_object(
    'jugador_id', v_j, 'pj', v_pj, 'pos', (select p.pos[1] from posiciones p where p.jugador_id = v_j),
    'pendientes', (select count(*) from unnest(v_h) h where not exists (select 1 from tarjetas t where t.jugador_id = v_j and t.hito = h)),
    'proximo', case when v_pj < 1 then 1 else (v_pj / 5 + 1) * 5 end,
    'tarjetas', coalesce((select json_agg(json_build_object('tipo', t.tipo, 'hito', t.hito, 'creado', t.creado) order by t.hito) from tarjetas t where t.jugador_id = v_j), '[]'));
end $$;
revoke execute on function mi_tarjeta(text) from public;
grant execute on function mi_tarjeta(text) to anon, authenticated;

-- Abrir el próximo sobre: el sorteo se hace acá (no en el celular), así nadie lo puede repetir
create or replace function abrir_sobre(p_dispositivo text) returns json
language plpgsql security definer set search_path = public as $$
declare v_nom text; v_j bigint; v_pj int; v_hito int; v_tipo text; v_tot int; v_x float; v_acc int := 0; r record;
begin
  v_nom := quien_soy(p_dispositivo);
  if v_nom is null then raise exception 'Anotate a un partido desde este celular para recibir tu tarjeta'; end if;
  select id into v_j from jugadores where lower(nombre) = lower(v_nom) limit 1;
  perform pg_advisory_xact_lock(hashtext('sobre'), v_j::int);
  v_pj := partidos_jugados(v_j);
  select h into v_hito from unnest(tarjeta_hitos(v_pj)) h
   where not exists (select 1 from tarjetas t where t.jugador_id = v_j and t.hito = h) order by h limit 1;
  if v_hito is null then raise exception 'Todavía no tenés sobres para abrir. Te llega uno cada 5 partidos.'; end if;
  -- el sorteo es entre las tarjetas desbloqueadas a esa cantidad de partidos
  select sum(peso) into v_tot from tarjeta_tipos() where desde <= v_hito;
  v_x := random() * v_tot;
  for r in select tipo, peso from tarjeta_tipos() where desde <= v_hito order by orden loop
    v_acc := v_acc + r.peso; v_tipo := r.tipo;
    exit when v_x < v_acc;
  end loop;
  insert into tarjetas (jugador_id, hito, tipo) values (v_j, v_hito, v_tipo);
  return json_build_object('tipo', v_tipo, 'hito', v_hito, 'tarjeta', mi_tarjeta(p_dispositivo));
end $$;
revoke execute on function abrir_sobre(text) from public;
grant execute on function abrir_sobre(text) to anon, authenticated;

-- La mejor tarjeta de cada jugador (la más rara; si empatan, la más nueva) y cuántas tiene
create or replace function tarjetas_publicas() returns json
language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(x), '[]') from (
    select distinct on (t.jugador_id) t.jugador_id, t.tipo,
           (select count(*) from tarjetas u where u.jugador_id = t.jugador_id) as cantidad,
           (select p.pos[1] from posiciones p where p.jugador_id = t.jugador_id) as pos
      from tarjetas t join tarjeta_tipos() k on k.tipo = t.tipo
     order by t.jugador_id, k.orden desc, t.hito desc) x
$$;
revoke execute on function tarjetas_publicas() from public;
grant execute on function tarjetas_publicas() to anon, authenticated;

-- Foto de la tarjeta: solo fotos subidas a la carpeta de tarjetas
create or replace function foto_valida(p_url text) returns boolean
language sql immutable as $$
  select coalesce(p_url, '') = '' or (char_length(p_url) <= 500 and p_url ~ '^https://[^/]+/storage/v1/object/public/tarjetas/[A-Za-z0-9_./-]+\.jpg$')
$$;

create or replace function poner_foto(p_dispositivo text, p_url text) returns void
language plpgsql security definer set search_path = public as $$
declare v_nom text;
begin
  v_nom := quien_soy(p_dispositivo);
  if v_nom is null then raise exception 'Anotate a un partido desde este celular para poner tu foto'; end if;
  if not foto_valida(p_url) then raise exception 'Esa foto no se puede usar'; end if;
  update jugadores set foto = coalesce(p_url, '') where lower(nombre) = lower(v_nom);
end $$;
revoke execute on function poner_foto(text, text) from public;
grant execute on function poner_foto(text, text) to anon, authenticated;

create or replace function admin_foto_jugador(p_jugador bigint, p_url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  if not foto_valida(p_url) then raise exception 'Esa foto no se puede usar'; end if;
  update jugadores set foto = coalesce(p_url, '') where id = p_jugador;
  if not found then raise exception 'No se encontró el jugador'; end if;
end $$;
revoke execute on function admin_foto_jugador(bigint, text) from public, anon;
grant execute on function admin_foto_jugador(bigint, text) to authenticated;

-- Carpeta pública para las fotos de las tarjetas: solo JPG chicos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tarjetas', 'tarjetas', true, 400000, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 400000, allowed_mime_types = array['image/jpeg'];
drop policy if exists "suben fotos de tarjeta" on storage.objects;
create policy "suben fotos de tarjeta" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'tarjetas' and name ~ '^[a-z0-9-]{1,40}/[a-z0-9-]{8,60}\.jpg$');

-- ---------- cargar_todo: con la charla y las tarjetas ----------
create or replace function cargar_todo(p_hoy date, p_dispositivo text) returns json
language plpgsql stable set search_path = public as $$
declare
  r json; v_grupo json; v_actual bigint; v_partido partidos; v_pid bigint; v_es_actual boolean := false;
  v_cel json := '[]'; v_ins json := '[]'; v_com json := '[]'; v_reg json := '[]'; v_gas json := '[]';
  v_sug json := '[]'; v_pos json := '[]'; v_per json := '[]'; v_mvp json := '[]'; v_mis json; v_msug json := '[]';
  v_enc json; v_vot json := '[]'; v_ids bigint[]; v_hist json; v_conf json;
  v_charla json := '[]'; v_ccuenta json := '{}'; v_tar json := '[]'; v_mitar json;
begin
  begin v_grupo := mi_grupo(); exception when others then v_grupo := null; end;
  if v_grupo is not null and (v_grupo ->> 'slug') is null then
    return json_build_object('sinGrupo', true, 'grupo', v_grupo);
  end if;

  select to_json(c) into v_conf from config c where c.id = 1 limit 1;
  if v_conf is null then raise exception 'No se encontró la configuración del grupo'; end if;

  v_actual := partido_actual();
  if v_actual is not null then
    select * into v_partido from partidos where id = v_actual;
    v_es_actual := found;
  end if;
  if not v_es_actual then
    select * into v_partido from partidos order by fecha desc, id desc limit 1;
  end if;
  v_pid := v_partido.id;

  select coalesce(json_agg(h order by h.fecha desc, h.id desc), '[]') into v_hist from (
    select id, fecha, hora, estado, equipos, resultado, lugar, maps_url, mvp_hasta, mvp_foto, charla_cerrada from partidos
     where fecha <= p_hoy order by fecha desc, id desc limit 40) h;

  begin select coalesce(json_agg(x), '[]') into v_cel from (select dispositivo, etiqueta, jugador_id from celulares) x;
  exception when others then v_cel := '[]'; end;

  if v_pid is not null then
    select coalesce(json_agg(x order by x.creado, x.jugador_id), '[]') into v_ins from (
      select jugador_id, estado, pago, creado, invitado_por, aviso_pago from inscripciones where partido_id = v_pid) x;
    select coalesce(json_agg(x order by x.creado), '[]') into v_com from (
      select jugador_id, invitado_por, creado from comida where partido_id = v_pid) x;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_reg from (
      select jugador_id, dispositivo, equipo, accion, creado from registros where partido_id = v_pid) x;
    exception when others then v_reg := '[]'; end;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_gas from (
      select id, jugador_id, monto, detalle, creado from gastos where partido_id = v_pid) x;
    exception when others then v_gas := '[]'; end;
    begin v_charla := charla_publica(v_pid, coalesce(p_dispositivo, '')); exception when others then v_charla := '[]'; end;
  end if;
  begin
    select coalesce(json_object_agg(partido_id, n), '{}') into v_ccuenta from (
      select partido_id, count(*) as n from comentarios
       where partido_id in (select (h ->> 'id')::bigint from json_array_elements(v_hist) h) group by partido_id) x;
  exception when others then v_ccuenta := '{}'; end;

  -- Encuestas: las abiertas (10) y el historial de las finalizadas (30)
  select (coalesce((select jsonb_agg(e order by e.creado desc) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where not cerrada order by creado desc limit 10) e), '[]')
        || coalesce((select jsonb_agg(e order by e.cerrada_en desc nulls last) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where cerrada order by cerrada_en desc nulls last limit 30) e), '[]'))::json
    into v_enc;
  select array_agg((e ->> 'id')::bigint) into v_ids from json_array_elements(v_enc) e;
  if v_ids is not null then
    select coalesce(json_agg(x order by x.creado), '[]') into v_vot from (
      select encuesta_id, jugador_id, opcion, creado from votos where encuesta_id = any (v_ids)) x;
  end if;
  begin v_mis := mis_encuestas(coalesce(p_dispositivo, '')); exception when others then v_mis := null; end;
  begin v_sug := coalesce(sugerencias_admin(), '[]'); exception when others then v_sug := '[]'; end;
  begin v_msug := coalesce(mis_sugerencias(coalesce(p_dispositivo, '')), '[]'); exception when others then v_msug := '[]'; end;

  -- MVP del partido y del historial
  begin
    v_mvp := mvp_publico(array_append(array(select (h ->> 'id')::bigint from json_array_elements(v_hist) h), v_pid), coalesce(p_dispositivo, ''));
  exception when others then v_mvp := '[]'; end;
  begin select coalesce(json_agg(x), '[]') into v_pos from (select jugador_id, pos from posiciones) x;
  exception when others then v_pos := '[]'; end;
  begin v_per := perfiles_publicos(coalesce(p_dispositivo, ''));
  exception when others then v_per := '[]'; end;
  begin v_tar := tarjetas_publicas(); exception when others then v_tar := '[]'; end;
  begin v_mitar := mi_tarjeta(coalesce(p_dispositivo, '')); exception when others then v_mitar := null; end;

  return json_build_object(
    'version', version_grupo(),
    'grupo', v_grupo,
    'config', v_conf,
    'esActual', v_es_actual,
    'partido', case when v_pid is null then null else to_json(v_partido) end,
    'jugadores', coalesce((select json_agg(x) from (select id, nombre, archivado, foto from jugadores) x), '[]'),
    'stats', coalesce((select json_agg(s) from estadisticas s), '[]'),
    'pasados', coalesce((select json_agg(x) from (select id, fecha, hora from partidos where estado <> 'cancelado' and fecha <= p_hoy) x), '[]'),
    'historial', v_hist,
    'celulares', v_cel, 'inscripciones', v_ins, 'comida', v_com, 'registros', v_reg, 'gastos', v_gas,
    'encuestas', v_enc, 'votos', v_vot, 'mis', coalesce(v_mis, json_build_object('votos', '{}'::json, 'creadas', '[]'::json)),
    'sugerencias', v_sug, 'misSugerencias', v_msug, 'mvp', v_mvp, 'posiciones', v_pos, 'perfiles', v_per,
    'charla', v_charla, 'charlaCuenta', v_ccuenta, 'tarjetas', v_tar, 'miTarjeta', v_mitar);
end $$;
revoke execute on function cargar_todo(date, text) from public;
grant execute on function cargar_todo(date, text) to anon, authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 40: convocatoria de equipo
-- - El equipo tiene nombre y escudo propios (solo en el modo Convocatoria).
-- - Cada partido dice qué tipo es: amistoso o de torneo (con el nombre del torneo
--   y la instancia: fecha 3, octavos, cuartos, semifinal, final…).
-- - El organizador elige si los jugadores se pueden anotar solos a la convocatoria
--   o si solo convoca él.
-- Requiere la actualización 39. Se puede correr más de una vez.
-- ============================================================

alter table config add column if not exists equipo text not null default '';
alter table config add column if not exists escudo text not null default '';
alter table config add column if not exists conv_abierta boolean not null default true;
alter table config drop constraint if exists config_equipo_chk;
alter table config add constraint config_equipo_chk check (char_length(equipo) <= 40);
alter table config drop constraint if exists config_escudo_chk;
alter table config add constraint config_escudo_chk check (escudo = '' or (char_length(escudo) <= 500 and escudo like 'https://%'));

alter table partidos add column if not exists tipo text not null default '';
alter table partidos add column if not exists torneo text not null default '';
alter table partidos add column if not exists instancia text not null default '';
alter table partidos drop constraint if exists partidos_tipo_chk;
alter table partidos add constraint partidos_tipo_chk check (tipo in ('', 'amistoso', 'torneo') and char_length(torneo) <= 40 and char_length(instancia) <= 40);

-- Editar partido: ahora también el tipo, el torneo y la instancia
create or replace function editar_partido(p_partido bigint, p_datos jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  update partidos set
    fecha       = coalesce((p_datos->>'fecha')::date, fecha),
    hora        = coalesce(p_datos->>'hora', hora),
    lugar       = coalesce(p_datos->>'lugar', lugar),
    direccion   = coalesce(p_datos->>'direccion', direccion),
    maps_url    = coalesce(p_datos->>'maps_url', maps_url),
    foto_url    = coalesce(p_datos->>'foto_url', foto_url),
    comida_nota = coalesce(p_datos->>'comida_nota', comida_nota),
    cupo        = coalesce((p_datos->>'cupo')::int, cupo),
    precio      = coalesce((p_datos->>'precio')::int, precio),
    rival       = coalesce(left(trim(p_datos->>'rival'), 40), rival),
    condicion   = case when p_datos ? 'condicion' and p_datos->>'condicion' in ('', 'local', 'visitante') then p_datos->>'condicion' else condicion end,
    tipo        = case when p_datos ? 'tipo' and p_datos->>'tipo' in ('', 'amistoso', 'torneo') then p_datos->>'tipo' else tipo end,
    torneo      = coalesce(left(trim(p_datos->>'torneo'), 40), torneo),
    instancia   = coalesce(left(trim(p_datos->>'instancia'), 40), instancia)
  where id = p_partido;
  perform reacomodar(p_partido);
end $$;
revoke execute on function editar_partido(bigint, jsonb) from public, anon;
grant execute on function editar_partido(bigint, jsonb) to authenticated;

-- Convocatoria cerrada: solo el organizador pone titulares y suplentes
create or replace function conv_inscripcion_chk() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_admin boolean := false; v_abierta boolean;
begin
  if new.estado not in ('anotado', 'suplente') then return new; end if;
  if tg_op = 'UPDATE' and old.estado in ('anotado', 'suplente') then return new; end if;
  if not es_convocatoria(new.partido_id) then return new; end if;
  select c.conv_abierta into v_abierta from partidos p join config c on c.grupo_id = p.grupo_id where p.id = new.partido_id;
  begin v_admin := es_admin(); exception when others then v_admin := false; end;
  if v_admin then return new; end if;
  if coalesce(v_abierta, true) then
    -- Se anotó solo: entra de titular si queda lugar; si no, de suplente (el organizador después acomoda)
    if tg_op = 'INSERT' and new.estado = 'suplente' and
       (select count(*) from inscripciones where partido_id = new.partido_id and estado = 'anotado') < (select cupo from partidos where id = new.partido_id) then
      new.estado := 'anotado';
    end if;
    return new;
  end if;
  raise exception 'En este equipo convoca el organizador. Pedile que te sume a la convocatoria.';
end $$;
drop trigger if exists conv_inscripcion on inscripciones;
create trigger conv_inscripcion before insert or update of estado on inscripciones
  for each row execute function conv_inscripcion_chk();

select arreglar_duenos();

-- Dueño de la app: un grupo "dado de baja" lo ve así (y no le aparece para pagar)
create or replace function mi_grupo() returns json
language plpgsql stable security definer set search_path = public as $$
declare g grupos; h json; s text; mio text; prueba boolean;
begin
  mio := (select slug from grupos where public.yo() is not null and owner = public.yo());
  select * into g from grupos where id = grupo_actual();
  if found then
    prueba := not g.activo and g.prueba_hasta is not null and g.prueba_hasta > now();
    return json_build_object('slug', g.slug, 'nombre', g.nombre, 'activo', g.activo, 'pagado', g.pagado_en is not null,
                             'admin', public.yo() is not null and g.owner = public.yo(), 'mio', mio,
                             'en_prueba', prueba and coalesce(g.nota, '') <> 'baja', 'prueba_hasta', g.prueba_hasta,
                             'baja', not g.activo and coalesce(g.nota, '') = 'baja',
                             'prueba_vencida', not g.activo and g.pagado_en is null and g.prueba_hasta is not null and g.prueba_hasta <= now());
  end if;
  begin h := nullif(current_setting('request.headers', true), '')::json; exception when others then h := null; end;
  s := lower(nullif(trim(h ->> 'x-grupo'), ''));
  if s is not null and exists (select 1 from grupos where slug = s) then
    return json_build_object('slug', null, 'pendiente', true, 'nombre', (select nombre from grupos where slug = s),
                             'prueba_vencida', (select prueba_hasta is not null and prueba_hasta <= now() and pagado_en is null from grupos where slug = s),
                             'baja', (select not activo and coalesce(nota, '') = 'baja' from grupos where slug = s),
                             'activo', false, 'admin', false, 'mio', mio);
  end if;
  return json_build_object('slug', null, 'nombre', null, 'activo', false, 'admin', false, 'mio', mio);
end $$;
revoke execute on function mi_grupo() from public;
grant execute on function mi_grupo() to anon, authenticated;
select arreglar_duenos();

-- Actualización 41: MVP del partido anterior abierto
create or replace function mvp_previo(p_excluir bigint) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('id', p.id, 'jugaron', coalesce((
           select json_agg(i.jugador_id order by i.jugador_id) from inscripciones i
            where i.partido_id = p.id and (i.estado = 'anotado' or (i.estado = 'suplente' and es_convocatoria(p.id)))), '[]'::json))
    from partidos p
   where p.id is distinct from p_excluir and p.estado <> 'cancelado'
     and p.fecha between (ahora())::date - 3 and (ahora())::date
     and mvp_abierto(p.id)
   order by p.fecha desc, p.id desc limit 1
$$;
revoke execute on function mvp_previo(bigint) from public;
grant execute on function mvp_previo(bigint) to anon, authenticated;

create or replace function cargar_todo(p_hoy date, p_dispositivo text) returns json
language plpgsql stable set search_path = public as $$
declare
  r json; v_grupo json; v_actual bigint; v_partido partidos; v_pid bigint; v_es_actual boolean := false;
  v_cel json := '[]'; v_ins json := '[]'; v_com json := '[]'; v_reg json := '[]'; v_gas json := '[]';
  v_sug json := '[]'; v_pos json := '[]'; v_per json := '[]'; v_mvp json := '[]'; v_mis json; v_msug json := '[]';
  v_enc json; v_vot json := '[]'; v_ids bigint[]; v_hist json; v_conf json;
  v_charla json := '[]'; v_ccuenta json := '{}'; v_tar json := '[]'; v_mitar json; v_mvpprev json;
begin
  begin v_grupo := mi_grupo(); exception when others then v_grupo := null; end;
  if v_grupo is not null and (v_grupo ->> 'slug') is null then
    return json_build_object('sinGrupo', true, 'grupo', v_grupo);
  end if;

  select to_json(c) into v_conf from config c where c.id = 1 limit 1;
  if v_conf is null then raise exception 'No se encontró la configuración del grupo'; end if;

  v_actual := partido_actual();
  if v_actual is not null then
    select * into v_partido from partidos where id = v_actual;
    v_es_actual := found;
  end if;
  if not v_es_actual then
    select * into v_partido from partidos order by fecha desc, id desc limit 1;
  end if;
  v_pid := v_partido.id;

  select coalesce(json_agg(h order by h.fecha desc, h.id desc), '[]') into v_hist from (
    select id, fecha, hora, estado, equipos, resultado, lugar, maps_url, mvp_hasta, mvp_foto, charla_cerrada from partidos
     where fecha <= p_hoy order by fecha desc, id desc limit 40) h;

  begin select coalesce(json_agg(x), '[]') into v_cel from (select dispositivo, etiqueta, jugador_id from celulares) x;
  exception when others then v_cel := '[]'; end;

  if v_pid is not null then
    select coalesce(json_agg(x order by x.creado, x.jugador_id), '[]') into v_ins from (
      select jugador_id, estado, pago, creado, invitado_por, aviso_pago from inscripciones where partido_id = v_pid) x;
    select coalesce(json_agg(x order by x.creado), '[]') into v_com from (
      select jugador_id, invitado_por, creado from comida where partido_id = v_pid) x;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_reg from (
      select jugador_id, dispositivo, equipo, accion, creado from registros where partido_id = v_pid) x;
    exception when others then v_reg := '[]'; end;
    begin select coalesce(json_agg(x order by x.creado), '[]') into v_gas from (
      select id, jugador_id, monto, detalle, creado from gastos where partido_id = v_pid) x;
    exception when others then v_gas := '[]'; end;
    begin v_charla := charla_publica(v_pid, coalesce(p_dispositivo, '')); exception when others then v_charla := '[]'; end;
  end if;
  begin
    select coalesce(json_object_agg(partido_id, n), '{}') into v_ccuenta from (
      select partido_id, count(*) as n from comentarios
       where partido_id in (select (h ->> 'id')::bigint from json_array_elements(v_hist) h) group by partido_id) x;
  exception when others then v_ccuenta := '{}'; end;

  -- Encuestas: las abiertas (10) y el historial de las finalizadas (30)
  select (coalesce((select jsonb_agg(e order by e.creado desc) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where not cerrada order by creado desc limit 10) e), '[]')
        || coalesce((select jsonb_agg(e order by e.cerrada_en desc nulls last) from (
            select id, pregunta, opciones, creado_por, cerrada, cerrada_en, creado from encuestas where cerrada order by cerrada_en desc nulls last limit 30) e), '[]'))::json
    into v_enc;
  select array_agg((e ->> 'id')::bigint) into v_ids from json_array_elements(v_enc) e;
  if v_ids is not null then
    select coalesce(json_agg(x order by x.creado), '[]') into v_vot from (
      select encuesta_id, jugador_id, opcion, creado from votos where encuesta_id = any (v_ids)) x;
  end if;
  begin v_mis := mis_encuestas(coalesce(p_dispositivo, '')); exception when others then v_mis := null; end;
  begin v_sug := coalesce(sugerencias_admin(), '[]'); exception when others then v_sug := '[]'; end;
  begin v_msug := coalesce(mis_sugerencias(coalesce(p_dispositivo, '')), '[]'); exception when others then v_msug := '[]'; end;

  -- MVP del partido y del historial
  begin
    v_mvp := mvp_publico(array_append(array(select (h ->> 'id')::bigint from json_array_elements(v_hist) h), v_pid), coalesce(p_dispositivo, ''));
  exception when others then v_mvp := '[]'; end;
  begin select coalesce(json_agg(x), '[]') into v_pos from (select jugador_id, pos from posiciones) x;
  exception when others then v_pos := '[]'; end;
  begin v_per := perfiles_publicos(coalesce(p_dispositivo, ''));
  exception when others then v_per := '[]'; end;
  begin v_tar := tarjetas_publicas(); exception when others then v_tar := '[]'; end;
  begin v_mitar := mi_tarjeta(coalesce(p_dispositivo, '')); exception when others then v_mitar := null; end;
  -- Partido anterior con la votación del MVP todavía abierta (aunque ya haya otro partido abierto)
  begin v_mvpprev := mvp_previo(case when v_es_actual or v_pid is not null then v_pid end); exception when others then v_mvpprev := null; end;

  return json_build_object(
    'version', version_grupo(),
    'grupo', v_grupo,
    'config', v_conf,
    'esActual', v_es_actual,
    'partido', case when v_pid is null then null else to_json(v_partido) end,
    'jugadores', coalesce((select json_agg(x) from (select id, nombre, archivado, foto from jugadores) x), '[]'),
    'stats', coalesce((select json_agg(s) from estadisticas s), '[]'),
    'pasados', coalesce((select json_agg(x) from (select id, fecha, hora from partidos where estado <> 'cancelado' and fecha <= p_hoy) x), '[]'),
    'historial', v_hist,
    'celulares', v_cel, 'inscripciones', v_ins, 'comida', v_com, 'registros', v_reg, 'gastos', v_gas,
    'encuestas', v_enc, 'votos', v_vot, 'mis', coalesce(v_mis, json_build_object('votos', '{}'::json, 'creadas', '[]'::json)),
    'sugerencias', v_sug, 'misSugerencias', v_msug, 'mvp', v_mvp, 'posiciones', v_pos, 'perfiles', v_per,
    'charla', v_charla, 'charlaCuenta', v_ccuenta, 'tarjetas', v_tar, 'miTarjeta', v_mitar,
    'mvpPrevio', v_mvpprev);
end $$;
revoke execute on function cargar_todo(date, text) from public;
grant execute on function cargar_todo(date, text) to anon, authenticated;

select arreglar_duenos();


-- ============================================================
-- Actualización 42: regalo para el grupo (por ejemplo, de Navidad)
-- - El organizador sube varias imágenes y entrega el regalo.
-- - A cada jugador le toca UNA imagen y UN mensaje al azar, una sola vez (el sorteo se hace
--   acá, no en el celular). Se reparten parejo: primero salen los que menos tocaron.
-- - Después de abrirlo, cada uno la puede ver 4 días. Pasados los 4 días deja de verse,
--   y cuando termina el regalo y nadie la está viendo, la imagen se borra sola.
-- Requiere la actualización 41. Se puede correr más de una vez.
-- ============================================================

alter table config add column if not exists regalo_n int not null default 0;            -- número de regalo (0 = nunca hubo)
alter table config add column if not exists regalo_titulo text not null default 'Regalo de Navidad';
alter table config add column if not exists regalo_hasta timestamp;                       -- hasta cuándo se puede abrir (hora de Córdoba)
alter table config add column if not exists regalo_listo boolean not null default false;  -- ya lo entregó (se ve en la página)
alter table config add column if not exists regalo_mensajes text[] not null default array[
  '¡Corré más, burro!', '¡Hacé más goles, perro!', '¡Pasala alguna vez, morfón!', '¡Volvé a defender, vago!',
  '¡Dejá de tirarte, que acá no hay VAR!', '¡Pateá al arco, que no muerde!', '¡Menos lujos y más pases, Messi de Temu!',
  '¡Bajá la panza para el año que viene, crack!']::text[];
alter table config alter column regalo_mensajes set default array[
  '¡Corré más, burro!', '¡Hacé más goles, perro!', '¡Pasala alguna vez, morfón!', '¡Volvé a defender, vago!',
  '¡Dejá de tirarte, que acá no hay VAR!', '¡Pateá al arco, que no muerde!', '¡Menos lujos y más pases, Messi de Temu!',
  '¡Bajá la panza para el año que viene, crack!']::text[];
update config set regalo_mensajes = array_replace(regalo_mensajes, '¡Atajá algo, manos de manteca!', '¡Pateá al arco, que no muerde!');

create table if not exists regalos (
  id       bigint generated always as identity primary key,
  grupo_id bigint not null references grupos(id) on delete cascade default grupo_actual(),
  campana  int not null,
  imagen   text not null check (char_length(imagen) <= 1200000 and imagen ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$'),
  creado   timestamp not null default ahora()
);
create index if not exists regalos_campana on regalos (grupo_id, campana);
alter table regalos enable row level security;
revoke all on regalos from anon, authenticated;
drop policy if exists "app: solo su grupo" on regalos;
create policy "app: solo su grupo" on regalos for all to app_owner
  using (grupo_id = (select grupo_actual())) with check (grupo_id = (select grupo_actual()));

create table if not exists regalos_abiertos (
  id         bigint generated always as identity primary key,
  grupo_id   bigint not null references grupos(id) on delete cascade default grupo_actual(),
  campana    int not null,
  jugador_id bigint not null references jugadores(id) on delete cascade,
  regalo_id  bigint references regalos(id) on delete set null,
  abierto    timestamp not null default ahora(),
  unique (grupo_id, campana, jugador_id)
);
alter table regalos_abiertos add column if not exists mensaje text not null default '';
create index if not exists regalos_abiertos_regalo on regalos_abiertos (regalo_id);
alter table regalos_abiertos enable row level security;
revoke all on regalos_abiertos from anon, authenticated;
drop policy if exists "app: solo su grupo" on regalos_abiertos;
create policy "app: solo su grupo" on regalos_abiertos for all to app_owner
  using (grupo_id = (select grupo_actual())) with check (grupo_id = (select grupo_actual()));

-- Limpieza: a los 4 días de abierto ya no se ve; las imágenes que nadie está viendo
-- se borran cuando el regalo terminó (o cuando empezó otro)
create or replace function regalos_limpiar() returns void
language plpgsql security definer set search_path = public as $$
declare c config;
begin
  select * into c from config where id = 1;
  update regalos_abiertos set regalo_id = null where regalo_id is not null and abierto < ahora() - interval '4 days';
  delete from regalos r
   where not exists (select 1 from regalos_abiertos a where a.regalo_id = r.id)
     and (r.campana <> c.regalo_n or (c.regalo_listo and c.regalo_hasta is not null and c.regalo_hasta < ahora()));
end $$;
revoke execute on function regalos_limpiar() from public, anon, authenticated;

create or replace function regalo_activo() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select c.regalo_n > 0 and c.regalo_listo and c.regalo_hasta > ahora()
                          and exists (select 1 from regalos r where r.campana = c.regalo_n)
                     from config c where c.id = 1), false)
$$;
revoke execute on function regalo_activo() from public, anon, authenticated;

-- Mi regalo: si hay uno para abrir, si ya lo abrí, y la imagen (solo la mía, por 4 días)
create or replace function mi_regalo(p_dispositivo text) returns json
language plpgsql security definer set search_path = public as $$
declare c config; v_nom text; v_j bigint; a regalos_abiertos; v_img text;
begin
  perform regalos_limpiar();
  select * into c from config where id = 1;
  if c.regalo_n = 0 then return json_build_object('activo', false); end if;
  v_nom := quien_soy(p_dispositivo);
  if v_nom is not null then select id into v_j from jugadores where lower(nombre) = lower(v_nom) limit 1; end if;
  if v_j is not null then select * into a from regalos_abiertos where campana = c.regalo_n and jugador_id = v_j; end if;
  if a.id is not null and a.abierto >= ahora() - interval '4 days' then
    select imagen into v_img from regalos where id = a.regalo_id;
  end if;
  return json_build_object('activo', regalo_activo(), 'titulo', c.regalo_titulo, 'hasta', c.regalo_hasta,
    'identificado', v_j is not null, 'abierto', a.abierto, 'mensaje', case when a.abierto >= ahora() - interval '4 days' then a.mensaje end,
    'vence', case when a.abierto is not null then a.abierto + interval '4 days' end,
    'imagen', v_img);
end $$;
revoke execute on function mi_regalo(text) from public;
grant execute on function mi_regalo(text) to anon, authenticated;

-- Abrir el regalo: una sola vez por jugador; toca al azar entre las que menos salieron
create or replace function abrir_regalo(p_dispositivo text) returns json
language plpgsql security definer set search_path = public as $$
declare c config; v_nom text; v_j bigint; v_r bigint; v_m text;
begin
  select * into c from config where id = 1;
  if not regalo_activo() then raise exception 'Este regalo ya no está disponible'; end if;
  v_nom := quien_soy(p_dispositivo);
  if v_nom is null then raise exception 'Anotate a un partido desde este celular para abrir tu regalo'; end if;
  select id into v_j from jugadores where lower(nombre) = lower(v_nom) limit 1;
  if v_j is null then raise exception 'Anotate a un partido desde este celular para abrir tu regalo'; end if;
  perform pg_advisory_xact_lock(hashtext('regalo'), v_j::int);
  if exists (select 1 from regalos_abiertos where campana = c.regalo_n and jugador_id = v_j) then
    raise exception 'Ya abriste tu regalo';
  end if;
  select r.id into v_r from regalos r
   where r.campana = c.regalo_n
   order by (select count(*) from regalos_abiertos a where a.regalo_id = r.id), random() limit 1;
  select m into v_m from unnest(c.regalo_mensajes) m where char_length(trim(m)) > 0
   order by (select count(*) from regalos_abiertos a where a.campana = c.regalo_n and a.mensaje = m), random() limit 1;
  insert into regalos_abiertos (campana, jugador_id, regalo_id, mensaje) values (c.regalo_n, v_j, v_r, coalesce(v_m, ''));
  return mi_regalo(p_dispositivo);
end $$;
revoke execute on function abrir_regalo(text) from public;
grant execute on function abrir_regalo(text) to anon, authenticated;

-- ---------- Organizador ----------
-- Todo el regalo: estado, imágenes y quién lo abrió
create or replace function admin_regalo() returns json
language plpgsql security definer set search_path = public as $$
declare c config;
begin
  perform exigir_admin();
  perform regalos_limpiar();
  select * into c from config where id = 1;
  return json_build_object('n', c.regalo_n, 'titulo', c.regalo_titulo, 'hasta', c.regalo_hasta, 'listo', c.regalo_listo, 'mensajes', c.regalo_mensajes,
    'activo', regalo_activo(), 'terminado', c.regalo_listo and c.regalo_hasta is not null and c.regalo_hasta <= ahora(),
    'imagenes', coalesce((select json_agg(json_build_object('id', r.id, 'imagen', r.imagen,
        'veces', (select count(*) from regalos_abiertos a where a.regalo_id = r.id)) order by r.id)
      from regalos r where r.campana = c.regalo_n), '[]'),
    'abrieron', coalesce((select json_agg(json_build_object('jugador_id', a.jugador_id, 'abierto', a.abierto, 'mensaje', a.mensaje, 'regalo_id', a.regalo_id) order by a.abierto)
      from regalos_abiertos a where a.campana = c.regalo_n), '[]'));
end $$;
revoke execute on function admin_regalo() from public, anon;
grant execute on function admin_regalo() to authenticated;

-- Preparar un regalo nuevo (el anterior, si había, se termina y sus imágenes se borran)
create or replace function admin_regalo_nuevo(p_titulo text, p_hasta timestamp) returns json
language plpgsql security definer set search_path = public as $$
declare v_t text := left(regexp_replace(trim(coalesce(p_titulo, '')), '\s+', ' ', 'g'), 40);
begin
  perform exigir_admin();
  if p_hasta is null or p_hasta <= ahora() then raise exception 'Elegí hasta qué día se puede abrir'; end if;
  update config set regalo_n = regalo_n + 1, regalo_titulo = coalesce(nullif(v_t, ''), 'Regalo de Navidad'),
                    regalo_hasta = p_hasta, regalo_listo = false where id = 1;
  return admin_regalo();
end $$;
revoke execute on function admin_regalo_nuevo(text, timestamp) from public, anon;
grant execute on function admin_regalo_nuevo(text, timestamp) to authenticated;

-- Cambiar el nombre, hasta cuándo, entregarlo (listo) o terminarlo
drop function if exists admin_regalo_guardar(text, timestamp, boolean);
create or replace function admin_regalo_guardar(p_titulo text, p_hasta timestamp, p_listo boolean, p_mensajes text[]) returns json
language plpgsql security definer set search_path = public as $$
declare c config; v_t text := left(regexp_replace(trim(coalesce(p_titulo, '')), '\s+', ' ', 'g'), 40); v_m text[];
begin
  perform exigir_admin();
  select * into c from config where id = 1;
  if p_mensajes is not null then
    select coalesce(array_agg(left(trim(m), 120)), '{}') into v_m from unnest(p_mensajes) m where char_length(trim(m)) > 0;
    if array_length(v_m, 1) > 40 then raise exception 'Podés poner hasta 40 mensajes'; end if;
  end if;
  if c.regalo_n = 0 then raise exception 'Primero prepará un regalo'; end if;
  if p_listo and not exists (select 1 from regalos where campana = c.regalo_n) then raise exception 'Subí al menos una imagen antes de entregarlo'; end if;
  update config set regalo_titulo = coalesce(nullif(v_t, ''), regalo_titulo), regalo_hasta = coalesce(p_hasta, regalo_hasta),
                    regalo_listo = coalesce(p_listo, regalo_listo), regalo_mensajes = coalesce(v_m, regalo_mensajes) where id = 1;
  return admin_regalo();
end $$;
revoke execute on function admin_regalo_guardar(text, timestamp, boolean, text[]) from public, anon;
grant execute on function admin_regalo_guardar(text, timestamp, boolean, text[]) to authenticated;

create or replace function admin_regalo_subir(p_imagen text) returns bigint
language plpgsql security definer set search_path = public as $$
declare c config; v bigint;
begin
  perform exigir_admin();
  select * into c from config where id = 1;
  if c.regalo_n = 0 then raise exception 'Primero prepará un regalo'; end if;
  if (select count(*) from regalos where campana = c.regalo_n) >= 30 then raise exception 'Podés subir hasta 30 imágenes'; end if;
  insert into regalos (campana, imagen) values (c.regalo_n, p_imagen) returning id into v;
  return v;
end $$;
revoke execute on function admin_regalo_subir(text) from public, anon;
grant execute on function admin_regalo_subir(text) to authenticated;

create or replace function admin_regalo_borrar(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  delete from regalos where id = p_id;
end $$;
revoke execute on function admin_regalo_borrar(bigint) from public, anon;
grant execute on function admin_regalo_borrar(bigint) to authenticated;

select arreglar_duenos();

-- ============================================================
-- Actualización 43: estadísticas separadas para partidos con amigos y convocatorias
-- - Cada partido guarda si fue entre amigos o de convocatoria (columna "modo").
--   Los nuevos toman el modo del grupo; los viejos se ordenan solos: los que tienen
--   rival, torneo o tipo cargado, o no tienen equipos armados en un grupo de convocatoria,
--   cuentan como convocatoria; el resto, como amigos.
-- - En las convocatorias se carga el resultado del equipo: ganamos, empate o perdimos,
--   y si querés los goles.
-- - stats_modos(): las estadísticas de cada modo por separado (para la pestaña Estadísticas).
-- Requiere la actualización 42. Se puede correr más de una vez.
-- ============================================================

alter table partidos add column if not exists modo text not null default '';
alter table partidos add column if not exists goles_favor smallint;
alter table partidos add column if not exists goles_contra smallint;
alter table partidos drop constraint if exists partidos_goles_chk;
alter table partidos add constraint partidos_goles_chk check ((goles_favor is null or goles_favor between 0 and 99) and (goles_contra is null or goles_contra between 0 and 99));
alter table partidos drop constraint if exists partidos_resultado_check;
alter table partidos add constraint partidos_resultado_check check (resultado in ('a', 'b', 'empate', 'ganamos', 'perdimos'));

-- Los partidos que ya estaban
update partidos p set modo = case
    when p.rival <> '' or p.tipo <> '' or p.torneo <> '' then 'convocatoria'
    when coalesce((select c.modo from config c where c.grupo_id = p.grupo_id limit 1), 'amigos') = 'convocatoria'
         and coalesce(jsonb_array_length(p.equipos -> 'a'), 0) = 0 then 'convocatoria'
    else 'amigos' end
 where p.modo = '';
alter table partidos drop constraint if exists partidos_modo_chk;
alter table partidos add constraint partidos_modo_chk check (modo in ('', 'amigos', 'convocatoria'));

-- Un partido nuevo toma el modo del grupo
create or replace function partidos_modo() returns trigger
language plpgsql set search_path = public as $$
begin
  if coalesce(new.modo, '') = '' then
    new.modo := coalesce((select case when c.modo = 'convocatoria' then 'convocatoria' else 'amigos' end
                            from config c where c.grupo_id = new.grupo_id limit 1), 'amigos');
  end if;
  return new;
end $$;
drop trigger if exists partidos_modo on partidos;
create trigger partidos_modo before insert on partidos for each row execute function partidos_modo();

-- Si el organizador cambia el modo del grupo, el partido que todavía no se jugó cambia con él
create or replace function config_modo_partidos() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.modo is distinct from old.modo then
    update partidos set modo = case when new.modo = 'convocatoria' then 'convocatoria' else 'amigos' end
     where grupo_id = new.grupo_id and fin_partido(fecha, hora) > ahora();
  end if;
  return new;
end $$;
drop trigger if exists config_modo_partidos on config;
create trigger config_modo_partidos after update of modo on config for each row execute function config_modo_partidos();

-- Resultado de una convocatoria (el organizador)
create or replace function cargar_resultado_conv(p_partido bigint, p_resultado text, p_gf int, p_gc int) returns void
language plpgsql security definer set search_path = public as $$
declare v_r text := nullif(p_resultado, ''); v_g text;
begin
  perform exigir_admin();
  if p_gf is not null and p_gc is not null then
    v_g := (select case when p_gf > p_gc then 'ganamos' when p_gf < p_gc then 'perdimos' else 'empate' end);
  end if;
  v_r := coalesce(v_r, v_g);
  if v_r is not null and v_r not in ('ganamos', 'empate', 'perdimos') then raise exception 'Resultado inválido'; end if;
  if (p_gf is not null and (p_gf < 0 or p_gf > 99)) or (p_gc is not null and (p_gc < 0 or p_gc > 99)) then raise exception 'Goles inválidos'; end if;
  if v_g is not null and v_r <> v_g then
    raise exception 'Los goles no coinciden con el resultado';
  end if;
  update partidos set resultado = v_r, goles_favor = case when v_r is null then null else p_gf end,
                      goles_contra = case when v_r is null then null else p_gc end
   where id = p_partido;
end $$;
revoke execute on function cargar_resultado_conv(bigint, text, int, int) from public, anon;
grant execute on function cargar_resultado_conv(bigint, text, int, int) to authenticated;

-- Las estadísticas de cada modo por separado (solo cuentas; nunca quién votó a quién)
create or replace function stats_modos() returns json
language plpgsql stable security definer set search_path = public as $$
declare v_desde date; v_modo text; r json;
begin
  select coalesce(stats_desde, '-infinity'::date), case when modo = 'convocatoria' then 'convocatoria' else 'amigos' end
    into v_desde, v_modo from config where id = 1;
  with jug as (
    select p.* from partidos p
     where p.estado <> 'cancelado' and fin_partido(p.fecha, p.hora) <= ahora() and p.fecha >= v_desde
  ), mv as (
    select v.partido_id, v.elegido, count(*) n from mvp_votos v join jug q on q.id = v.partido_id
     where not mvp_abierto(v.partido_id) group by v.partido_id, v.elegido
  ), mvg as (
    select m.partido_id, m.elegido, q.modo from mv m join jug q on q.id = m.partido_id
     where m.n = (select max(n) from mv m2 where m2.partido_id = m.partido_id)
  ), am as (
    select j.id, j.nombre,
           (select count(*) from inscripciones i join jug q on q.id = i.partido_id
             where i.jugador_id = j.id and i.estado = 'anotado' and q.modo = 'amigos')
             + case when v_modo = 'amigos' then coalesce(a.jugados, 0) else 0 end as jugados,
           (select count(*) from jug q where q.modo = 'amigos' and q.resultado in ('a', 'b')
             and coalesce(q.equipos -> q.resultado, '[]') @> jsonb_build_array(j.id))
             + case when v_modo = 'amigos' then coalesce(a.ganados, 0) else 0 end as ganados,
           (select count(*) from jug q where q.modo = 'amigos' and q.resultado in ('a', 'b')
             and coalesce(q.equipos -> (case q.resultado when 'a' then 'b' else 'a' end), '[]') @> jsonb_build_array(j.id))
             + case when v_modo = 'amigos' then coalesce(a.perdidos, 0) else 0 end as perdidos,
           (select count(*) from mvg where mvg.elegido = j.id and mvg.modo = 'amigos') as mvp
      from jugadores j left join ajustes_stats a on a.jugador_id = j.id
  ), cv as (
    select j.id, j.nombre,
           count(*) filter (where i.estado in ('anotado', 'suplente', 'no_va')) as convocado,
           count(*) filter (where i.estado = 'anotado')  as titular,
           count(*) filter (where i.estado = 'suplente') as suplente,
           count(*) filter (where i.estado = 'no_va')    as no_pudo,
           (select count(*) from mvg where mvg.elegido = j.id and mvg.modo = 'convocatoria') as mvp
      from jugadores j
      join inscripciones i on i.jugador_id = j.id
      join jug q on q.id = i.partido_id and q.modo = 'convocatoria'
     group by j.id, j.nombre
  )
  select json_build_object(
    'modo', v_modo,
    'amigos', json_build_object(
       'total', (select count(*) from jug where modo = 'amigos'),
       'filas', coalesce((select json_agg(am order by am.jugados desc, am.ganados desc, am.nombre) from am
                           where am.jugados > 0 or am.ganados > 0 or am.perdidos > 0), '[]')),
    'convocatoria', json_build_object(
       'total', (select count(*) from jug where modo = 'convocatoria'),
       'equipo', (select json_build_object('pj', count(*), 'g', count(*) filter (where resultado = 'ganamos'),
                     'e', count(*) filter (where resultado = 'empate'), 'p', count(*) filter (where resultado = 'perdimos'),
                     'sin', count(*) filter (where resultado is null),
                     'gf', coalesce(sum(goles_favor), 0), 'gc', coalesce(sum(goles_contra), 0), 'con_goles', count(goles_favor))
                    from jug where modo = 'convocatoria'),
       'tipos', coalesce((select json_agg(t order by t.pj desc) from (
                   select case when tipo = 'torneo' then coalesce(nullif(torneo, ''), 'Torneo') when tipo = 'amistoso' then 'Amistosos' else 'Otros' end as nombre,
                          count(*) pj, count(*) filter (where resultado = 'ganamos') g,
                          count(*) filter (where resultado = 'empate') e, count(*) filter (where resultado = 'perdimos') p
                     from jug where modo = 'convocatoria'
                    group by 1) t), '[]'),
       'filas', coalesce((select json_agg(cv order by cv.convocado desc, cv.titular desc, cv.nombre) from cv), '[]'))
  ) into r;
  return r;
end $$;
revoke execute on function stats_modos() from public;
grant execute on function stats_modos() to anon, authenticated;

select arreglar_duenos();

-- ÚLTIMO PASO: después de crear tu usuario en Authentication > Users,
-- cambiá el mail y ejecutá esta línea sola para que seas el organizador:
--
--   insert into admins select id from auth.users where email = 'TU_MAIL@gmail.com';
--   update grupos set owner = (select id from auth.users where email = 'TU_MAIL@gmail.com') where id = 1;
-- =====================================================================
