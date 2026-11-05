# Bounces (e-mail devolvido) e reclamações (marcou como spam): SES -> SNS -> o webhook do backend (POST /api/webhooks/email), que marca o contato.
# Sem isto o sistema continuaria mandando para endereços que não existem, e a reputação do domínio no SES cairia (e a conta pode ser suspensa).
# A assinatura HTTPS do tópico NÃO fica aqui: o endereço dela leva o segredo do webhook (https://sns:SEGREDO@dominio/...), e o segredo não pode
# ir para o arquivo de estado. Ela se cria com um comando (infra/README.md, "Ligar os avisos de bounce").
# Textos de name/description dos recursos da AWS ficam sem acento e sem apóstrofo: alguns campos da AWS recusam.

# O "conjunto de configuração": tudo que sai pelo domínio passa por ele (é o padrão da identidade, em ses.tf) e os eventos dele vão para o SNS.
resource "aws_sesv2_configuration_set" "producao" {
  configuration_set_name = "temandei-prod"

  sending_options {
    sending_enabled = true
  }

  reputation_options {
    reputation_metrics_enabled = true # taxas de bounce e reclamação no CloudWatch
  }

  # Endereço que devolveu ou reclamou entra na lista de supressão do SES: ele próprio deixa de entregar para ele (segunda rede de proteção).
  suppression_options {
    suppressed_reasons = ["BOUNCE", "COMPLAINT"]
  }
}

resource "aws_sns_topic" "ses_eventos" {
  name = "temandei-prod-ses-eventos"
}

# Quem pode publicar no tópico: só o SES, só desta conta e só por conjuntos de configuração dela.
data "aws_iam_policy_document" "ses_publica" {
  statement {
    sid       = "SesPublicaOsEventos"
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.ses_eventos.arn]
    principals {
      type        = "Service"
      identifiers = ["ses.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "AWS:SourceAccount"
      values   = [data.aws_caller_identity.atual.account_id]
    }
    condition {
      test     = "StringLike"
      variable = "AWS:SourceArn"
      values   = ["arn:aws:ses:${data.aws_region.atual.region}:${data.aws_caller_identity.atual.account_id}:configuration-set/*"]
    }
  }
}

resource "aws_sns_topic_policy" "ses_eventos" {
  arn    = aws_sns_topic.ses_eventos.arn
  policy = data.aws_iam_policy_document.ses_publica.json
}

# Só os dois eventos que o backend trata (o parser aceita este formato de "publicação de eventos" e o das notificações de identidade).
resource "aws_sesv2_configuration_set_event_destination" "sns" {
  configuration_set_name = aws_sesv2_configuration_set.producao.configuration_set_name
  event_destination_name = "bounces-e-reclamacoes"

  event_destination {
    enabled              = true
    matching_event_types = ["BOUNCE", "COMPLAINT"]

    sns_destination {
      topic_arn = aws_sns_topic.ses_eventos.arn
    }
  }

  depends_on = [aws_sns_topic_policy.ses_eventos]
}
