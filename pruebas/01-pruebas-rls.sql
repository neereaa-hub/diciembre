-- Pruebas automáticas de fechas y seguridad (RLS). Ejecutar con pruebas/ejecutar.sh
\set ON_ERROR_STOP 1
create temp table resultados (n serial, prueba text, ok boolean);
grant all on resultados to public; grant all on sequence resultados_n_seq to public;

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'novio@ejemplo.com'),
  ('22222222-2222-2222-2222-222222222222', 'otro@ejemplo.com') on conflict do nothing;
insert into storage.objects (bucket_id, name) values
  ('fotos','dia-05/a.jpg'), ('fotos','dia-20/b.jpg'), ('fotos','general/inicio.jpg'), ('fotos','otra/x.jpg');

-- 1) Fechas en hora de España (calculadas en el servidor)
insert into resultados (prueba, ok) values
 ('30-nov 23:59 Madrid → día 0',      public.dia_para_instante('2026-11-30 23:59:59+01', 2026) = 0),
 ('1-dic 00:00 Madrid (23:00 UTC) → 1', public.dia_para_instante('2026-11-30 23:00:00+00', 2026) = 1),
 ('1-dic 00:30 Madrid → día 1',        public.dia_para_instante('2026-12-01 00:30:00+01', 2026) = 1),
 ('12-dic 23:59 Madrid → 12',          public.dia_para_instante('2026-12-12 23:59:00+01', 2026) = 12),
 ('12-dic 23:30 UTC (=13 Madrid) → 13',public.dia_para_instante('2026-12-12 23:30:00+00', 2026) = 13),
 ('31-dic → 31',                       public.dia_para_instante('2026-12-31 12:00:00+01', 2026) = 31),
 ('enero 2027 → todo abierto (31)',    public.dia_para_instante('2027-01-15 12:00:00+01', 2026) = 31),
 ('julio 2026 → 0',                    public.dia_para_instante('2026-07-01 12:00:00+02', 2026) = 0);

-- Simulamos que hoy es 12 de diciembre
update public.ajustes set dia_prueba = 12;

-- 2) Como el novio (usuario autenticado)
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}';

insert into resultados (prueba, ok) select 've exactamente 12 regalos', count(*) = 12 from public.regalos;
insert into resultados (prueba, ok) select 'no ve el regalo del día 13', not exists (select 1 from public.regalos where dia = 13);
insert into resultados (prueba, ok) select 'estado_calendario devuelve día 12', (public.estado_calendario()->>'dia')::int = 12;

select public.abrir_regalo(12);
select public.abrir_regalo(12);  -- repetir no falla
select public.abrir_regalo(3);
insert into resultados (prueba, ok) select 'puede abrir días 3 y 12', count(*) = 2 from public.progreso;

do $$ begin
  perform public.abrir_regalo(13);
  insert into resultados (prueba, ok) values ('NO puede abrir el día 13', false);
exception when others then
  insert into resultados (prueba, ok) values ('NO puede abrir el día 13', true);
end $$;
do $$ begin
  insert into public.progreso (user_id, dia) values ('11111111-1111-1111-1111-111111111111', 25);
  insert into resultados (prueba, ok) values ('NO puede insertar el 25 a mano', false);
exception when others then
  insert into resultados (prueba, ok) values ('NO puede insertar el 25 a mano', true);
end $$;
do $$ begin
  insert into public.progreso (user_id, dia) values ('22222222-2222-2222-2222-222222222222', 1);
  insert into resultados (prueba, ok) values ('NO puede escribir progreso de otro', false);
exception when others then
  insert into resultados (prueba, ok) values ('NO puede escribir progreso de otro', true);
end $$;
do $$ begin
  update public.regalos set frase = 'hackeado' where dia = 1;
  insert into resultados (prueba, ok) values ('NO puede modificar regalos', false);
exception when others then
  insert into resultados (prueba, ok) values ('NO puede modificar regalos', true);
end $$;
do $$ begin
  update public.ajustes set dia_prueba = 31;
  insert into resultados (prueba, ok) values ('NO puede cambiar el día (ajustes)', false);
exception when others then
  insert into resultados (prueba, ok) values ('NO puede cambiar el día (ajustes)', true);
end $$;
do $$ begin
  delete from public.progreso;
  insert into resultados (prueba, ok) values ('NO puede borrar su progreso', false);
exception when others then
  insert into resultados (prueba, ok) values ('NO puede borrar su progreso', true);
end $$;
do $$ begin
  perform 1 from public.notificaciones_enviadas;
  insert into resultados (prueba, ok) values ('NO puede leer el registro de avisos', false);
exception when others then
  insert into resultados (prueba, ok) values ('NO puede leer el registro de avisos', true);
end $$;

insert into public.progreso (user_id, dia, abierto_en)
  values ('11111111-1111-1111-1111-111111111111', 5, '2020-01-01');
insert into resultados (prueba, ok) select 'la hora de apertura la pone el servidor',
  (select abierto_en > '2026-01-01' from public.progreso where dia = 5);

insert into resultados (prueba, ok) select 'fotos: ve dia-05 y general, no dia-20 ni otras',
  array_agg(name order by name) = array['dia-05/a.jpg','general/inicio.jpg'] from storage.objects;

select public.guardar_suscripcion('https://web.push.apple.com/abc', 'clave', 'auth', 'iPhone');
insert into resultados (prueba, ok) select 'guarda su suscripción push', count(*) = 1 from public.suscripciones_push;
do $$ begin
  perform public.guardar_suscripcion('http://malo', 'x', 'y');
  insert into resultados (prueba, ok) values ('rechaza endpoints no https', false);
exception when others then
  insert into resultados (prueba, ok) values ('rechaza endpoints no https', true);
end $$;

-- 3) Como OTRO usuario: no ve nada del novio
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
insert into resultados (prueba, ok) select 'otro usuario no ve el progreso ajeno', count(*) = 0 from public.progreso;
insert into resultados (prueba, ok) select 'otro usuario no ve suscripciones ajenas', count(*) = 0 from public.suscripciones_push;

-- 4) Sin sesión (anon)
reset request.jwt.claims;
set role anon;
do $$ begin
  perform 1 from public.regalos;
  insert into resultados (prueba, ok) select 'anon no ve regalos', not exists (select 1 from public.regalos);
exception when others then
  insert into resultados (prueba, ok) values ('anon no ve regalos', true);
end $$;
do $$ begin
  perform public.estado_calendario();
  insert into resultados (prueba, ok) values ('anon no puede llamar a las funciones', false);
exception when others then
  insert into resultados (prueba, ok) values ('anon no puede llamar a las funciones', true);
end $$;
reset role;

-- 5) Sin día de prueba, la fecha real decide (hoy en el servidor)
update public.ajustes set dia_prueba = null;
insert into resultados (prueba, ok) select 'sin dia_prueba usa la fecha real',
  public.dia_desbloqueado() = public.dia_para_instante(now(), 2026);

select case when ok then '  ✔ ' else '  ✘ ' end || prueba from resultados order by n;
select format('%s/%s pruebas superadas', count(*) filter (where ok), count(*)) from resultados;
