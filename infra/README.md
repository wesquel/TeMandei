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
| `servidor.tf` | A máquina (EC2 t4g.medium ARM com Ubuntu 24.04 LTS, disco gp3 cifrado, IP fixo), o firewall (só 80 e 443), o papel dela (SSM + leitura de `/temandei/prod/env`) e os registros A do domínio |
| `servidor-inicial.sh` | Roda uma vez quando a máquina liga pela primeira vez: instala Docker, Compose e a AWS CLI e cria `/opt/temandei` |

| `github.tf` | O acesso do workflow Deploy à AWS sem chave guardada (OIDC): o provedor do GitHub e o papel `temandei-prod-deploy`, que só o repositório e o ambiente `production` assumem |

Ainda **não** existe: o envio por SMTP, o tratamento de bounces, backup, alarmes. Entram nos próximos passos (`docs/runbooks/producao.md`, seção 5).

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

## Depois do primeiro `apply` (DNS)

1. `terraform output servidores_de_nome` mostra 4 endereços como `ns-123.awsdns-45.org`.
2. No lugar onde o domínio está registrado (hoje, a Umbler), troque os servidores de nome pelos 4 endereços.
3. A propagação leva de minutos a algumas horas. Confira com `nslookup -type=NS temandei.com.br`.
4. Só depois disso os registros do SES e do servidor passam a valer.

A zona tem `prevent_destroy`: recriá-la mudaria os 4 endereços e derrubaria o domínio até repetir o passo 2.
