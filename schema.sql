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

-- ÚLTIMO PASO: después de crear tu usuario en Authentication > Users,
-- cambiá el mail y ejecutá esta línea sola para que seas el organizador:
--
--   insert into admins select id from auth.users where email = 'TU_MAIL@gmail.com';
--   update grupos set owner = (select id from auth.users where email = 'TU_MAIL@gmail.com') where id = 1;
-- =====================================================================
