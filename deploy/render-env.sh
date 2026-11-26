#!/bin/bash
# Monta o arquivo .env de producao a partir de VARIAVEIS DE AMBIENTE (no GitHub Actions elas vem dos Secrets e Variables do ambiente "production").
# Escreve KEY='valor' no arquivo dado (padrao: deploy/.env) e RECUSA terminar se faltar uma obrigatoria ou se algum valor estiver com cara errada,
# para o problema aparecer no workflow e nao no servidor. Nao imprime nenhum valor secreto.
#
# Uso:  deploy/render-env.sh [arquivo-de-saida]
# A lista abaixo e O catalogo: o que entra aqui entra em docs/runbooks/producao.md e no passo "Montar o .env" do workflow.
set -euo pipefail

SAIDA="${1:-$(dirname "$0")/.env}"
erros=()
: > "$SAIDA"
chmod 600 "$SAIDA"

# escreve KEY='valor'. Aspas simples porque o Compose interpreta "$" (a chave do Asaas comeca com $aact_) e porque assim nada vira comando.
grava() {
  local nome="$1" valor="$2"
  if [[ "$valor" == *"'"* || "$valor" == *$'\n'* || "$valor" == *$'\r'* ]]; then
    erros+=("$nome: o valor tem aspas simples ou quebra de linha")
    return
  fi
  printf "%s='%s'\n" "$nome" "$valor" >> "$SAIDA"
}

