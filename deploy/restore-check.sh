#!/bin/sh
# Ensaio de restauracao: baixa o dump mais recente do S3 (ou o que voce indicar), restaura num Postgres DESCARTAVEL (contêiner sem rede, na propria
# maquina) e confere que o backup serve: tabelas, politicas de RLS, GRANTs, migracoes e os arquivos do espelho. NAO altera o banco de producao
# (so le dele, para comparar). Roda NO SERVIDOR, como root, em /opt/temandei/deploy.
# Uso: ./restore-check.sh                                       (o dump mais recente de postgres/)
#      ./restore-check.sh postgres/pre-deploy/temandei-AAAAMMDDTHHMMSSZ.dump
#      ./restore-check.sh --arquivo /caminho/temandei.dump       (sem S3: para testar o script no seu computador)
# Saida esperada: "Restauracao conferida: ...". Rode depois de mudar o banco e, no minimo, uma vez por mes. O resultado vai ao CloudWatch
# (TeMandei/RestauracaoConferida), menos com --arquivo.
set -eu
cd "$(dirname "$0")"

BUCKET="${TEMANDEI_BACKUP_BUCKET:-temandei-backups-079131596920}"
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-sa-east-1}"
COMPOSE="docker compose -f docker-compose.prod.yml"
NOME="temandei-restore-check"
IMAGEM="$(grep -m1 'image: postgres' docker-compose.prod.yml | awk '{print $2}')"
INIT="$(cd .. && pwd)/docker/postgres/init"
TMP="$(mktemp -d)"
PROBLEMAS="$TMP/problemas.txt"
: > "$PROBLEMAS"

