#!/bin/sh
# Cria o banco e os três papéis da decisão 3 (RLS completo):
#   temandei_owner  -> dono do schema; só as migrações (Flyway) usam
#   temandei_app    -> usado pela aplicação nas requisições; NÃO é dono, então o RLS vale
#   temandei_system -> jobs entre escritórios e painel do operador; ignora o RLS (BYPASSRLS)
# Roda uma única vez, na criação do volume. Senhas vêm do ambiente (apenas desenvolvimento local).
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<SQL
CREATE ROLE temandei_owner  LOGIN PASSWORD '${TEMANDEI_OWNER_PASSWORD}'  NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE temandei_app    LOGIN PASSWORD '${TEMANDEI_APP_PASSWORD}'    NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE temandei_system LOGIN PASSWORD '${TEMANDEI_SYSTEM_PASSWORD}' NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
CREATE DATABASE temandei OWNER temandei_owner;
SQL

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname temandei <<SQL
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO temandei_app, temandei_system;
GRANT ALL  ON SCHEMA public TO temandei_owner;

-- Tudo que o dono criar passa a ser acessível aos outros dois papéis.
ALTER DEFAULT PRIVILEGES FOR ROLE temandei_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO temandei_app, temandei_system;
ALTER DEFAULT PRIVILEGES FOR ROLE temandei_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO temandei_app, temandei_system;
SQL
