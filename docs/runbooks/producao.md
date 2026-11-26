# Produção: perfil `prod`, variáveis no GitHub e deploy

Tudo que a aplicação precisa em produção vem de **variáveis de ambiente**. A fonte única delas é o **ambiente `production` do GitHub**
(Settings → Environments → production): os **Secrets** guardam o que é segredo e as **Variables** o que é só configuração. O workflow
`Deploy` lê tudo de lá, confere (`deploy/render-env.sh`) e entrega ao servidor. Nada disso fica no repositório.

```
GitHub (Secrets + Variables)  ──►  workflow Deploy  ──►  .env  ──►  docker compose (db, api, web, certbot)  ──►  perfil "prod" do Spring
                                      │
                                      └─ constrói o JAR e o site, publica as imagens ARM64 no GitHub Container Registry (GHCR)
```

## 1. O que existe no repositório
| Arquivo | Para quê |
|---|---|
| `backend/src/main/resources/application-prod.yml` | O perfil `prod`: só referências `${VARIAVEL}`, nenhum valor. Faltou uma obrigatória, a aplicação **não sobe** e diz qual. |
| `backend/Dockerfile` | Imagem do backend (Java 25, ARM64, usuário sem privilégio, healthcheck). |
| `deploy/web/` | Imagem do Nginx com a landing, o painel e a página do cliente, mais a configuração (HTTPS, cabeçalhos, cache). |
| `deploy/docker-compose.prod.yml` | Postgres, backend, Nginx e renovação do certificado, numa máquina só. Só o Nginx publica portas (80 e 443). |
| `deploy/render-env.sh` | Monta o `.env` a partir das variáveis e **recusa** valor faltando, curto demais ou com cara errada. |
| `deploy/deploy.sh`, `deploy/init-tls.sh` | Rodam no servidor: atualizar a versão; emitir o primeiro certificado HTTPS. |
| `.github/workflows/ci.yml` | Testes do backend e do front a cada push e pull request. |
| `.github/workflows/deploy.yml` | Constrói e publica as imagens; se o servidor estiver configurado, atualiza. **Só manual.** |
| `tools/gen-prod-secrets.mjs` | Gera os segredos aleatórios (`make prod-secrets`). |
| `deploy/check-prod-profile.sh` | Confere o perfil `prod` no seu computador (`make prod-check`). |

## 2. Secrets (GitHub → Environments → production → Environment secrets)
`make prod-secrets` gera os nove primeiros em `.run/prod-secrets.env` (fora do git). **Guarde esse arquivo num gerenciador de senhas:** o GitHub
não mostra um Secret depois de salvo.

| Secret | O que é | Como obter |
|---|---|---|
| `POSTGRES_SUPERUSER_PASSWORD` | senha do usuário `postgres` do banco (só dentro da rede do Docker) | `make prod-secrets` |
| `TEMANDEI_DB_OWNER_PASSWORD` | senha do dono do schema (só as migrações usam) | `make prod-secrets` |
| `TEMANDEI_DB_APP_PASSWORD` | senha do papel da aplicação (sem privilégio, o RLS vale) | `make prod-secrets` |
| `TEMANDEI_DB_SYSTEM_PASSWORD` | senha do papel dos jobs (ignora o RLS) | `make prod-secrets` |
| `TEMANDEI_LINK_SECRET` | deriva o token dos links dos clientes. **Trocar invalida todos os links já enviados.** | `make prod-secrets` |
| `TEMANDEI_STORAGE_SIGNING_KEY` | assina as URLs de envio e download de arquivos | `make prod-secrets` |
| `TEMANDEI_TOTP_ENCRYPTION_KEY` | cifra o segredo do 2FA no banco. **Perder isto desliga o 2FA de todos.** | `make prod-secrets` |
| `TEMANDEI_OPERATOR_TOKEN` | token do painel do operador (`/operador`) | `make prod-secrets` |
| `TEMANDEI_ASAAS_WEBHOOK_TOKEN` | token que o Asaas manda no webhook (32+ caracteres) | `make prod-secrets`; cadastre o **mesmo** no Asaas |
| `TEMANDEI_ASAAS_API_KEY` | chave de API **de produção** (`$aact_prod_...`) | painel do Asaas (Integrações → Chaves de API) |
| `TEMANDEI_SMTP_USERNAME` / `TEMANDEI_SMTP_PASSWORD` | credencial SMTP do envio de e-mail (por exemplo as do SES) | serviço de e-mail |
| `TEMANDEI_GHCR_USER` / `TEMANDEI_GHCR_TOKEN` | usuário e token do GitHub **só de leitura de pacotes**, com os quais o servidor baixa as imagens | GitHub → Settings → Developer settings → Personal access tokens (classic) → `read:packages` |
| `TEMANDEI_MAIL_WEBHOOK_SECRET` | *(opcional)* segredo do retorno de e-mail devolvido/reclamação (SES); vazio = rota desligada. **Só letras e números, 24 ou mais** (vai dentro de uma URL; o `render-env.sh` confere) | `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"` |

