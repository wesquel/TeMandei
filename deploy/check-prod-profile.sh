#!/bin/bash
# Confere o perfil de PRODUCAO sem sair do seu computador: sobe o JAR com SPRING_PROFILES_ACTIVE=prod na porta 18080 contra o Postgres de
# desenvolvimento (`make up`) e verifica que (1) faltando um segredo a aplicacao RECUSA subir, (2) chave de producao com endereco de sandbox
# tambem, e (3) com tudo certo ela sobe fechada, so com `health` exposto e cookie de sessao Secure. Nao toca em nada do que esta rodando na 8080.
# Uso: make prod-check     (precisa de `make up` e do JAR: mvn -f backend/pom.xml -DskipTests package)
cd "$(dirname "$0")/../backend" || exit 1
JAR=$(ls target/temandei-backend-*.jar 2>/dev/null | head -n1)
[ -n "$JAR" ] || { echo "Falta o JAR: mvn -f backend/pom.xml -DskipTests package" >&2; exit 1; }
PORTA=18080
LOG="$(mktemp)"

base() {
  export SPRING_PROFILES_ACTIVE=prod SERVER_PORT=$PORTA
  export TEMANDEI_DB_URL="jdbc:postgresql://localhost:5432/temandei"
  export TEMANDEI_DB_APP_PASSWORD="app_dev" TEMANDEI_DB_OWNER_PASSWORD="owner_dev" TEMANDEI_DB_SYSTEM_PASSWORD="system_dev"
  export TEMANDEI_LINK_SECRET="segredo-de-teste-do-perfil-prod-0123456789-abcdef"
  export TEMANDEI_STORAGE_SIGNING_KEY="chave-de-teste-do-perfil-prod-0123456789-abcdef"
  export TEMANDEI_TOTP_ENCRYPTION_KEY="$(head -c 32 /dev/urandom | base64)"
  export TEMANDEI_OPERATOR_TOKEN="token-de-teste-do-operador-do-perfil-prod-0123"
  export TEMANDEI_ASAAS_API_KEY='$aact_prod_chave-de-teste-do-perfil-prod-0000'
  export TEMANDEI_ASAAS_WEBHOOK_TOKEN="token-de-teste-do-webhook-do-perfil-prod-0123456789"
  export TEMANDEI_SMTP_HOST="localhost" TEMANDEI_SMTP_PORT="1025" TEMANDEI_SMTP_USERNAME="x" TEMANDEI_SMTP_PASSWORD="y"
  export TEMANDEI_MAIL_FROM="TeMandei <nao-responda@temandei.com.br>" TEMANDEI_MAIL_DOMAIN="temandei.com.br"
  export TEMANDEI_PUBLIC_URL="https://temandei.com.br" TEMANDEI_STORAGE_ROOT="./data/prodtest"
  unset TEMANDEI_FOUNDER_CODES TEMANDEI_SIGNUP_REQUIRE_FOUNDER_CODE TEMANDEI_ASAAS_BASE_URL
}
falhou=0
confere() { if [ "$2" = "ok" ]; then echo "OK    $1"; else echo "FALHA $1"; falhou=1; fi; }

if ! (echo > /dev/tcp/localhost/5432) 2>/dev/null; then
  echo "O Postgres de desenvolvimento nao responde em localhost:5432. Rode: make up" >&2
  exit 1
fi

# 1 e 2: precisam recusar subir. Saida esperada: "APPLICATION FAILED TO START" ou a mensagem da excecao.
( base; unset TEMANDEI_TOTP_ENCRYPTION_KEY; timeout 90 java -jar "$JAR" > "$LOG" 2>&1 )
grep -aq "Started TeMandei" "$LOG" && r=erro || r=ok
confere "sem TEMANDEI_TOTP_ENCRYPTION_KEY a aplicacao nao sobe" $r
grep -aoE "Could not resolve placeholder '[A-Z_]+'|totp-encryption-key[^.]*" "$LOG" | head -1 | sed 's/^/      motivo: /'

( base; export TEMANDEI_ASAAS_BASE_URL="https://api-sandbox.asaas.com/v3"; timeout 90 java -jar "$JAR" > "$LOG" 2>&1 )
grep -aq "Started TeMandei" "$LOG" && r=erro || r=ok
confere "chave de producao com endereco do sandbox: a aplicacao nao sobe" $r
grep -aoE "ambientes diferentes" "$LOG" | head -1 | sed 's/^/      motivo: /'

# 3: tudo certo
( base; java -jar "$JAR" > "$LOG" 2>&1 & echo $! > "$LOG.pid" )
for i in $(seq 1 40); do sleep 3; grep -aq "Started TeMandei\|APPLICATION FAILED" "$LOG" && break; done
grep -aq "Started TeMandei" "$LOG" && r=ok || r=erro
confere "com todas as variaveis a aplicacao sobe com o perfil prod" $r
if [ "$r" = ok ]; then
  curl -s "http://localhost:$PORTA/actuator/health" | grep -q '"UP"' && r=ok || r=erro
  confere "/actuator/health responde UP" $r
  [ "$(curl -s "http://localhost:$PORTA/api/public/cadastro")" = '{"exigeCodigoFundador":true}' ] && r=ok || r=erro
  confere "o cadastro nasce FECHADO (so com codigo de fundador)" $r
  [ "$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORTA/actuator/env")" != "200" ] && r=ok || r=erro
  confere "o actuator nao expoe /env" $r
  curl -s -i -X POST "http://localhost:$PORTA/api/auth/login" -H 'Content-Type: application/json' -H 'X-Forwarded-Proto: https' \
       -d '{"email":"a@b.com","senha":"x"}' | grep -ai "^set-cookie" | grep -aiq "secure" && r=ok || r=erro
  confere "o cookie de sessao sai com o atributo Secure" $r
else
  grep -aE "Description|Reason|Caused by" "$LOG" | head -3 | sed 's/^/      /'
fi
PID=$(cat "$LOG.pid" 2>/dev/null)
[ -n "$PID" ] && kill "$PID" 2>/dev/null
node ../tools/free-port.mjs $PORTA >/dev/null 2>&1
rm -f "$LOG" "$LOG.pid"
exit $falhou