problema() { echo " - $1" >> "$PROBLEMAS"; }
limpar() { docker rm -f "$NOME" >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap limpar EXIT

# ----------------------------------------------------------------------------------------------------------------- o dump
LOCAL=0
if [ "${1:-}" = "--arquivo" ]; then
  [ -s "${2:-}" ] || { echo "Uso: $0 --arquivo /caminho/temandei.dump" >&2; exit 2; }
  cp "$2" "$TMP/temandei.dump"
  LOCAL=1
  CHAVE="(arquivo local $2)"
else
  CHAVE="${1:-}"
  if [ -z "$CHAVE" ]; then
    CHAVE="$(aws s3api list-objects-v2 --bucket "$BUCKET" --prefix postgres/ --query 'sort_by(Contents,&LastModified)[-1].Key' --output text 2>/dev/null || true)"
  fi
  if [ -z "$CHAVE" ] || [ "$CHAVE" = "None" ]; then echo "Nao ha nenhum dump em s3://$BUCKET/postgres/." >&2; exit 1; fi
  echo "==> Baixando s3://$BUCKET/$CHAVE"
  aws s3 cp "s3://$BUCKET/$CHAVE" "$TMP/temandei.dump" --only-show-errors
fi
[ -s "$TMP/temandei.dump" ] || { echo "O dump esta vazio." >&2; exit 1; }

# ----------------------------------------------------------------------------------------- o Postgres descartavel (sem rede)
alea() { head -c 64 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | cut -c1-24; }
echo "==> Subindo um Postgres descartavel ($IMAGEM, sem rede)"
docker rm -f "$NOME" >/dev/null 2>&1 || true
docker run -d --name "$NOME" --network none \
  -e POSTGRES_PASSWORD="$(alea)" -e TEMANDEI_OWNER_PASSWORD="$(alea)" -e TEMANDEI_APP_PASSWORD="$(alea)" -e TEMANDEI_SYSTEM_PASSWORD="$(alea)" \
  -v "$INIT:/docker-entrypoint-initdb.d:ro" "$IMAGEM" >/dev/null

pronto=0
for i in $(seq 1 60); do
  # o servidor temporario da inicializacao tambem responde: so vale depois do "init process complete" e de aceitar conexoes de novo
  if docker logs "$NOME" 2>&1 | grep -q 'PostgreSQL init process complete' && docker exec "$NOME" pg_isready -U postgres -q; then pronto=1; break; fi
  sleep 2
done
[ "$pronto" = "1" ] || { echo "O Postgres descartavel nao subiu em 2 minutos:" >&2; docker logs --tail 20 "$NOME" >&2; exit 1; }

# psql no descartavel (socket local, sem senha). $1 = banco, $2 = SQL, $3 = papel (padrao: postgres)
q() { docker exec -i "$NOME" psql -U "${3:-postgres}" -d "$1" -v ON_ERROR_STOP=1 -tAq -c "$2"; }
# psql na base VIVA de producao (so leitura); vazio se nao houver (por exemplo no teste local)
viva() { $COMPOSE exec -T db psql -U postgres -d temandei -tAq -c "$1" 2>/dev/null || true; }

# ---------------------------------------------------------------------------------------------------------- restaurar
echo "==> Restaurando"
q postgres "create database temandei_verify owner temandei_owner"
# --no-owner + --role: tudo fica do temandei_owner (como depois das migracoes); os GRANTs e as politicas de RLS voltam junto
docker exec -i "$NOME" pg_restore -U postgres -d temandei_verify --no-owner --role=temandei_owner < "$TMP/temandei.dump" 2> "$TMP/restore.err" || true
if grep -qi 'error' "$TMP/restore.err"; then echo "pg_restore avisou:"; head -n 10 "$TMP/restore.err"; problema "o pg_restore deu erro (veja acima)"; fi

# ------------------------------------------------------------------------------------------------------------- conferir
echo "==> Conferindo"
TABELAS="$(q temandei_verify "select count(*) from pg_tables where schemaname = 'public'")"
LINHAS="$(q temandei_verify "select coalesce(sum((xpath('/row/c/text()', query_to_xml('select count(*) as c from public.' || quote_ident(tablename), false, true, '')))[1]::text::bigint), 0) from pg_tables where schemaname = 'public'" || echo '?')"
echo "$TABELAS tabelas restauradas; $LINHAS linhas no total."
[ "$TABELAS" -gt 0 ] || problema "nenhuma tabela voltou"

# 1) o isolamento sobreviveu: o papel da aplicacao, sem contexto de escritorio, nao ve linha nenhuma
RLS="$(q temandei_verify 'select count(*) from escritorio' temandei_app)"
POLITICAS="$(q temandei_verify 'select count(*) from pg_policies')"
echo "RLS: $POLITICAS politicas; temandei_app sem contexto ve $RLS escritorios."
[ "$RLS" = "0" ] || problema "o RLS nao funcionou na base restaurada: temandei_app viu $RLS escritorios sem contexto"
[ "$POLITICAS" -gt 0 ] || problema "nenhuma politica de RLS voltou"

# 2) o historico de migracoes veio inteiro e sem falhas (a aplicacao sobe contra esta base sem migrar nada que ja estivesse feito)
MIGRACOES="$(q temandei_verify 'select count(*) from flyway_schema_history where success')"
FALHAS="$(q temandei_verify 'select count(*) from flyway_schema_history where not success')"
echo "Migracoes aplicadas: $MIGRACOES."
[ "$MIGRACOES" -gt 0 ] || problema "o historico de migracoes veio vazio"
[ "$FALHAS" = "0" ] || problema "$FALHAS migracao(oes) marcada(s) como falha no backup"

# 3) o papel do sistema continua vendo tudo e o da aplicacao continua conseguindo escrever (GRANTs)
VISTOS="$(q temandei_verify 'select count(*) from escritorio' temandei_system)"
TODOS="$(q temandei_verify 'select count(*) from escritorio')"
[ "$VISTOS" = "$TODOS" ] || problema "temandei_system viu $VISTOS escritorios em vez de $TODOS"
[ "$(q temandei_verify "select has_table_privilege('temandei_app', 'cliente', 'INSERT')")" = "t" ] || problema "temandei_app perdeu o INSERT em cliente"

# 4) comparacao informativa com a base viva (um dump antigo, ou o de antes de um deploy, pode legitimamente diferir)
if [ -n "$(viva 'select 1')" ]; then
  VIVAS_MIG="$(viva 'select count(*) from flyway_schema_history where success')"
  VIVAS_POL="$(viva 'select count(*) from pg_policies')"
  [ "$VIVAS_MIG" = "$MIGRACOES" ] || echo "  (a base viva tem $VIVAS_MIG migracoes; o dump, $MIGRACOES: o dump e anterior a alguma migracao)"
  [ "$VIVAS_POL" = "$POLITICAS" ] || echo "  (a base viva tem $VIVAS_POL politicas de RLS; o dump, $POLITICAS)"
fi

# 5) cada arquivo que o banco diz ter (CONCLUIDO) existe onde os arquivos estao: no bucket de arquivos (TEMANDEI_STORAGE_TYPE=s3) ou no espelho do disco
if [ "$LOCAL" = "0" ]; then
  ARMAZENAMENTO="$(grep -m1 '^TEMANDEI_STORAGE_TYPE=' .env 2>/dev/null | cut -d= -f2- | tr -d "'" || true)"
  q temandei_verify "select chave from arquivo where status = 'CONCLUIDO'" | sort > "$TMP/chaves.txt"
  if [ "${ARMAZENAMENTO:-local}" = "s3" ]; then
    ONDE="no bucket de arquivos"
    BUCKET_ARQUIVOS="$(grep -m1 '^TEMANDEI_STORAGE_BUCKET=' .env | cut -d= -f2- | tr -d "'")"
    aws s3 ls "s3://$BUCKET_ARQUIVOS/" --recursive | awk '{ $1=$2=$3=""; sub(/^ +/, ""); print }' | sort > "$TMP/espelho.txt"
  else
    ONDE="no espelho do S3"
    aws s3 ls "s3://$BUCKET/arquivos/" --recursive | awk '{ $1=$2=$3=""; sub(/^ +/, ""); print }' | sed 's#^arquivos/##' | sort > "$TMP/espelho.txt"
  fi
  TOTAL="$(wc -l < "$TMP/chaves.txt")"
  FALTAM="$(comm -23 "$TMP/chaves.txt" "$TMP/espelho.txt" | wc -l)"
  if [ "$FALTAM" -gt 0 ]; then
    problema "$FALTAM de $TOTAL arquivos do banco nao estao $ONDE (ex.: $(comm -23 "$TMP/chaves.txt" "$TMP/espelho.txt" | head -n 1))"
  else
    echo "Arquivos: os $TOTAL arquivos concluidos do banco estao $ONDE."
  fi
fi

# ---------------------------------------------------------------------------------------------------------------- resultado
if [ -s "$PROBLEMAS" ]; then
  echo "FALHOU ($CHAVE):" >&2
  cat "$PROBLEMAS" >&2
  RESULTADO=0
else
  echo "Restauracao conferida: tabelas, RLS, GRANTs, migracoes e arquivos ($CHAVE)."
  RESULTADO=1
fi
if [ "$LOCAL" = "0" ]; then
  aws cloudwatch put-metric-data --namespace TeMandei --metric-name RestauracaoConferida --value "$RESULTADO" --unit Count >/dev/null 2>&1 \
    || echo "Aviso: nao consegui avisar o CloudWatch." >&2
fi
[ "$RESULTADO" = "1" ]
