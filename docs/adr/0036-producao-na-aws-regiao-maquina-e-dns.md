# 0036. Produção na AWS: região, máquina, banco e DNS

Status: aceita (a parte do DNS em 04/11/2026; o restante, decidido em 02 e 03/11/2026, estava só na memória do projeto)

## Contexto

O `PLANO_DESENVOLVIMENTO.md` descreve a Fase B com RDS, S3 e CloudFront. As decisões tomadas depois, para um piloto pequeno e um
orçamento de poucas dezenas de dólares por mês, são outras. Este ADR as registra no lugar certo; o ADR 0033 já diz que os arquivos
ficam num volume local e que S3, mais de uma instância e banco gerenciado são da fase seguinte.

## Decisão

- **Região `sa-east-1` (São Paulo)**, não os EUA. Guardar documentos contábeis de clientes fora do país é transferência internacional de
  dados (LGPD, art. 33, e a Resolução CD/ANPD 19/2024, que exige as cláusulas-padrão da ANPD nos contratos). Em São Paulo isso não se
  aplica e a resposta à pergunta "onde ficam os arquivos?" é simples. A diferença de custo para `us-east-2` é de uns US$ 15 por mês. SES e
  EC2 ficam na mesma região, e o pedido de saída do sandbox do SES é feito em `sa-east-1`.
- **Uma máquina só**: EC2 `t4g.medium` (ARM, 4 GB, uns US$ 48 por mês com disco e rede), com o compose de `deploy/`: Postgres, backend,
  Nginx e certbot. Reavaliar para `small` só se a memória mostrar folga depois de um mês.
- **Postgres na própria máquina, sem RDS.** Proteção: snapshot diário do disco (DLM, 7 dias), `pg_dump` noturno para um bucket S3 e
  **restauração ensaiada**. RDS entra quando houver clientes pagando e volume (custaria uns US$ 25 por mês a mais em São Paulo).
- **Arquivos dos clientes no volume local** (ADR 0033), cobertos pelo mesmo snapshot do disco.
- **Contas**: a de gerenciamento (`487037338826`) só guarda identidade e cobrança, sem workload; tudo roda na `temandei-prod`
  (`079131596920`). Acesso por IAM Identity Center com MFA, sessão de 8 horas, **sem chaves fixas** no computador.
- **Infraestrutura como código**: Terraform em `infra/`, com o estado num bucket privado, criptografado e versionado da conta de
  produção. Só se roda `terraform apply` depois de ler o `plan`.
- **DNS no Route 53** (zona pública de `temandei.com.br`). O domínio continua registrado onde está (Umbler); só os servidores de nome
  passam a apontar para a zona. Motivo: os registros do SES (DKIM, SPF, DMARC) e o do servidor nascem do mesmo código que cria esses
  recursos, sem digitação manual, e uma troca de IP não depende de alguém lembrar de editar um painel. Custo: US$ 0,50 por mês pela
  zona mais US$ 0,40 por milhão de consultas (tabela oficial de preços do Route 53). A zona antiga, na Umbler, só tinha os 2 registros
  padrão da Umbler (`@` do tipo A e `www` do tipo CNAME, provavelmente de uma página de estacionamento), sem MX nem caixa de e-mail,
  então não há nada a migrar nem o que derrubar. Os registros definitivos nascem no Route 53, e os da Umbler ficam ignorados depois
  da troca da delegação.

## Consequências

- O PLANO_DESENVOLVIMENTO.md (RDS, S3, CloudFront) fica como registro da ideia inicial; vale o que está aqui e no ADR 0033.
- Um disco só é um ponto único de falha. Por isso o `pg_dump` para o S3 e o ensaio de restauração são obrigatórios antes do primeiro
  piloto, e o RDS é o passo seguinte quando o volume justificar.
- A caixa de e-mail humana (`contato@`, com o alias `dmarc@`, criada na Umbler em 04/11/2026) precisa dos registros MX, SPF e
  autodiscover dela dentro da zona do Route 53 (`infra/mail.tf`). O SPF da raiz fica **só com a Umbler**; o SES usa um domínio de
  retorno próprio (`envio.temandei.com.br`) com o SPF dele, e o DMARC aceita o subdomínio (alinhamento relaxado), então não é preciso
  juntar os dois num registro. Só pode existir um SPF por nome.
- **Atualização (2026-11-23): a máquina passa a ser `t4g.small` (2 GB) com 1 GB de swap.** Em 08/11 ela foi reduzida pelo console para
  `t4g.micro` (1 GB, sem swap), fora do Terraform. Em 19/11 o kernel matou o Java por falta de memória duas vezes; o contêiner do backend
  ficou "Up (unhealthy)" sem processo dentro, então o Docker não o reiniciou, e o site e o cadastro ficaram fora do ar até 23/11 (o alarme
  `temandei-site-fora-do-ar` disparou em 19/11). Na `small` sobra cerca de 1 GB livre com tudo no ar. A `micro` não serve: o backend
  (limite de 1100 MB) e o Postgres não cabem juntos em 1 GB. Trocar o tipo só pelo Terraform (`tipo_instancia`), nunca pelo console.
- **Atualização (2026-11-09): resolvido.** A caixa `contato@temandei.com.br` na Umbler recebe e envia corretamente (confirmado pelo responsável). O DNS público
  confere com `infra/mail.tf`: MX nos quatro servidores da Umbler, SPF `include:spf.umbler.com`, DMARC `p=none` e o MX de `envio.` apontando para o SES.
- O DMARC começa em `p=none`, com relatórios para `dmarc@temandei.com.br`. A caixa grátis da Umbler é excluída após 30 dias sem
  atividade: entrar no webmail pelo menos uma vez por mês, ou os relatórios passam a voltar sem aviso.
- Pelo Route 53 passam também os 3 CNAMEs do DKIM do SES (um por identidade), então a verificação do domínio no SES só fecha depois que a
  delegação foi trocada na Umbler.
