# Alarmes (decisão de 2026-11-06): site fora do ar, bounce alto e reclamação alta, com aviso por e-mail. Ficam de fora, de propósito, os alarmes
# que dependem de métricas customizadas (backup, restauração, disco e memória): "vamos ver como se comporta". Os scripts de backup continuam
# publicando as métricas TeMandei/BackupConcluido e TeMandei/RestauracaoConferida, e o backup de antes do deploy já avisa no log do Deploy.
# Textos de name/description dos recursos da AWS ficam sem acento e sem apóstrofo: alguns campos da AWS recusam.

# --------------------------------------------------------------------------------------------------------------- para onde vão os avisos
# O SNS só entrega um alarme a um tópico da MESMA região do alarme: um tópico em sa-east-1 (SES) e outro em us-east-1 (Route 53).
resource "aws_sns_topic" "alarmes" {
  name = "temandei-prod-alarmes"
}

resource "aws_sns_topic_subscription" "alarmes_email" {
  topic_arn = aws_sns_topic.alarmes.arn
  protocol  = "email"
  endpoint  = var.email_dos_alarmes
}

resource "aws_sns_topic" "alarmes_us" {
  provider = aws.us_east_1
  name     = "temandei-prod-alarmes-us"
}

resource "aws_sns_topic_subscription" "alarmes_us_email" {
  provider  = aws.us_east_1
  topic_arn = aws_sns_topic.alarmes_us.arn
  protocol  = "email"
  endpoint  = var.email_dos_alarmes
}

# ------------------------------------------------------------------------------------------------------------------- site fora do ar
# O Route 53 consulta http://<dominio>/healthz de vários lugares do mundo a cada 30 s (o Nginx responde essa rota na porta 80 e repassa ao
# backend). Em HTTP simples de propósito: HTTPS custa a mais e não muda o que importa aqui. Não percebe certificado vencido (o certbot renova).
resource "aws_route53_health_check" "site" {
  fqdn              = var.dominio
  type              = "HTTP"
  port              = 80
  resource_path     = "/healthz"
  request_interval  = 30
  failure_threshold = 3

  tags = { Name = "temandei-site" }
}

# 3 períodos de 1 minuto seguidos fora do ar: um Deploy derruba o backend por menos que isso e não deve acordar ninguém.
resource "aws_cloudwatch_metric_alarm" "site_fora_do_ar" {
  provider = aws.us_east_1

  alarm_name          = "temandei-site-fora-do-ar"
  alarm_description   = "O site nao respondeu em /healthz por alguns minutos (Route 53). Veja docs/runbooks/operacao.md."
  namespace           = "AWS/Route53"
  metric_name         = "HealthCheckStatus"
  dimensions          = { HealthCheckId = aws_route53_health_check.site.id }
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"

  alarm_actions = [aws_sns_topic.alarmes_us.arn]
  ok_actions    = [aws_sns_topic.alarmes_us.arn]
}

# ----------------------------------------------------------------------------------------------------------- reputação do e-mail (SES)
# Taxas que o próprio SES publica para o nosso conjunto de configuração (ses:configuration-set). A AWS coloca a conta em revisão a 5% de bounce
# e a 0,1% de reclamação, e pausa os envios a 10% e a 0,5%: avisamos ANTES (4% e 0,05%). Com poucos envios, um único bounce já passa disso:
# é o aviso certo (veja o log do backend por "Retorno de e-mail"). Sem envios não há dado, e isso não é problema (notBreaching).
resource "aws_cloudwatch_metric_alarm" "ses_bounce_alto" {
  alarm_name          = "temandei-ses-bounce-alto"
  alarm_description   = "Taxa de bounce do SES acima de 4% (a AWS revisa a conta a 5%). Veja docs/runbooks/operacao.md."
  namespace           = "AWS/SES"
  metric_name         = "Reputation.BounceRate"
  dimensions          = { "ses:configuration-set" = aws_sesv2_configuration_set.producao.configuration_set_name }
  statistic           = "Maximum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = 0.04
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.alarmes.arn]
  ok_actions    = [aws_sns_topic.alarmes.arn]
}

resource "aws_cloudwatch_metric_alarm" "ses_reclamacao_alta" {
  alarm_name          = "temandei-ses-reclamacao-alta"
  alarm_description   = "Taxa de reclamacao (spam) do SES acima de 0,05% (a AWS revisa a conta a 0,1%). Veja docs/runbooks/operacao.md."
  namespace           = "AWS/SES"
  metric_name         = "Reputation.ComplaintRate"
  dimensions          = { "ses:configuration-set" = aws_sesv2_configuration_set.producao.configuration_set_name }
  statistic           = "Maximum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = 0.0005
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"

  alarm_actions = [aws_sns_topic.alarmes.arn]
  ok_actions    = [aws_sns_topic.alarmes.arn]
}
