# Arquivos dos clientes no S3 (decisão de 2026-11-06, no lugar do volume do disco). O navegador envia e baixa DIRETO do bucket por URLs assinadas de curta
# duração (o backend só assina); o backend lê o objeto para inspecionar, recodificar e montar o ZIP. Código: backend/.../files/internal/S3FileStorage.java.
# Textos de name/description dos recursos da AWS ficam sem acento e sem apóstrofo: alguns campos da AWS recusam.

locals {
  bucket_arquivos = "temandei-arquivos-${data.aws_caller_identity.atual.account_id}"
}

# Dados pessoais de clientes finais: privado, cifrado, versionado, e o Terraform não pode apagar o bucket.
resource "aws_s3_bucket" "arquivos" {
  bucket = local.bucket_arquivos

  lifecycle {
    prevent_destroy = true
  }

  tags = { Name = local.bucket_arquivos }
}

resource "aws_s3_bucket_public_access_block" "arquivos" {
  bucket                  = aws_s3_bucket.arquivos.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "arquivos" {
  bucket = aws_s3_bucket.arquivos.id
  rule {
    object_ownership = "BucketOwnerEnforced" # sem ACLs
  }
}

# Versionamento: um arquivo apagado ou sobrescrito (a recodificação da foto, a retenção do escritório) deixa uma versão antiga recuperável por poucos dias.
resource "aws_s3_bucket_versioning" "arquivos" {
  bucket = aws_s3_bucket.arquivos.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "arquivos" {
  bucket = aws_s3_bucket.arquivos.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256" # SSE-S3
    }
  }
}

data "aws_iam_policy_document" "arquivos_so_tls" {
  statement {
    sid       = "NegarSemTls"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.arquivos.arn, "${aws_s3_bucket.arquivos.arn}/*"]
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "arquivos" {
  bucket     = aws_s3_bucket.arquivos.id
  policy     = data.aws_iam_policy_document.arquivos_so_tls.json
  depends_on = [aws_s3_bucket_public_access_block.arquivos]
}

# Versões antigas somem em poucos dias (a Política de Privacidade cita o prazo): é o tempo em que um arquivo apagado por engano ainda se recupera, e o tempo
# em que a foto ORIGINAL, antes de tirarmos o EXIF e o GPS, ainda existe como versão antiga. Marcadores de exclusão órfãos e envios incompletos também saem.
resource "aws_s3_bucket_lifecycle_configuration" "arquivos" {
  bucket     = aws_s3_bucket.arquivos.id
  depends_on = [aws_s3_bucket_versioning.arquivos]

  rule {
    id     = "versoes-antigas"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = var.retencao_versoes_arquivos_dias
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  rule {
    id     = "limpar-marcadores"
    status = "Enabled"
    filter {}
    expiration {
      expired_object_delete_marker = true
    }
  }
}

# O navegador (página do cliente e painel) envia por PUT e baixa por GET direto do bucket, a partir do nosso domínio. Sem CORS o envio falha com erro de rede.
# Só o nosso domínio, só esses métodos; a assinatura da URL é quem autoriza cada operação.
resource "aws_s3_bucket_cors_configuration" "arquivos" {
  bucket = aws_s3_bucket.arquivos.id

  cors_rule {
    allowed_origins = ["https://${var.dominio}"]
    allowed_methods = ["PUT", "GET"]
    allowed_headers = ["*"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}

# O que a máquina pode fazer: ler, gravar e apagar objetos (a retenção apaga), e LISTAR (sem isso o S3 responde 403, e não 404, para um objeto que não existe).
# As URLs assinadas pelo backend valem o que o papel valeria: nada fora deste bucket.
data "aws_iam_policy_document" "arquivos_servidor" {
  statement {
    sid       = "ListarOBucket"
    actions   = ["s3:ListBucket", "s3:GetBucketLocation"]
    resources = [aws_s3_bucket.arquivos.arn]
  }
  statement {
    sid       = "LerGravarEApagarArquivos"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:AbortMultipartUpload"]
    resources = ["${aws_s3_bucket.arquivos.arn}/*"]
  }
}

resource "aws_iam_role_policy" "arquivos_servidor" {
  name   = "arquivos-dos-clientes-no-s3"
  role   = aws_iam_role.servidor.id
  policy = data.aws_iam_policy_document.arquivos_servidor.json
}
