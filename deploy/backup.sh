#!/bin/sh
# Backup de PRODUCAO: dump do banco e espelho dos arquivos dos clientes para o S3. Roda NO SERVIDOR, como root, em /opt/temandei/deploy.
# Uso: ./backup.sh [diario|pre-deploy]
#   diario      dump + espelho dos arquivos (o timer do systemd chama as 02:30, horario de Brasilia)
#   pre-deploy  so o dump; o deploy.sh chama antes de subir uma versao nova (as migracoes mexem no banco). NAO bloqueia o deploy se falhar.
# A ORDEM importa: dump primeiro, arquivos depois, para o espelho de arquivos ser um superconjunto do que o banco conhece (o contrario deixaria
# linhas do banco apontando para arquivos que nao existem). Cada execucao avisa o CloudWatch (TeMandei/BackupConcluido, 1 ou 0) para o alarme.
# Bucket, retencao e permissoes: infra/backup.tf. Restaurar e ensaiar: docs/runbooks/backup-e-restauracao.md e ./restore-check.sh.
set -eu
cd "$(dirname "$0")"

TIPO="${1:-diario}"
case "$TIPO" in diario | pre-deploy) ;; *) echo "Uso: $0 [diario|pre-deploy]" >&2; exit 2 ;; esac

BUCKET="${TEMANDEI_BACKUP_BUCKET:-temandei-backups-079131596920}"
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-sa-east-1}"
COMPOSE="docker compose -f docker-compose.prod.yml"
VOLUME_ARQUIVOS="${TEMANDEI_VOLUME_ARQUIVOS:-temandei_arquivos}"
AGORA="$(date -u +%Y%m%dT%H%M%SZ)"
TMP="$(mktemp -d)"

log() { echo "$(date -u +%H:%M:%S) $*"; }

# Sempre avisa o CloudWatch do resultado (1 = deu certo, 0 = falhou) e limpa o temporario.
terminar() {
  codigo=$?
  rm -rf "$TMP"
  if [ "$codigo" -eq 0 ]; then valor=1; else valor=0; echo "BACKUP ($TIPO) FALHOU (codigo $codigo)" >&2; fi
  aws cloudwatch put-metric-data --namespace TeMandei --metric-name BackupConcluido --dimensions "Tipo=$TIPO" --value "$valor" --unit Count \
    >/dev/null 2>&1 || echo "Aviso: nao consegui avisar o CloudWatch." >&2
  exit "$codigo"
}
trap terminar EXIT

# ------------------------------------------------------------------------------------------------------------------ 1) o banco
log "Dump do banco ($TIPO)"
$COMPOSE exec -T db pg_dump -U postgres -Fc temandei > "$TMP/temandei.dump"
[ -s "$TMP/temandei.dump" ] || { echo "O dump saiu vazio." >&2; exit 1; }
# confere que o dump e legivel (a lista de objetos sai sem erro) antes de gasta-lo como "backup"
$COMPOSE exec -T db pg_restore --list < "$TMP/temandei.dump" > /dev/null
TAMANHO="$(wc -c < "$TMP/temandei.dump")"

CHAVE="postgres/$TIPO/temandei-$AGORA.dump"
log "Enviando $CHAVE ($TAMANHO bytes)"
# --checksum-algorithm: o S3 confere a integridade do envio de ponta a ponta
aws s3 cp "$TMP/temandei.dump" "s3://$BUCKET/$CHAVE" --checksum-algorithm SHA256 --only-show-errors

# ------------------------------------------------------------------------------------------------------- 2) os arquivos (so no diario)
# Com os arquivos NO S3 (TEMANDEI_STORAGE_TYPE=s3 no .env) nao ha o que espelhar: o proprio bucket de arquivos e versionado e guarda as versoes antigas por
# alguns dias (infra/arquivos.tf). O espelho abaixo so existe enquanto os arquivos estao no volume do disco.
ARMAZENAMENTO="$(grep -m1 '^TEMANDEI_STORAGE_TYPE=' .env 2>/dev/null | cut -d= -f2- | tr -d "'" || true)"
if [ "$TIPO" = "diario" ] && [ "${ARMAZENAMENTO:-local}" = "s3" ]; then
  log "Arquivos no S3 (versionado): nao ha espelho a fazer"
elif [ "$TIPO" = "diario" ]; then
  DIR="$(docker volume inspect "$VOLUME_ARQUIVOS" --format '{{.Mountpoint}}')"
  [ -d "$DIR" ] || { echo "Nao achei a pasta dos arquivos ($VOLUME_ARQUIVOS)." >&2; exit 1; }
  LOCAIS="$(find "$DIR" -type f | wc -l)"
  # Trava de seguranca: pasta vazia + espelho cheio quase sempre quer dizer volume errado ou perdido. O `sync --delete` apagaria o espelho
  # (o versionamento guarda as versoes, mas nao vale confiar nisso para um erro bobo).
  if [ "$LOCAIS" -eq 0 ] && aws s3 ls "s3://$BUCKET/arquivos/" | head -n 1 | grep -q .; then
    echo "A pasta dos arquivos esta vazia mas o espelho no S3 nao. Recuso apagar o espelho; confira o volume." >&2
    exit 1
  fi
  log "Espelhando $LOCAIS arquivo(s) para s3://$BUCKET/arquivos/"
  aws s3 sync "$DIR" "s3://$BUCKET/arquivos/" --delete --no-follow-symlinks --only-show-errors
fi

log "Backup ($TIPO) concluido: s3://$BUCKET/$CHAVE"