# obrigatoria: precisa existir e (opcionalmente) ter um tamanho minimo
exige() {
  local nome="$1" minimo="${2:-1}" valor="${!1:-}"
  if [[ -z "$valor" ]]; then erros+=("$nome: falta"); return; fi
  if (( ${#valor} < minimo )); then erros+=("$nome: curto demais (minimo $minimo caracteres)"); return; fi
  grava "$nome" "$valor"
}

# opcional, com padrao
padrao() {
  local nome="$1" valor="${!1:-$2}"
  grava "$nome" "$valor"
}

# ------------------------------------------------------------------------------------------------ segredos (GitHub: Secrets)
exige POSTGRES_SUPERUSER_PASSWORD 24
exige TEMANDEI_DB_OWNER_PASSWORD 24
exige TEMANDEI_DB_APP_PASSWORD 24
exige TEMANDEI_DB_SYSTEM_PASSWORD 24
exige TEMANDEI_LINK_SECRET 32
exige TEMANDEI_STORAGE_SIGNING_KEY 32
exige TEMANDEI_TOTP_ENCRYPTION_KEY 40          # 32 bytes em base64 (44 caracteres)
exige TEMANDEI_OPERATOR_TOKEN 32
exige TEMANDEI_ASAAS_API_KEY 20
exige TEMANDEI_ASAAS_WEBHOOK_TOKEN 32
exige TEMANDEI_SMTP_USERNAME
exige TEMANDEI_SMTP_PASSWORD
exige TEMANDEI_GHCR_USER                       # quem le as imagens no GitHub Container Registry (o servidor faz login com isto)
exige TEMANDEI_GHCR_TOKEN 20
[[ -n "${TEMANDEI_MAIL_WEBHOOK_SECRET:-}" ]] && grava TEMANDEI_MAIL_WEBHOOK_SECRET "$TEMANDEI_MAIL_WEBHOOK_SECRET"

# ------------------------------------------------------------------------------------------- configuracao (GitHub: Variables)
exige TEMANDEI_DOMAIN                          # temandei.com.br (sem https:// e sem barra)
exige TEMANDEI_CERTBOT_EMAIL                   # aviso de expiracao do Let's Encrypt
exige TEMANDEI_REGISTRY                        # ghcr.io/<dono-em-minusculas> (o workflow calcula)
exige TEMANDEI_SMTP_HOST
exige TEMANDEI_MAIL_FROM                       # "TeMandei <nao-responda@temandei.com.br>"
exige TEMANDEI_MAIL_DOMAIN                     # dominio de envio verificado (temandei.com.br)
grava TEMANDEI_PUBLIC_URL "${TEMANDEI_PUBLIC_URL:-https://${TEMANDEI_DOMAIN:-}}"
padrao TEMANDEI_SMTP_PORT 587
padrao TEMANDEI_OPERATOR_EMAIL ""
padrao TEMANDEI_SIGNUP_REQUIRE_FOUNDER_CODE true
padrao TEMANDEI_FOUNDER_CODES ""
padrao TEMANDEI_TRIAL_DAYS 14
padrao TEMANDEI_BILLING_LIMIT_USERS_AND_STORAGE false
padrao TEMANDEI_FOUNDER_TRIAL_DAYS 30
padrao TEMANDEI_ASAAS_BASE_URL "https://api.asaas.com/v3"
padrao TEMANDEI_API_MEMORY 1100m
padrao TEMANDEI_DB_POOL_SIZE 10
padrao TEMANDEI_STORAGE_TYPE local              # local (volume do disco) ou s3 (bucket de arquivos dos clientes)
padrao TEMANDEI_STORAGE_BUCKET ""               # obrigatorio com TEMANDEI_STORAGE_TYPE=s3 (temandei-arquivos-<conta>)
padrao TEMANDEI_TAG latest

# ----------------------------------------------------------------------------------------------------- conferencias de formato
dominio="${TEMANDEI_DOMAIN:-}"
if [[ -n "$dominio" && ! "$dominio" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$ ]]; then erros+=("TEMANDEI_DOMAIN: use so o nome do site, por exemplo temandei.com.br"); fi
chave="${TEMANDEI_ASAAS_API_KEY:-}"
base="${TEMANDEI_ASAAS_BASE_URL:-https://api.asaas.com/v3}"
if [[ -n "$chave" ]]; then
  if [[ "$chave" == '$aact_prod_'* && "$base" == *sandbox* ]]; then erros+=("TEMANDEI_ASAAS_API_KEY e de producao mas TEMANDEI_ASAAS_BASE_URL e do sandbox"); fi
  if [[ "$chave" == '$aact_hmlg_'* && "$base" != *sandbox* ]]; then erros+=("TEMANDEI_ASAAS_API_KEY e do sandbox mas TEMANDEI_ASAAS_BASE_URL e de producao"); fi
  if [[ "$chave" != '$aact_'* ]]; then erros+=("TEMANDEI_ASAAS_API_KEY nao comeca com \$aact_"); fi
fi
# o segredo do retorno de e-mail vai DENTRO do endereco que se cadastra no SNS (https://sns:SEGREDO@dominio/...): so letras e numeros
webhook="${TEMANDEI_MAIL_WEBHOOK_SECRET:-}"
if [[ -n "$webhook" && ! "$webhook" =~ ^[A-Za-z0-9]{24,}$ ]]; then erros+=("TEMANDEI_MAIL_WEBHOOK_SECRET: use so letras e numeros, com 24 ou mais caracteres (ele vai dentro de uma URL)"); fi
totp="${TEMANDEI_TOTP_ENCRYPTION_KEY:-}"
if [[ -n "$totp" ]] && [[ "$(printf '%s' "$totp" | base64 -d 2>/dev/null | wc -c)" -ne 32 ]]; then erros+=("TEMANDEI_TOTP_ENCRYPTION_KEY: precisa ser 32 bytes em base64"); fi
if [[ "${TEMANDEI_SIGNUP_REQUIRE_FOUNDER_CODE:-true}" != "true" && "${TEMANDEI_SIGNUP_REQUIRE_FOUNDER_CODE:-true}" != "false" ]]; then erros+=("TEMANDEI_SIGNUP_REQUIRE_FOUNDER_CODE: use true ou false"); fi
armazenamento="${TEMANDEI_STORAGE_TYPE:-local}"
if [[ "$armazenamento" != "local" && "$armazenamento" != "s3" ]]; then erros+=("TEMANDEI_STORAGE_TYPE: use local ou s3"); fi
if [[ "$armazenamento" == "s3" && ! "${TEMANDEI_STORAGE_BUCKET:-}" =~ ^[a-z0-9][a-z0-9.-]{2,62}$ ]]; then erros+=("TEMANDEI_STORAGE_BUCKET: com TEMANDEI_STORAGE_TYPE=s3, informe o nome do bucket (por exemplo temandei-arquivos-079131596920)"); fi
# senhas do banco iguais entre si seriam um erro de colagem: os papeis existem justamente para ter senhas diferentes
if [[ -n "${TEMANDEI_DB_OWNER_PASSWORD:-}" && ( "${TEMANDEI_DB_OWNER_PASSWORD}" == "${TEMANDEI_DB_APP_PASSWORD:-}" || "${TEMANDEI_DB_APP_PASSWORD:-x}" == "${TEMANDEI_DB_SYSTEM_PASSWORD:-y}" ) ]]; then
  erros+=("as senhas do dono, da aplicacao e do sistema do banco precisam ser DIFERENTES")
fi

if (( ${#erros[@]} > 0 )); then
  rm -f "$SAIDA"
  echo "Nao foi possivel montar o .env:" >&2
  printf '  - %s\n' "${erros[@]}" >&2
  exit 1
fi
echo "Arquivo $SAIDA montado: $(grep -c . "$SAIDA") variaveis (valores nao exibidos)."
