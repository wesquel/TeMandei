# infra: a AWS do TeMandei em Terraform

Tudo o que existe na conta de **produção** (`temandei-prod`, `079131596920`, região `sa-east-1`) deve estar descrito aqui. O que se cria
no console à mão não tem histórico e não se reproduz. As decisões estão no ADR 0036.

## O que existe hoje neste diretório

| Arquivo | O que é |
|---|---|
| `versions.tf` | Versões, o estado remoto (bucket `temandei-tfstate-079131596920`) e o provedor, que **recusa rodar fora da conta de produção** |
| `variables.tf` | O domínio (`temandei.com.br`) |
| `dns.tf` | A zona pública do domínio no Route 53 (só a zona; os registros chegam com cada recurso) |
| `outputs.tf` | Os 4 servidores de nome e o id da zona |
| `mail.tf` | E-mail humano na Umbler (MX, autodiscover, SPF) e o DMARC em modo de observação |
| `ses.tf` | A identidade do domínio no SES com DKIM, o domínio de retorno `envio.<dominio>` e os registros dele |
| `servidor.tf` | A máquina (EC2 t4g.small ARM com 1 GB de swap com Ubuntu 24.04 LTS, disco gp3 cifrado, IP fixo), o firewall (só 80 e 443), o papel dela (SSM + leitura de `/temandei/prod/env`) e os registros A do domínio |
| `servidor-inicial.sh` | Roda uma vez quando a máquina liga pela primeira vez: instala Docker, Compose e a AWS CLI e cria `/opt/temandei` |

| `github.tf` | O acesso do workflow Deploy à AWS sem chave guardada (OIDC): o provedor do GitHub e o papel `temandei-prod-deploy`, que só o repositório e o ambiente `production` assumem |

| `ses-envio.tf` | O usuário do IAM `temandei-prod-ses-smtp`, que só pode enviar e-mail (`ses:SendRawEmail`) pelo domínio verificado. A chave dele **não** é criada aqui |

| `ses-eventos.tf` | O *configuration set* `temandei-prod` (padrão da identidade), o tópico do SNS `temandei-prod-ses-eventos` e o destino de eventos Bounce e Complaint. A **assinatura** do tópico não fica aqui (leva o segredo) |

| `backup.tf` | O bucket `temandei-backups-<conta>` (privado, versionado, SSE-S3, expiração de 35 dias), as permissões da máquina nele (grava e lê, **não apaga dumps**) e a política de snapshots diários do disco (DLM, 7 dias, 02:00 em Brasília) |

| `alarmes.tf` | Site fora do ar (health check do Route 53 em HTTP `/healthz` + alarme em us-east-1) e bounce e reclamação altos do SES, com aviso por e-mail via SNS (um tópico em sa-east-1 e outro em us-east-1). **Sem** alarmes de backup, disco e memória (de propósito) |

Ainda **não** existe: o tratamento de bounces, backup, alarmes. Entram nos próximos passos (`docs/runbooks/producao.md`, seção 5).

Sobre a máquina: o Terraform **ignora** mudanças em `ami` e `user_data` de propósito (senão cada AMI nova recriaria a máquina e apagaria o banco);
o sistema se atualiza por dentro. `disable_api_termination = true` impede encerrá-la por engano; para destruir de propósito, mude para `false` e aplique antes.

## Como rodar (PowerShell)

```powershell
aws sso login --profile temandei-prod          # a sessão dura 8 h; pede o MFA
$env:AWS_PROFILE = "temandei-prod"             # vale só para esta janela do terminal
cd infra
terraform init                                 # uma vez: baixa o provedor e liga o estado remoto
terraform plan                                 # só mostra o que mudaria, não altera nada
terraform apply                                # mostra o plano de novo e só segue se você digitar "yes"
```

Regras de convivência:
- **Sempre leia o `plan` antes do `apply`.** Procure por `destroy` e por `replace`; nada deve ser apagado sem você ter pedido.
- O perfil vem da variável `AWS_PROFILE`, não do código, para o repositório não depender da sua máquina.
- Não existe `terraform.tfvars` com segredo: nada aqui precisa de senha ou chave. O que for segredo vai para o GitHub (Secrets) ou para o
  SSM Parameter Store, nunca para estes arquivos.
- Conferir os arquivos sem tocar na AWS: `terraform init -backend=false` e depois `terraform validate` e `terraform fmt -check`.

## Credencial de envio do SES (SMTP)

Depois do `apply` que cria o usuário `temandei-prod-ses-smtp`:

1. Console da AWS (conta `temandei-prod`) → **IAM → Usuários → temandei-prod-ses-smtp → Credenciais de segurança → Criar chave de acesso**.
   Caso de uso: *Aplicativo executado fora da AWS*. A **chave secreta aparece uma única vez**.
