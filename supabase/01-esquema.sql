-- =====================================================================
--  CALENDARIO DE ADVIENTO · ESQUEMA DE BASE DE DATOS Y SEGURIDAD (RLS)
--  Pégalo entero en Supabase → SQL Editor → "Run".
--  Se puede ejecutar varias veces sin romper nada.
-- =====================================================================
--
--  Idea de seguridad:
--   · El contenido de los regalos vive SOLO aquí (no en el código de la web,
--     que es público en GitHub Pages).
--   · La fecha la decide el SERVIDOR (now() en Europe/Madrid). Cambiar la
--     hora del móvil no sirve de nada.
--   · RLS: un usuario solo ve regalos con día <= día desbloqueado, solo ve y
--     guarda SU progreso, y nadie puede modificar los regalos desde la app.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) AJUSTES (una sola fila). Solo tú los cambias desde el panel.
-- ---------------------------------------------------------------------
create table if not exists public.ajustes (
  id          int primary key default 1 check (id = 1),
  anio        int not null default 2026,       -- ✏️ año del calendario
  dia_prueba  int check (dia_prueba between 0 and 31)  -- ✏️ SOLO PARA PROBAR (ver guía). Déjalo en NULL.
);
insert into public.ajustes (id, anio) values (1, 2026) on conflict (id) do nothing;
alter table public.ajustes enable row level security;
-- Sin políticas: desde la app nadie puede leer ni tocar esta tabla.

-- ---------------------------------------------------------------------
-- 2) FUNCIONES DE FECHA (hora oficial de España, calculada en el servidor)
-- ---------------------------------------------------------------------
-- Día de diciembre desbloqueado para un instante dado (función pura, testeable)
create or replace function public.dia_para_instante(p_instante timestamptz, p_anio int)
returns int language sql immutable set search_path = '' as $$
  select case
    when (p_instante at time zone 'Europe/Madrid')::date < make_date(p_anio, 12, 1)  then 0
    when (p_instante at time zone 'Europe/Madrid')::date > make_date(p_anio, 12, 31) then 31
    else extract(day from (p_instante at time zone 'Europe/Madrid'))::int
  end
$$;

-- Día desbloqueado AHORA (0 = aún no es diciembre, 31 = diciembre terminado:
-- a partir de enero todos los regalos siguen abiertos para siempre).
create or replace function public.dia_desbloqueado()
returns int language plpgsql stable security definer set search_path = '' as $$
declare v_anio int; v_prueba int;
begin
  select anio, dia_prueba into v_anio, v_prueba from public.ajustes where id = 1;
  if v_prueba is not null then return v_prueba; end if;
  return public.dia_para_instante(now(), coalesce(v_anio, 2026));
end $$;

-- Lo que la app necesita saber del servidor: día y hora reales.
create or replace function public.estado_calendario()
returns json language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'dia',   public.dia_desbloqueado(),
    'anio',  (select anio from public.ajustes where id = 1),
    'ahora', now()
  )
$$;

-- ---------------------------------------------------------------------
-- 3) REGALOS (el contenido lo cargas con 02-regalos.sql)
-- ---------------------------------------------------------------------
create table if not exists public.regalos (
  dia       int primary key check (dia between 1 and 31),
  titulo    text not null,
  frase     text,                         -- frase romántica
  fotos     text[] not null default '{}', -- rutas en Storage ("dia-01/foto.jpg") o "img/ejemplos/…"
  carta     text,                         -- carta larga (admite saltos de línea)
  recuerdo  jsonb,                        -- {"titulo","fecha","lugar","texto"}
  vale      jsonb                         -- {"titulo","detalle","condiciones"}
);
alter table public.regalos enable row level security;

drop policy if exists "regalos: ver solo los desbloqueados" on public.regalos;
create policy "regalos: ver solo los desbloqueados" on public.regalos
  for select to authenticated
  using (dia <= public.dia_desbloqueado());
-- Sin políticas de insert/update/delete: desde la app NO se pueden modificar.
revoke insert, update, delete, truncate on public.regalos from anon, authenticated;

-- ---------------------------------------------------------------------
-- 4) PROGRESO (qué regalos ha abierto cada usuario)
-- ---------------------------------------------------------------------
create table if not exists public.progreso (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dia         int  not null check (dia between 1 and 31),
  abierto_en  timestamptz not null default now(),
  primary key (user_id, dia)
);
alter table public.progreso enable row level security;

drop policy if exists "progreso: ver el mío" on public.progreso;
create policy "progreso: ver el mío" on public.progreso
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "progreso: abrir solo días ya desbloqueados" on public.progreso;
create policy "progreso: abrir solo días ya desbloqueados" on public.progreso
  for insert to authenticated
  with check (user_id = (select auth.uid()) and dia <= public.dia_desbloqueado());
