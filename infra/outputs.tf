output "servidores_de_nome" {
  description = "Os 4 servidores de nome da zona: é o que se cadastra no lugar onde o dominio esta registrado."
  value       = aws_route53_zone.principal.name_servers
}

output "ip_do_servidor" {
  description = "IP fixo da máquina de produção (os registros A do domínio apontam para ele)."
  value       = aws_eip.servidor.public_ip
}

output "id_do_servidor" {
  description = "Id da instância (para abrir uma sessão: aws ssm start-session --target <id>)."
  value       = aws_instance.servidor.id
}

output "arn_do_papel_de_deploy" {
  description = "Valor da Variable AWS_DEPLOY_ROLE_ARN no ambiente production do GitHub (não é segredo: quem decide é a regra do OIDC)."
  value       = aws_iam_role.deploy.arn
}

output "zona_id" {
  description = "Identificador da zona hospedada."
  value       = aws_route53_zone.principal.zone_id
}
