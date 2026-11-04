# Zona pública do domínio no Route 53 (ADR 0036). Por enquanto só a zona: os registros do SES (DKIM, SPF, DMARC) e o do servidor
# entram junto com os recursos a que pertencem, nos próximos passos. O domínio continua REGISTRADO onde está (Umbler); só a
# delegação (os servidores de nome) passa a apontar para esta zona.
resource "aws_route53_zone" "principal" {
  name    = var.dominio
  comment = "TeMandei: zona publica do dominio (gerenciada pelo Terraform)"

  lifecycle {
    # Recriar a zona muda os servidores de nome: o domínio sairia do ar até a delegação ser trocada de novo.
    prevent_destroy = true
  }
}
