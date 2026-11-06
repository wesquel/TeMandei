# A credencial com que o backend envia e-mail pelo SES (SMTP). É um usuário do IAM que SÓ pode enviar mensagens pelo domínio verificado:
# não lê, não apaga, não entra no console. A chave de acesso NÃO é criada aqui: o segredo iria parar no arquivo de estado. Você a cria
# uma vez no console e a converte em senha SMTP com tools/ses-smtp-password.mjs (passo a passo em infra/README.md).
# Textos de name/description dos recursos da AWS ficam sem acento e sem apóstrofo: alguns campos da AWS recusam.

resource "aws_iam_user" "ses_smtp" {
  name = "temandei-prod-ses-smtp"
}

data "aws_iam_policy_document" "ses_envio" {
  statement {
    sid     = "EnviarPeloDominio"
    actions = ["ses:SendRawEmail"] # é a ação que a interface SMTP do SES usa
    # identity/*: no SANDBOX o SES exige permissão também sobre a identidade de cada DESTINATÁRIO verificado (554 "not authorized ... on resource
    # identity/fulano@gmail.com"). Em produção os destinatários deixam de ser identidades e só a do domínio é consultada. A conta só tem
    # identidades nossas; quem limita o REMETENTE é a condição abaixo.
    resources = [
      "arn:aws:ses:${data.aws_region.atual.region}:${data.aws_caller_identity.atual.account_id}:identity/*",
      "arn:aws:ses:${data.aws_region.atual.region}:${data.aws_caller_identity.atual.account_id}:configuration-set/*",
    ]
    # Só pode enviar como alguém do nosso domínio (a chave vazada não serve para falsificar outro remetente).
    condition {
      test     = "StringLike"
      variable = "ses:FromAddress"
      values   = ["*@${var.dominio}"]
    }
  }
}

resource "aws_iam_user_policy" "ses_envio" {
  name   = "enviar-email-pelo-dominio"
  user   = aws_iam_user.ses_smtp.name
  policy = data.aws_iam_policy_document.ses_envio.json
}
