# 🎁 Calendario de diciembre (PWA) — Guía rápida

Estructura: `web/` (la app) · `supabase/` (SQL + función de avisos) · `.github/workflows/` (publicación y respaldo del aviso) · `herramientas/` (generador de claves VAPID).
Todo a 0 €: GitHub Pages + Supabase Free + GitHub Actions. Sin tarjeta en ningún paso.

## 0. Ver la app ya (modo demo)
Sin tocar nada, `web/` arranca en modo demostración. `cd web && python3 -m http.server` → http://localhost:8000 (`?demo-dia=12` simula un día).

## 1. Supabase (10 min)
1. supabase.com → New project (plan Free). Guarda la contraseña de BD.
2. **SQL Editor** → pega y ejecuta `supabase/01-esquema.sql`, luego `supabase/02-regalos.sql`.
3. **Authentication → Users → Add user**: correo y contraseña de tu novio, marca *Auto Confirm*. **Authentication → Providers → Email**: desactiva *Allow new users to sign up* (para que nadie más se registre).
4. **Storage** → bucket `fotos` (ya creado, privado). Sube las fotos en carpetas `dia-01/`, `dia-02/`… (y `general/inicio.jpg`). Luego en `02-regalos.sql` pon `array['dia-01/foto.jpg']` y vuelve a ejecutarlo.
5. **Project Settings → API**: copia *Project URL* y la clave *anon/publishable* a `web/js/config.js`. Nunca la `service_role`.
6. Fecha de inicio ya puesta: 6-ene-2025 (`config.js`).

## 2. Notificaciones (15 min)
1. Abre `herramientas/generar-claves-vapid.html` → *Generar*. Pública → `config.js` (`VAPID_PUBLIC_KEY`).
2. Supabase → **Edge Functions → Deploy a new function** (nombre `enviar-notificaciones`), pega `supabase/functions/enviar-notificaciones/index.ts`. **Desactiva "Verify JWT"**. (Textos de cada día: lista `MENSAJES` arriba del archivo.)
3. **Edge Functions → Secrets**: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:tucorreo@…`), `CRON_SECRET` (una contraseña larga inventada).
4. Edita `supabase/03-notificaciones-programadas.sql` (TU-PROYECTO y TU_CRON_SECRET) y ejecútalo: programa pg_cron a las 09:00 y 09:30 España (08:00/08:30 UTC; ajústalo si cambiara el horario, en diciembre no cambia). Es el servicio "siempre activo": corre en Supabase, no en el móvil.
5. Respaldo: en GitHub → Settings → Secrets → Actions añade `FUNCION_URL` (`https://TU-PROYECTO.supabase.co/functions/v1/enviar-notificaciones`) y `CRON_SECRET`. Se ejecuta a las 09:15. No duplica avisos (la función registra lo enviado).
6. Probar: Actions → *Aviso diario del regalo* → Run workflow (prueba=true) con el iPhone ya suscrito.

## 3. GitHub Pages
1. Crea un repo **público** (Pages gratis exige público; no hay secretos en el repo: `.gitignore` excluye `02-regalos.sql` y `03-…sql`, y las claves anon/VAPID pública son públicas por diseño).
2. Sube el proyecto (`git init && git add . && git commit -m web && git branch -M main && git remote add origin … && git push -u origin main`).
3. Settings → Pages → Source: **GitHub Actions**. La URL será `https://USUARIO.github.io/REPO/`.

## 4. Instalar en el iPhone (iOS 16.4+)
1. Abre la URL **en Safari** → inicia sesión.
2. Compartir (⬆️) → **Añadir a pantalla de inicio** → Añadir.
3. Abre desde el icono (no desde Safari) → tarjeta *Activar* avisos → Permitir.

## Límites gratuitos y alternativas
- Supabase Free pausa proyectos tras 7 días sin actividad: la llamada diaria del cron/Actions cuenta como actividad. Si se pausara, se reactiva con un clic.
- Las notificaciones push de iOS solo funcionan con la app instalada en pantalla de inicio; no hay garantía de entrega exacta al minuto (Apple las gestiona).
- GitHub desactiva crons tras 60 días sin actividad: irrelevante para un solo mes.
- Los regalos reales y las fotos viven en Supabase (privado); el modo demo (`demo-regalos.js`) contiene los textos de ejemplo, que son los mismos del SQL: edítalos en ambos o bórralo si quieres que no sean públicos.
- Fotos de ejemplo: `web/img/ejemplos/` (ilustraciones marcadas "foto de ejemplo").
- Hoy es 2 de diciembre: al publicar, verá el día 1 y 2 disponibles y el resto bloqueado.

## Pruebas incluidas (`pruebas/`)
28 pruebas SQL de RLS/fechas (PostgreSQL real) y pruebas del cifrado push contra el vector oficial RFC 8291.
