#!/bin/sh
# Roda na subida do contêiner (a imagem oficial do Nginx executa tudo de /docker-entrypoint.d/ antes do nginx). Deixa em segundo plano um laço que
# recarrega a configuracao a cada 6 horas: e assim que o Nginx passa a usar o certificado que o certbot renovou (renovacao a cada ~60 dias).
set -e
( while :; do sleep 6h; nginx -s reload || true; done ) &
