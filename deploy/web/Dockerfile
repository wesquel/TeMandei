# Imagem do Nginx de producao com TUDO que e estatico: a landing, o painel e a pagina do cliente (/r/). O contexto e a RAIZ do repositorio e as
# pastas dist/ ja precisam existir (o workflow de deploy as gera antes): landing/dist, frontend/dist/office-app/browser, frontend/dist/client-page/browser.
FROM nginx:1.27-alpine

COPY landing/dist /srv/landing
COPY frontend/dist/office-app/browser /srv/panel
COPY frontend/dist/client-page/browser /srv/client/r
COPY deploy/web/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY deploy/web/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --chmod=755 deploy/web/40-recarregar-certificado.sh /docker-entrypoint.d/40-recarregar-certificado.sh

# A imagem oficial troca ${TEMANDEI_DOMAIN} (e so as variaveis definidas) ao subir; o resto do arquivo ($uri, $host...) fica como esta.
ENV TEMANDEI_DOMAIN=localhost
EXPOSE 80 443