-- Sin update/delete: un regalo abierto queda abierto para siempre.
revoke update, delete, truncate on public.progreso from anon, authenticated;
revoke all on public.progreso from anon;

-- La hora de apertura la pone siempre el servidor
create or replace function public.progreso_hora_servidor()
returns trigger language plpgsql set search_path = '' as $$
begin new.abierto_en := now(); return new; end $$;
drop trigger if exists progreso_hora_servidor on public.progreso;
create trigger progreso_hora_servidor before insert on public.progreso
  for each row execute function public.progreso_hora_servidor();

-- Abrir un regalo (security invoker → se aplican las políticas RLS de arriba)
create or replace function public.abrir_regalo(p_dia int)
returns void language sql security invoker set search_path = '' as $$
  insert into public.progreso (user_id, dia) values (auth.uid(), p_dia)
  on conflict (user_id, dia) do nothing
$$;

-- ---------------------------------------------------------------------
-- 5) SUSCRIPCIONES WEB PUSH (un iPhone = una suscripción)
-- ---------------------------------------------------------------------
create table if not exists public.suscripciones_push (
  endpoint        text primary key,
  user_id         uuid not null references auth.users(id) on delete cascade,
  p256dh          text not null,
  auth            text not null,
  user_agent      text,
  actualizada_en  timestamptz not null default now()
);
alter table public.suscripciones_push enable row level security;

drop policy if exists "push: ver las mías" on public.suscripciones_push;
create policy "push: ver las mías" on public.suscripciones_push
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "push: borrar las mías" on public.suscripciones_push;
create policy "push: borrar las mías" on public.suscripciones_push
  for delete to authenticated using (user_id = (select auth.uid()));
revoke insert, update, truncate on public.suscripciones_push from anon, authenticated;
revoke all on public.suscripciones_push from anon;

-- Guardar/actualizar la suscripción del dispositivo actual
create or replace function public.guardar_suscripcion(
  p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if p_endpoint !~ '^https://' then raise exception 'Endpoint no válido'; end if;
  insert into public.suscripciones_push (endpoint, user_id, p256dh, auth, user_agent, actualizada_en)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_user_agent, 300), now())
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, actualizada_en = now();
end $$;

-- ---------------------------------------------------------------------
-- 6) REGISTRO DE NOTIFICACIONES ENVIADAS (evita repeticiones)
-- ---------------------------------------------------------------------
create table if not exists public.notificaciones_enviadas (
  user_id    uuid not null references auth.users(id) on delete cascade,
  anio       int  not null,
  dia        int  not null,
  enviada_en timestamptz not null default now(),
  primary key (user_id, anio, dia)
);
alter table public.notificaciones_enviadas enable row level security;
revoke all on public.notificaciones_enviadas from anon, authenticated;
-- Solo la usa la función del servidor (service_role, que ignora RLS).

-- ---------------------------------------------------------------------
-- 7) PERMISOS DE LAS FUNCIONES
-- ---------------------------------------------------------------------
revoke execute on function public.dia_desbloqueado()                       from public, anon;
revoke execute on function public.estado_calendario()                      from public, anon;
revoke execute on function public.abrir_regalo(int)                        from public, anon;
revoke execute on function public.guardar_suscripcion(text,text,text,text) from public, anon;
grant  execute on function public.dia_desbloqueado()                       to authenticated;
grant  execute on function public.estado_calendario()                      to authenticated;
grant  execute on function public.abrir_regalo(int)                        to authenticated;
grant  execute on function public.guardar_suscripcion(text,text,text,text) to authenticated;
revoke all on public.ajustes from anon, authenticated;

-- ---------------------------------------------------------------------
-- 8) FOTOS PRIVADAS EN STORAGE
--    Bucket privado "fotos". Estructura de carpetas:
--      general/…        → fotos siempre visibles (p. ej. general/inicio.jpg)
--      dia-01/…, dia-02/… → fotos del regalo de ese día (solo visibles cuando
--                           ese día está desbloqueado)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 5242880, array['image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do update set public = false;

drop policy if exists "fotos: ver las desbloqueadas" on storage.objects;
create policy "fotos: ver las desbloqueadas" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'fotos' and (
      (storage.foldername(name))[1] = 'general'
      or case
           when (storage.foldername(name))[1] ~ '^dia-[0-9]{1,2}$'
             then substr((storage.foldername(name))[1], 5)::int <= public.dia_desbloqueado()
           else false
         end
    )
  );
-- Sin políticas de subida/borrado: solo tú subes fotos desde el panel de Supabase.
