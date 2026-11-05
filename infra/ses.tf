# Envio de e-mail do sistema pelo SES, na região do provedor (sa-east-1). A identidade vale para qualquer endereço do domínio
# (nao-responda@, operador@...). Depois de criada, a verificação conclui sozinha quando o DNS propagar (o SES tenta por até 72 horas).
data "aws_region" "atual" {}

locals {
  # Domínio de retorno (MAIL FROM): é por ele que o SPF do SES é conferido e para onde voltam os e-mails devolvidos.
  dominio_de_retorno = "envio.${var.dominio}"
}

resource "aws_sesv2_email_identity" "dominio" {
  email_identity = var.dominio

  # Todo envio por esta identidade (inclusive o SMTP) usa este conjunto, sem a aplicação precisar pedir: é assim que os bounces chegam ao SNS.
  configuration_set_name = aws_sesv2_configuration_set.producao.configuration_set_name

  # DKIM gerenciado pelo SES, com chave de 2048 bits.
  dkim_signing_attributes {
    next_signing_key_length = "RSA_2048_BIT"
  }
}

# Os 3 CNAMEs do DKIM nascem dos códigos que o SES devolve (o count é fixo em 3: o SES sempre devolve 3).
resource "aws_route53_record" "ses_dkim" {
  count   = 3
  zone_id = aws_route53_zone.principal.zone_id
  name    = "${tolist(aws_sesv2_email_identity.dominio.dkim_signing_attributes[0].tokens)[count.index]}._domainkey.${var.dominio}"
  type    = "CNAME"
  ttl     = 600
  records = ["${tolist(aws_sesv2_email_identity.dominio.dkim_signing_attributes[0].tokens)[count.index]}.dkim.amazonses.com"]
}

resource "aws_sesv2_email_identity_mail_from_attributes" "dominio" {
  email_identity = aws_sesv2_email_identity.dominio.email_identity

  mail_from_domain = local.dominio_de_retorno
  # Se o MX do domínio de retorno falhar, o SES envia com o endereço padrão dele em vez de recusar o envio.
  behavior_on_mx_failure = "USE_DEFAULT_VALUE"
}

resource "aws_route53_record" "ses_retorno_mx" {
  zone_id = aws_route53_zone.principal.zone_id
  name    = local.dominio_de_retorno
  type    = "MX"
  ttl     = 600
  records = ["10 feedback-smtp.${data.aws_region.atual.region}.amazonses.com"]
}

resource "aws_route53_record" "ses_retorno_spf" {
  zone_id = aws_route53_zone.principal.zone_id
  name    = local.dominio_de_retorno
  type    = "TXT"
  ttl     = 600
  records = ["v=spf1 include:amazonses.com ~all"]
}
