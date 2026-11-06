# A máquina de produção (ADR 0033 e 0036): um EC2 em São Paulo com tudo dentro (Nginx, backend, Postgres) e IP fixo.
# Sem porta 22: o acesso é pelo SSM (Session Manager) e o deploy chega pelo SSM (workflow Deploy). Sem chave SSH em lugar nenhum.
# Textos de name/description dos recursos da AWS ficam sem acento: alguns campos da AWS recusam.

data "aws_caller_identity" "atual" {}

# ------------------------------------------------------------------------------------------------------------------ rede
# A VPC padrão da conta já tem sub-redes públicas. Uma rede própria só se justifica quando houver mais de uma máquina.
data "aws_vpc" "padrao" {
  default = true
}

data "aws_subnet" "servidor" {
  vpc_id            = data.aws_vpc.padrao.id
  availability_zone = var.zona_de_disponibilidade
  default_for_az    = true
}

resource "aws_security_group" "servidor" {
  name        = "temandei-prod-web"
  description = "Site do TeMandei: so HTTP e HTTPS de entrada, sem SSH"
  vpc_id      = data.aws_vpc.padrao.id

  tags = { Name = "temandei-prod-web" }
}

resource "aws_vpc_security_group_ingress_rule" "http" {
  security_group_id = aws_security_group.servidor.id
  description       = "HTTP (desafio do Lets Encrypt e redirecionamento para HTTPS)"
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_vpc_security_group_ingress_rule" "https" {
  security_group_id = aws_security_group.servidor.id
  description       = "HTTPS"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  cidr_ipv4         = "0.0.0.0/0"
}

# Saída livre: a máquina baixa imagens (GHCR), fala com o Asaas, o SES, o SSM e o Let's Encrypt.
resource "aws_vpc_security_group_egress_rule" "tudo" {
  security_group_id = aws_security_group.servidor.id
  description       = "Saida livre"
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}

# ------------------------------------------------------------------------------------------------------ permissões da máquina
data "aws_iam_policy_document" "ec2_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "servidor" {
  name               = "temandei-prod-servidor"
  description        = "Papel da maquina de producao do TeMandei"
  assume_role_policy = data.aws_iam_policy_document.ec2_assume.json
}

# Deixa o agente do SSM registrar a máquina e receber comandos (Session Manager e o deploy).
resource "aws_iam_role_policy_attachment" "ssm" {
  role       = aws_iam_role.servidor.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

# O deploy guarda o .env cifrado em /temandei/prod/env e o servidor o lê de lá. Só esse parâmetro, e só descriptografar via SSM.
data "aws_iam_policy_document" "ler_env" {
  statement {
    sid       = "LerEnvDeProducao"
    actions   = ["ssm:GetParameter"]
    resources = ["arn:aws:ssm:${data.aws_region.atual.region}:${data.aws_caller_identity.atual.account_id}:parameter/temandei/prod/env"]
  }
  statement {
    sid       = "DescriptografarViaSsm"
    actions   = ["kms:Decrypt"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["ssm.${data.aws_region.atual.region}.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "ler_env" {
  name   = "ler-env-de-producao"
  role   = aws_iam_role.servidor.id
  policy = data.aws_iam_policy_document.ler_env.json
}

resource "aws_iam_instance_profile" "servidor" {
  name = "temandei-prod-servidor"
  role = aws_iam_role.servidor.name
}

# ---------------------------------------------------------------------------------------------------------------- máquina
# Ubuntu 24.04 LTS ARM64, imagem oficial da Canonical (o agente do SSM já vem; a AWS CLI e o Docker o servidor-inicial.sh instala).
# O Parameter Store público da Canonical sempre aponta para a versão mais recente da imagem.
data "aws_ssm_parameter" "ami" {
  name = "/aws/service/canonical/ubuntu/server/24.04/stable/current/arm64/hvm/ebs-gp3/ami-id"
}

resource "aws_instance" "servidor" {
  ami                    = data.aws_ssm_parameter.ami.value
  instance_type          = var.tipo_instancia
  subnet_id              = data.aws_subnet.servidor.id
  vpc_security_group_ids = [aws_security_group.servidor.id]
  iam_instance_profile   = aws_iam_instance_profile.servidor.name
  user_data              = file("${path.module}/servidor-inicial.sh")

  # Protege contra encerrar a máquina (e o banco que mora nela) por engano no console.
  disable_api_termination = true

  metadata_options {
    http_tokens = "required" # IMDSv2 (o pedido do token é um PUT, que um SSRF comum não consegue fazer)
    # 2: o backend roda num contêiner e precisa das credenciais do papel da máquina para assinar URLs do S3 e ler os arquivos, SEM chave fixa. Com 1, o
    # contêiner não alcançava o serviço de metadados. O custo é que qualquer contêiner passa a alcançá-lo; por isso o papel só enxerga o que está neste arquivo.
    http_put_response_hop_limit = 2
    http_endpoint               = "enabled"
  }

  root_block_device {
    volume_type = "gp3"
    volume_size = var.tamanho_disco_gb
    encrypted   = true
    tags = {
      Name   = "temandei-prod"
      backup = "diario" # a política de snapshots (próximo passo) escolhe os discos por esta etiqueta
    }
  }

  # O workflow Deploy acha a máquina por esta etiqueta (variável DEPLOY_INSTANCE_NAME, padrão temandei-prod).
  tags = { Name = "temandei-prod" }

  # Sem isto, cada AMI nova do Ubuntu e cada ajuste no script inicial tentariam RECRIAR a máquina (e apagar o banco).
  # Atualizar o sistema operacional é feito por dentro (apt e unattended-upgrades), não trocando a máquina.
  # Para recriar de propósito: terraform apply -replace=aws_instance.servidor
  lifecycle {
    ignore_changes = [ami, user_data]
  }
}

resource "aws_eip" "servidor" {
  domain   = "vpc"
  instance = aws_instance.servidor.id

  tags = { Name = "temandei-prod" }
}

# ------------------------------------------------------------------------------------------------------------------ DNS
resource "aws_route53_record" "raiz" {
  zone_id = aws_route53_zone.principal.zone_id
  name    = var.dominio
  type    = "A"
  ttl     = 300
  records = [aws_eip.servidor.public_ip]
}

resource "aws_route53_record" "www" {
  zone_id = aws_route53_zone.principal.zone_id
  name    = "www.${var.dominio}"
  type    = "A"
  ttl     = 300
  records = [aws_eip.servidor.public_ip]
}
