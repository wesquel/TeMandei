# E-mail humano (a caixa contato@ e o alias dmarc@, na Umbler) e a política DMARC. Os valores da Umbler vêm do artigo oficial
# "Quais os apontamentos de E-mail da Umbler" (help.umbler.com). O envio do sistema (SES) está em ses.tf.

# Quem recebe os e-mails enviados para @temandei.com.br: a Umbler. O SES só envia, não recebe.
resource "aws_route53_record" "umbler_mx" {
  zone_id = aws_route53_zone.principal.zone_id
  name    = var.dominio
  type    = "MX"
  ttl     = 3600
  records = [
    "10 mx364.umbler.com",
    "20 mx128.umbler.in",
    "30 mx783.umbler.com.br",
    "40 mx240.umbler.co.uk",
  ]
}

# Autoconfiguração de programas de e-mail (Outlook). Formato do Route 53: "prioridade peso porta destino". A página da Umbler dá
# TTL 0, que quer dizer "sem cache"; usamos 3600.
resource "aws_route53_record" "umbler_autodiscover" {
  zone_id = aws_route53_zone.principal.zone_id
  name    = "_autodiscover._tcp.${var.dominio}"
  type    = "SRV"
  ttl     = 3600
  records = ["0 0 443 autodiscover224.umbler.com"]
}

# SPF da raiz: só a Umbler. O SES usa um domínio de retorno próprio (envio.<dominio>, em ses.tf) com o SPF dele, e o DMARC aceita o
# subdomínio (alinhamento relaxado). Só pode existir UM registro SPF por nome.
resource "aws_route53_record" "spf" {
  zone_id = aws_route53_zone.principal.zone_id
  name    = var.dominio
  type    = "TXT"
  ttl     = 3600
  records = ["v=spf1 include:spf.umbler.com ~all"]
}

# DMARC em modo de observação (p=none): os provedores mandam relatórios diários para dmarc@ e nada é bloqueado. Quando os relatórios
# mostrarem que SPF e DKIM estão alinhados, dá para subir para p=quarantine e depois p=reject.
resource "aws_route53_record" "dmarc" {
  zone_id = aws_route53_zone.principal.zone_id
  name    = "_dmarc.${var.dominio}"
  type    = "TXT"
  ttl     = 3600
  records = ["v=DMARC1; p=none; rua=mailto:dmarc@${var.dominio}"]
}
