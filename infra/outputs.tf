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

output "topico_de_eventos_do_ses" {
  description = "ARN do tópico do SNS que recebe bounces e reclamações do SES (usado ao assinar o endereço do webhook)."
  value       = aws_sns_topic.ses_eventos.arn
}

output "bucket_de_arquivos" {
  description = "Bucket do S3 com os arquivos dos clientes (valor da Variable TEMANDEI_STORAGE_BUCKET no GitHub)."
  value       = aws_s3_bucket.arquivos.bucket
}

output "bucket_de_backups" {
  description = "Bucket do S3 com os dumps do banco (postgres/) e o espelho dos arquivos dos clientes (arquivos/)."
  value       = aws_s3_bucket.backups.bucket
}

output "zona_id" {
  description = "Identificador da zona hospedada."
  value       = aws_route53_zone.principal.zone_id
}
