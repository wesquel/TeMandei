#!/bin/bash
# Confere a configuracao do Nginx de PRODUCAO sem sair do seu computador: sobe um contêiner descartavel com o MESMO Nginx da imagem (a linha FROM de
# deploy/web/Dockerfile), troca ${TEMANDEI_DOMAIN} como a imagem faz ao subir (o entrypoint so faz isso quando o comando comeca com `nginx`,
# por isso o passo e chamado a mao), cria um certificado de mentira e roda `nginx -t`.
# Pega o que so aparecia no servidor (por exemplo expressao regular com chaves sem aspas, que derrubava o site em loop de reinicio).
# Uso: make nginx-check     (precisa do Docker em execucao)
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGEM="$(grep -m1 '^FROM ' deploy/web/Dockerfile | cut -d' ' -f2)"
DOMINIO="temandei.com.br"
RAIZ="$(pwd -W 2>/dev/null || pwd)"   # no Git Bash do Windows, o Docker precisa do caminho C:/...

echo "==> nginx -t com $IMAGEM"
MSYS_NO_PATHCONV=1 docker run --rm -e "TEMANDEI_DOMAIN=$DOMINIO" \
  -v "$RAIZ/deploy/web/nginx.conf.template:/etc/nginx/templates/default.conf.template:ro" \
  -v "$RAIZ/deploy/web/security-headers.conf:/etc/nginx/snippets/security-headers.conf:ro" \
  "$IMAGEM" sh -c "
    /docker-entrypoint.d/20-envsubst-on-templates.sh >/dev/null &&
    grep -q 'server_name $DOMINIO' /etc/nginx/conf.d/default.conf &&
    apk add --no-cache openssl >/dev/null &&
    mkdir -p /etc/letsencrypt/live/$DOMINIO &&
    openssl req -x509 -nodes -newkey rsa:2048 -days 1 -subj '/CN=$DOMINIO' \
      -keyout /etc/letsencrypt/live/$DOMINIO/privkey.pem -out /etc/letsencrypt/live/$DOMINIO/fullchain.pem 2>/dev/null &&
    nginx -t"
echo "Configuracao do Nginx valida."
