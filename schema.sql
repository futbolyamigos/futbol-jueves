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

-- =====================================================================
-- ÚLTIMO PASO: después de crear tu usuario en Authentication > Users,
-- cambiá el mail y ejecutá esta línea sola para que seas el organizador:
--
--   insert into admins select id from auth.users where email = 'TU_MAIL@gmail.com';
-- =====================================================================
