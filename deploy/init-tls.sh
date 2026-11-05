#!/bin/sh
# Primeira emissao do certificado HTTPS (Let's Encrypt). Roda UMA vez no servidor, depois que o DNS de ${TEMANDEI_DOMAIN} (e de www.) ja aponta
# para a maquina e as portas 80 e 443 estao liberadas. Uso: cd /opt/temandei/deploy && ./init-tls.sh
#
# O problema do ovo e da galinha: o Nginx nao sobe sem o certificado, e o certificado precisa do Nginx no ar (desafio na porta 80). A saida:
#   1) cria um certificado AUTOASSINADO temporario, 2) RECRIA o Nginx e espera a porta 80 responder, 3) pede o certificado de verdade,
#   4) recarrega o Nginx. Se o pedido falhar, o certificado temporario volta, para o site nao ficar fora do ar e dar para tentar de novo.
# (Recriar o Nginx a forca e necessario: um contêiner que vinha caindo por falta de certificado fica esperando ~1 min entre tentativas, e um
#  simples `up -d` nao o reinicia.)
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

# cria o certificado temporario (so se ainda nao houver um)
certificado_temporario() {
  $COMPOSE run --rm --no-deps --entrypoint /bin/sh certbot -c "
    apk add --no-cache openssl >/dev/null &&
    mkdir -p '${VIVO}' &&
    if [ ! -s '${VIVO}/fullchain.pem' ]; then
      openssl req -x509 -nodes -newkey rsa:2048 -days 2 -subj '/CN=${TEMANDEI_DOMAIN}' \
        -keyout '${VIVO}/privkey.pem' -out '${VIVO}/fullchain.pem' 2>/dev/null
    fi"
}

echo "==> Certificado temporario para o Nginx conseguir subir"
certificado_temporario

echo "==> Subindo o site (o Nginx e recriado para nao esperar o tempo de reinicio do Docker)"
$COMPOSE up -d db api
$COMPOSE up -d --force-recreate --no-deps web

echo "==> Esperando o Nginx responder na porta 80"
no_ar=0
for i in $(seq 1 30); do
  # qualquer resposta HTTP (ate 404 ou 502) basta: o que importa e ter alguem escutando
  if curl -s -o /dev/null --max-time 3 http://127.0.0.1/; then no_ar=1; break; fi
  sleep 2
done
if [ "$no_ar" != "1" ]; then
  echo "O Nginx nao respondeu na porta 80 em 60 segundos. Ultimas linhas do log:" >&2
  $COMPOSE logs --tail 30 web >&2 || true
  exit 1
fi

echo "==> Pedindo o certificado de verdade"
STAGING=""
[ "${TEMANDEI_TLS_STAGING:-0}" = "1" ] && STAGING="--staging"
# apaga o temporario para o certbot criar o definitivo no mesmo lugar
$COMPOSE run --rm --no-deps --entrypoint /bin/sh certbot -c "rm -rf '${VIVO}' '/etc/letsencrypt/archive/${TEMANDEI_DOMAIN}' '/etc/letsencrypt/renewal/${TEMANDEI_DOMAIN}.conf'"
if ! $COMPOSE run --rm --no-deps --entrypoint certbot certbot certonly --webroot -w /var/www/certbot \
  -d "${TEMANDEI_DOMAIN}" -d "www.${TEMANDEI_DOMAIN}" \
  --email "${TEMANDEI_CERTBOT_EMAIL}" --agree-tos --no-eff-email --non-interactive ${STAGING}; then
  echo "O Let's Encrypt recusou o pedido (veja a mensagem acima). Recolocando o certificado temporario para o site nao cair." >&2
  certificado_temporario
  $COMPOSE restart web >/dev/null
  exit 1
fi

echo "==> Recarregando o Nginx com o certificado novo"
$COMPOSE exec web nginx -s reload
$COMPOSE up -d certbot
echo "Pronto: https://${TEMANDEI_DOMAIN}"
