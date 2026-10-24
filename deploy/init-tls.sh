#!/bin/sh
# Primeira emissao do certificado HTTPS (Let's Encrypt). Roda UMA vez no servidor, depois que o DNS de ${TEMANDEI_DOMAIN} (e de www.) ja aponta
# para a maquina e as portas 80 e 443 estao liberadas. Uso: cd /opt/temandei/deploy && ./init-tls.sh
#
# O problema do ovo e da galinha: o Nginx nao sobe sem o certificado, e o certificado precisa do Nginx no ar (desafio na porta 80). A saida:
#   1) cria um certificado AUTOASSINADO temporario, 2) sobe o Nginx, 3) pede o certificado de verdade, 4) recarrega o Nginx.
# Para testar sem gastar o limite do Let's Encrypt: TEMANDEI_TLS_STAGING=1 ./init-tls.sh (o navegador vai reclamar do certificado de teste).
set -eu
cd "$(dirname "$0")"

set -a
. ./.env
set +a
: "${TEMANDEI_DOMAIN:?TEMANDEI_DOMAIN falta no .env}"
: "${TEMANDEI_CERTBOT_EMAIL:?TEMANDEI_CERTBOT_EMAIL falta no .env}"

COMPOSE="docker compose -f docker-compose.prod.yml"
VIVO="/etc/letsencrypt/live/${TEMANDEI_DOMAIN}"

echo "==> Certificado temporario para o Nginx conseguir subir"
$COMPOSE run --rm --no-deps --entrypoint /bin/sh certbot -c "
  apk add --no-cache openssl >/dev/null &&
  mkdir -p '${VIVO}' &&
  if [ ! -s '${VIVO}/fullchain.pem' ]; then
    openssl req -x509 -nodes -newkey rsa:2048 -days 2 -subj '/CN=${TEMANDEI_DOMAIN}' \
      -keyout '${VIVO}/privkey.pem' -out '${VIVO}/fullchain.pem'
  fi"

echo "==> Subindo o site"
$COMPOSE up -d db api web
sleep 5

echo "==> Pedindo o certificado de verdade"
STAGING=""
[ "${TEMANDEI_TLS_STAGING:-0}" = "1" ] && STAGING="--staging"
# apaga o temporario para o certbot criar o definitivo no mesmo lugar
$COMPOSE run --rm --no-deps --entrypoint /bin/sh certbot -c "rm -rf '${VIVO}' '/etc/letsencrypt/archive/${TEMANDEI_DOMAIN}' '/etc/letsencrypt/renewal/${TEMANDEI_DOMAIN}.conf'"
$COMPOSE run --rm --no-deps --entrypoint certbot certbot certonly --webroot -w /var/www/certbot \
  -d "${TEMANDEI_DOMAIN}" -d "www.${TEMANDEI_DOMAIN}" \
  --email "${TEMANDEI_CERTBOT_EMAIL}" --agree-tos --no-eff-email --non-interactive ${STAGING}

echo "==> Recarregando o Nginx com o certificado novo"
$COMPOSE exec web nginx -s reload
$COMPOSE up -d certbot
echo "Pronto: https://${TEMANDEI_DOMAIN}"
