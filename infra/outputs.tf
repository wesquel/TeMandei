output "servidores_de_nome" {
  description = "Os 4 servidores de nome da zona: é o que se cadastra no lugar onde o dominio esta registrado."
  value       = aws_route53_zone.principal.name_servers
}

output "zona_id" {
  description = "Identificador da zona hospedada."
  value       = aws_route53_zone.principal.zone_id
}