2. Converta a chave secreta na senha SMTP (só no seu computador, sem enviar nada):
   ```powershell
   $env:SES_SECRET_ACCESS_KEY = "<a chave secreta>"
   node tools/ses-smtp-password.mjs sa-east-1
   Remove-Item Env:SES_SECRET_ACCESS_KEY
   ```
3. No GitHub (ambiente `production`, Secrets): `TEMANDEI_SMTP_USERNAME` = o **ID da chave de acesso** (começa com `AKIA`) e
   `TEMANDEI_SMTP_PASSWORD` = a senha que o script imprimiu (44 caracteres, começa com `B`). A chave secreta crua **não** vai para o GitHub.
4. Guarde a chave secreta num gerenciador de senhas e **troque a chave a cada 6 meses** (crie a nova, refaça os passos, apague a antiga).

## Ligar os avisos de bounce (assinatura do tópico)

A assinatura é o único pedaço feito à mão, porque o endereço dela carrega o segredo do webhook (`https://sns:SEGREDO@dominio/...`) e o segredo
**não pode** ir para o arquivo de estado. Ordem:

1. `terraform apply` (cria o tópico, o *configuration set* e o destino de eventos).
2. Gere o segredo (só letras e números, 24 ou mais) e guarde no gerenciador de senhas:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
   ```
3. GitHub, ambiente `production`, **Secret** `TEMANDEI_MAIL_WEBHOOK_SECRET` com esse valor, e rode o **Deploy** de novo (o backend precisa subir com o
   segredo antes da assinatura: sem ele a rota fica desligada e o SNS recebe 404).
4. Assine o tópico (a primeira linha impede o PowerShell de gravar o segredo no histórico):
   ```powershell
   Set-PSReadLineOption -HistorySaveStyle SaveNothing
   $env:AWS_PROFILE = "temandei-prod"
   $segredo = Read-Host "Segredo do webhook"
   aws sns subscribe --region sa-east-1 --protocol https `
     --topic-arn (terraform output -raw topico_de_eventos_do_ses) `
     --notification-endpoint "https://sns:$segredo@temandei.com.br/api/webhooks/email"
   Remove-Variable segredo
   ```
   O backend confirma a assinatura sozinho. Confira: `aws sns list-subscriptions-by-topic --region sa-east-1 --topic-arn <arn>` deve mostrar uma
   assinatura com `SubscriptionArn` de verdade (e não `PendingConfirmation`).
5. Teste com o simulador do SES (funciona até no sandbox) e procure no log do backend `Retorno de e-mail: BOUNCE_PERMANENT`:
   ```powershell
   aws sesv2 send-email --region sa-east-1 --from-email-address nao-responda@temandei.com.br `
     --destination ToAddresses=bounce@simulator.amazonses.com `
     --content "Simple={Subject={Data=teste},Body={Text={Data=teste}}}"
   ```

## Alarmes

O e-mail que recebe os avisos **não está no repositório**. Crie UMA vez o arquivo `infra/terraform.tfvars` (o `.gitignore` o ignora; o Terraform o lê
sozinho em todo `plan` e `apply`, sem depender da janela do PowerShell):

```powershell
cd infra
Set-Content terraform.tfvars 'email_dos_alarmes = "voce@exemplo.com"'
terraform plan        # sem esse arquivo (ou com outro e-mail) o plan pergunta o valor ou TROCA as assinaturas
terraform apply
```

Se o Terraform **perguntar** `var.email_dos_alarmes`, pare: o arquivo não está sendo lido (confira se está em `infra/` e se o nome é exatamente `terraform.tfvars`).
Nunca responda `yes` a essa pergunta: ela quer um e-mail, não uma confirmação.

Depois do `apply` chegam **dois e-mails** de confirmação da AWS (um por região, assunto "AWS Notification - Subscription Confirmation"). **Clique em
"Confirm subscription" nos dois**: sem o clique, nenhum alarme chega. Confira com
`aws sns list-subscriptions-by-topic --region sa-east-1 --topic-arn <arn>` (e `--region us-east-1` para o outro): o `SubscriptionArn` deve ser um ARN, não `PendingConfirmation`.
Os alarmes nascem em `INSUFFICIENT_DATA` e passam a `OK` em alguns minutos; o do SES só tem dado quando houver envios.

## Depois do primeiro `apply` (DNS)

1. `terraform output servidores_de_nome` mostra 4 endereços como `ns-123.awsdns-45.org`.
2. No lugar onde o domínio está registrado (hoje, a Umbler), troque os servidores de nome pelos 4 endereços.
3. A propagação leva de minutos a algumas horas. Confira com `nslookup -type=NS temandei.com.br`.
4. Só depois disso os registros do SES e do servidor passam a valer.

A zona tem `prevent_destroy`: recriá-la mudaria os 4 endereços e derrubaria o domínio até repetir o passo 2.
