#!/bin/bash
# Prueba el SQL de Supabase en un PostgreSQL local (opcional, solo para desarrolladores)
# Uso: PGHOST=/ruta/socket PGPORT=5432 ./pruebas/ejecutar.sh
set -e
cd "$(dirname "$0")/.."
P="psql -h ${PGHOST:-/var/tmp/pgtest/sock} -p ${PGPORT:-54329} -U postgres -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists regalo" -c "create database regalo"
$P -d regalo -f pruebas/00-imitar-supabase.sql
$P -d regalo -f supabase/01-esquema.sql
$P -d regalo -f supabase/01-esquema.sql      # se puede ejecutar dos veces
$P -d regalo -f supabase/02-regalos.sql
$P -d regalo -f supabase/02-regalos.sql      # y el contenido también
$P -d regalo -t -A -f pruebas/01-pruebas-rls.sql
