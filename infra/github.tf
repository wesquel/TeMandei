# O workflow Deploy do GitHub entra na AWS SEM chave guardada (OIDC): o GitHub assina um "crachá" a cada execução, a AWS confere e entrega uma
# credencial temporária (1 hora). Aqui ficam: o cadastro da confiança no GitHub, o papel que o workflow assume e o que esse papel pode fazer.
# O papel só serve para o que o .github/workflows/deploy.yml faz: guardar o .env cifrado no SSM e mandar a máquina atualizar.
# Textos de name/description dos recursos da AWS ficam sem acento e sem apóstrofo: alguns campos da AWS recusam.

# Existe um só por conta. A AWS valida o certificado do GitHub pelas autoridades que ela já conhece (não precisa de thumbprint).
resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

# Quem pode assumir o papel: SÓ um job do repositório indicado rodando no ambiente indicado do GitHub (o job do deploy.yml declara
# "environment: production", e esse ambiente aceita só a branch main). Fork, outro repositório ou pull request não passam.
data "aws_iam_policy_document" "deploy_assume" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${var.repositorio_github}:environment:${var.ambiente_github}"]
    }
  }
}

resource "aws_iam_role" "deploy" {
  name                 = "temandei-prod-deploy"
  description          = "Papel que o workflow Deploy do GitHub assume por OIDC"
  assume_role_policy   = data.aws_iam_policy_document.deploy_assume.json
  max_session_duration = 3600
}

# O mínimo que o deploy.yml usa, e nada além disso.
data "aws_iam_policy_document" "deploy" {
  # aws ssm put-parameter --name /temandei/prod/env --type SecureString
  statement {
    sid       = "GuardarEnvDeProducao"
    actions   = ["ssm:PutParameter"]
    resources = ["arn:aws:ssm:${data.aws_region.atual.region}:${data.aws_caller_identity.atual.account_id}:parameter/temandei/prod/env"]
  }
  # cifrar o parâmetro com a chave padrão do SSM (só via SSM)
  statement {
    sid       = "CifrarViaSsm"
    actions   = ["kms:Encrypt", "kms:GenerateDataKey", "kms:DescribeKey"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["ssm.${data.aws_region.atual.region}.amazonaws.com"]
    }
  }
  # aws ssm send-command: só o documento que roda um script, e só na máquina com a etiqueta Name=temandei-prod
  statement {
    sid       = "UsarODocumentoDeScript"
    actions   = ["ssm:SendCommand"]
    resources = ["arn:aws:ssm:${data.aws_region.atual.region}::document/AWS-RunShellScript"]
  }
  statement {
    sid       = "SoNaMaquinaDeProducao"
    actions   = ["ssm:SendCommand"]
    resources = ["arn:aws:ec2:${data.aws_region.atual.region}:${data.aws_caller_identity.atual.account_id}:instance/*"]
    condition {
      test     = "StringEquals"
      variable = "ssm:resourceTag/Name"
      values   = ["temandei-prod"]
    }
  }
  # acompanhar o resultado do comando
  statement {
    sid       = "AcompanharOComando"
    actions   = ["ssm:GetCommandInvocation", "ssm:ListCommandInvocations"]
    resources = ["*"]
  }
}

resource "aws_iam_role_policy" "deploy" {
  name   = "deploy-de-producao"
  role   = aws_iam_role.deploy.id
  policy = data.aws_iam_policy_document.deploy.json
}