## 3. Variables (GitHub → Environments → production → Environment variables)
| Variable | Obrigatória? | Exemplo / padrão |
|---|---|---|
| `TEMANDEI_DOMAIN` | sim | `temandei.com.br` (sem `https://`) |
| `TEMANDEI_CERTBOT_EMAIL` | sim | `contato@temandei.com.br` (aviso de expiração do Let's Encrypt) |
| `TEMANDEI_CONTACT_EMAIL` | não | Caixa humana: Reply-To dos e-mails da plataforma (conta, convite, cobrança, boas-vindas) e "Dúvidas? Escreva para" no rodapé deles. Padrão em produção: `contato@temandei.com.br` (a caixa da Umbler; entrar no webmail ao menos uma vez por mês, ADR 0036). |
| `TEMANDEI_SMTP_HOST` | sim | `email-smtp.sa-east-1.amazonaws.com` |
| `TEMANDEI_MAIL_FROM` | sim | `TeMandei <nao-responda@temandei.com.br>` |
| `TEMANDEI_MAIL_DOMAIN` | sim | `temandei.com.br` (o domínio verificado para envio) |
| `TEMANDEI_SMTP_PORT` | não | `587` |
| `TEMANDEI_PUBLIC_URL` | não | `https://<domínio>` (calculado) |
| `TEMANDEI_SIGNUP_REQUIRE_FOUNDER_CODE` | não | `true` (**cadastro fechado**); `false` abre para todos |
| `TEMANDEI_FOUNDER_CODES` | não | códigos separados por vírgula, **um por escritório** (`node tools/gen-prod-secrets.mjs --codigo-fundador 3`). É uma Variable de propósito: dá para ver e editar a lista de convites emitidos. |
| `TEMANDEI_TRIAL_DAYS` / `TEMANDEI_FOUNDER_TRIAL_DAYS` | não | `14` / `30` |
| `TEMANDEI_BILLING_LIMIT_USERS_AND_STORAGE` | não | `false` (padrão): os planos **não** limitam usuários nem armazenamento, só clientes ativos (ADR 0040). `true` volta a limitar. |
| `TEMANDEI_ASAAS_BASE_URL` | não | `https://api.asaas.com/v3` (produção) |
| `TEMANDEI_OPERATOR_EMAIL` | não | quem recebe o aviso de cada pessoa nova na lista de espera |
| `TEMANDEI_API_MEMORY` | não | `1100m` (limite do contêiner do backend; suba com a máquina) |
| `TEMANDEI_DB_POOL_SIZE` | não | `10` |
| `TEMANDEI_STORAGE_TYPE` | não | `local` (volume do disco, o padrão) ou `s3` (bucket de arquivos). Com `s3`, `TEMANDEI_STORAGE_BUCKET` é obrigatório. ADR 0037. |
| `TEMANDEI_STORAGE_BUCKET` | só com `s3` | `temandei-arquivos-079131596920` (o output `bucket_de_arquivos` do Terraform) |
| `DEPLOY_ENABLED` | não | `true` só quando o servidor existir (antes disso o Deploy só publica as imagens). **Crie como Variable do REPOSITÓRIO** (Settings → Secrets and variables → Actions → Variables), **não** do ambiente: a condição do job é avaliada antes de ele entrar no ambiente `production`, e lá as variáveis do ambiente chegam vazias (o job do servidor seria pulado mesmo com `true`). |
| `AWS_REGION`, `AWS_DEPLOY_ROLE_ARN`, `DEPLOY_INSTANCE_NAME` | só com o servidor | região, papel do GitHub na AWS e a etiqueta `Name` da máquina (padrão `temandei-prod`) |

`TEMANDEI_REGISTRY` e `TEMANDEI_TAG` (a versão) o próprio workflow calcula.

## 4. Passo a passo no GitHub
1. **Environment:** Settings → Environments → New environment → `production`. Em *Deployment branches* escolha só `main`. Recomendo marcar
   *Required reviewers* (você): todo deploy espera o seu "aprovar".
2. Crie os **Secrets** e as **Variables** das tabelas acima.
3. **Actions:** o CI roda sozinho. O **Deploy** é manual: Actions → Deploy → Run workflow (branch `main`, num commit com o CI verde).
4. **Pacotes:** a primeira publicação cria os pacotes `temandei-api` e `temandei-web` (privados) no GHCR. Eles ficam ligados ao repositório.
5. Para chamar um fundador novo: gere um código, acrescente à Variable `TEMANDEI_FOUNDER_CODES` e rode o Deploy de novo (reinicia o backend).

## 5. O que falta do lado da AWS (**ainda não feito**)
- Máquina com a etiqueta `Name=temandei-prod`, Docker + Compose, o agente do SSM e o perfil de acesso com: SSM core, leitura do parâmetro
  `/temandei/prod/env` e a chave KMS padrão. Sem porta 22 aberta.
- Provedor OIDC do GitHub e um papel `AWS_DEPLOY_ROLE_ARN` que só o repositório/ambiente `production` pode assumir, com permissão de
  `ssm:PutParameter` em `/temandei/prod/env`, `ssm:SendCommand` (documento `AWS-RunShellScript`, na máquina) e `ssm:GetCommandInvocation`/`ListCommandInvocations`.
- Depois, `DEPLOY_ENABLED=true`, o DNS apontando para a máquina e, uma vez só, `cd /opt/temandei/deploy && ./init-tls.sh` no servidor.

## 5b. E-mails devolvidos e reclamações (SES → SNS → backend)
O SES avisa quando um e-mail volta (bounce) ou é marcado como spam, e o backend marca o contato (e-mail inválido ou "recusou mensagens").
O SNS só chama um endereço https e **não manda cabeçalho personalizado**, então o segredo vai como usuário e senha dentro do endereço.
Atenção: o SNS só envia essas credenciais **depois de um `401` que desafia** (`WWW-Authenticate: Basic`); o backend responde assim. Sem o desafio,
o SNS insiste sem senha e a assinatura fica em *Pending confirmation* (no log do Nginx, a requisição do "Amazon Simple Notification Service Agent" aparece sem usuário).
Depois que o servidor estiver no ar com `TEMANDEI_MAIL_WEBHOOK_SECRET` preenchido:
1. Crie um tópico do SNS em `sa-east-1` e um *configuration set* do SES com um destino de eventos (Bounce e Complaint) para esse tópico.
2. Assine o tópico com o protocolo **HTTPS** e o endereço `https://sns:<SEGREDO>@temandei.com.br/api/webhooks/email` (o usuário `sns`
   é ignorado; vale a senha).
3. O SNS manda uma mensagem `SubscriptionConfirmation` e o backend a confirma sozinho, **só** se o link for https e do domínio
   `sns.<região>.amazonaws.com`. Em *Subscriptions* o estado muda de *Pending confirmation* para *Confirmed*.
4. Mande um e-mail de teste para `bounce@simulator.amazonses.com` (e `complaint@simulator.amazonses.com`) pelo configuration set e confira no
   log do backend a linha `Retorno de e-mail: BOUNCE_PERMANENT (1 endereco(s))`.

A assinatura digital das mensagens do SNS **não é conferida**: a autenticação é o segredo no endereço. Trocar o segredo exige assinar de
novo o tópico com o endereço novo.

## 6. Conferir antes de confiar
- `make prod-secrets` e `make prod-check` (precisa de `make up`) validam o perfil e o gerador no seu computador.
- O passo "Montar o .env" do Deploy falha **antes de tocar no servidor** se faltar um Secret ou algum valor estiver com cara errada
  (chave do Asaas de produção com endereço de sandbox, senhas do banco repetidas, chave do 2FA com tamanho errado...).
