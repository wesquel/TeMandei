#!/bin/sh
# Atualiza o servidor para uma versao (a etiqueta das imagens, normalmente o hash do commit). Roda NO SERVIDOR, em /opt/temandei/deploy, e e chamado
# pelo workflow "Deploy" do GitHub depois de gravar o .env. Uso: ./deploy.sh <etiqueta>   (sem argumento, usa TEMANDEI_TAG do .env ou "latest")
#
# Ordem: baixa as imagens novas (o servico antigo continua no ar), troca os contêineres, espera o backend responder e so entao diz que deu certo.
# Se o backend nao ficar saudavel, sai com erro e MANTEM o log; para voltar, rode de novo com a etiqueta anterior (veja anterior.txt).
set -eu
cd "$(dirname "$0")"

[ -s .env ] || { echo "Falta o arquivo .env (o workflow o grava antes de chamar este script)." >&2; exit 1; }
TAG="${1:-}"
if [ -n "$TAG" ]; then
  # fixa a etiqueta no .env (uma unica linha TEMANDEI_TAG=...)
  grep -v '^TEMANDEI_TAG=' .env > .env.novo || true
  echo "TEMANDEI_TAG=$TAG" >> .env.novo
  cp .env.novo .env && rm .env.novo
fi
chmod 600 .env

COMPOSE="docker compose -f docker-compose.prod.yml"

# As imagens do GHCR sao privadas: entra com o token de leitura de pacotes (vem no .env). O login fica em /root/.docker/config.json (so root le).
( set -a; . ./.env; set +a
  : "${TEMANDEI_GHCR_USER:?TEMANDEI_GHCR_USER falta no .env}" "${TEMANDEI_GHCR_TOKEN:?TEMANDEI_GHCR_TOKEN falta no .env}"
  printf '%s' "$TEMANDEI_GHCR_TOKEN" | docker login ghcr.io -u "$TEMANDEI_GHCR_USER" --password-stdin )

# Instala (ou atualiza) o timer do backup diario (02:30, horario de Brasilia). So como root, e so se a pasta systemd/ veio no pacote.
if [ -d systemd ] && [ "$(id -u)" = "0" ]; then
  cp systemd/temandei-backup.service systemd/temandei-backup.timer /etc/systemd/system/
  systemctl daemon-reload
  systemctl enable --now temandei-backup.timer >/dev/null 2>&1 || echo "AVISO: nao consegui ativar o timer do backup diario." >&2
fi

# Backup do banco ANTES de subir a versao nova (as migracoes rodam na subida). NAO bloqueia o deploy: uma correcao urgente nao pode depender
# do S3. Se falhar, o aviso aparece no log do Deploy; no primeiro deploy o banco ainda nao existe e este passo e pulado.
if [ -x ./backup.sh ] && $COMPOSE ps --status running --services 2>/dev/null | grep -qx db; then
  echo "==> Backup antes do deploy"
  ./backup.sh pre-deploy || echo "AVISO: o backup de antes do deploy FALHOU; o deploy continua. Rode ./backup.sh pre-deploy e veja o motivo." >&2
fi

ATUAL=$(grep '^TEMANDEI_TAG=' .env | cut -d= -f2- || true)
# anterior.txt so muda quando a versao MUDA: repetir o Deploy do mesmo commit (por exemplo para aplicar uma variavel nova) nao pode apagar o ponto de volta.
if [ -f versao.txt ] && [ "$(cat versao.txt)" != "${ATUAL:-latest}" ]; then cp versao.txt anterior.txt; fi
echo "${ATUAL:-latest}" > versao.txt

echo "==> Baixando as imagens ($ATUAL)"
$COMPOSE pull api web

echo "==> Subindo (o banco so e tocado se mudou)"
$COMPOSE up -d --remove-orphans db api web certbot

echo "==> Esperando o backend ficar saudavel"
for i in $(seq 1 40); do
  ESTADO=$($COMPOSE ps --format '{{.Health}}' api 2>/dev/null | head -n1 || true)
  if [ "$ESTADO" = "healthy" ]; then
    echo "Backend saudavel."
    docker image prune -f >/dev/null 2>&1 || true
    exit 0
  fi
  sleep 5
done

echo "O backend nao ficou saudavel em 200 segundos. Ultimas linhas do log:" >&2
$COMPOSE logs --tail 60 api >&2 || true
exit 1
