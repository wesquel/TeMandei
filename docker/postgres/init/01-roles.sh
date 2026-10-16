#!/bin/sh
# Cria o banco e os três papéis da decisão 3 (RLS completo):
#   coleta_owner  -> dono do schema; só as migrações (Flyway) usam
#   coleta_app    -> usado pela aplicação nas requisições; NÃO é dono, então o RLS vale
#   coleta_system -> jobs entre escritórios e painel do operador; ignora o RLS (BYPASSRLS)
# Roda uma única vez, na criação do volume. Senhas vêm do ambiente (apenas desenvolvimento local).
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<SQL
CREATE ROLE coleta_owner  LOGIN PASSWORD '${COLETA_OWNER_PASSWORD}'  NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE coleta_app    LOGIN PASSWORD '${COLETA_APP_PASSWORD}'    NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE coleta_system LOGIN PASSWORD '${COLETA_SYSTEM_PASSWORD}' NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
CREATE DATABASE coleta OWNER coleta_owner;
SQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname coleta <<SQL
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO coleta_app, coleta_system;
GRANT ALL  ON SCHEMA public TO coleta_owner;

-- Tudo que o dono criar passa a ser acessível aos outros dois papéis.
ALTER DEFAULT PRIVILEGES FOR ROLE coleta_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO coleta_app, coleta_system;
ALTER DEFAULT PRIVILEGES FOR ROLE coleta_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO coleta_app, coleta_system;
SQL
