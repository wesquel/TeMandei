# Backup de produção em duas camadas independentes (ADR 0036, docs/runbooks/backup-e-restauracao.md):
#  1) snapshot diário do disco inteiro (DLM), 7 dias;
#  2) dump do banco e cópia dos arquivos dos clientes para um bucket do S3 (feito por deploy/backup.sh, no servidor).
# Textos de name/description dos recursos da AWS ficam sem acento e sem apóstrofo: alguns campos da AWS recusam.

locals {
  bucket_backups = "temandei-backups-${data.aws_caller_identity.atual.account_id}"
}

# ------------------------------------------------------------------------------------------------------------ o bucket
# Privado, versionado, cifrado (SSE-S3) e com expiração. Tem dados pessoais de clientes finais: trate como o banco.
resource "aws_s3_bucket" "backups" {
  bucket = local.bucket_backups

  # Os backups são a última defesa: o Terraform não pode apagar o bucket (nem por engano num destroy).
  lifecycle {
    prevent_destroy = true
  }

  tags = { Name = local.bucket_backups }
}

resource "aws_s3_bucket_public_access_block" "backups" {
  bucket                  = aws_s3_bucket.backups.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "backups" {
  bucket = aws_s3_bucket.backups.id
  rule {
    object_ownership = "BucketOwnerEnforced" # sem ACLs
  }
}

# Versionamento: apagar ou sobrescrever só cria uma nova versão; a anterior fica recuperável até a regra de expiração.
resource "aws_s3_bucket_versioning" "backups" {
  bucket = aws_s3_bucket.backups.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256" # SSE-S3 (decisão de 2026-11-06: sem chave KMS própria)
    }
  }
}

# Nada trafega sem TLS.
data "aws_iam_policy_document" "backups_so_tls" {
  statement {
    sid       = "NegarSemTls"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.backups.arn, "${aws_s3_bucket.backups.arn}/*"]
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

resource "aws_s3_bucket_policy" "backups" {
  bucket     = aws_s3_bucket.backups.id
  policy     = data.aws_iam_policy_document.backups_so_tls.json
  depends_on = [aws_s3_bucket_public_access_block.backups]
}

# Retenção (a mesma frase vai para a Política de Privacidade: os backups guardam dados por até ~35 dias depois de apagados na aplicação).
#  - postgres/: cada dump tem nome único; some depois de 35 dias (a versão "apagada" é removida no dia seguinte).
#  - arquivos/: espelho dos arquivos dos clientes. O arquivo apagado pela aplicação (retenção do escritório) deixa de ser a versão atual e as
#    versões antigas somem depois de 35 dias.
resource "aws_s3_bucket_lifecycle_configuration" "backups" {
  bucket     = aws_s3_bucket.backups.id
  depends_on = [aws_s3_bucket_versioning.backups]

  rule {
    id     = "dumps-do-banco"
    status = "Enabled"
    filter {
      prefix = "postgres/"
    }
    expiration {
      days = var.retencao_backups_dias
    }
    noncurrent_version_expiration {
      noncurrent_days = 1
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  rule {
    id     = "arquivos-dos-clientes"
    status = "Enabled"
    filter {
      prefix = "arquivos/"
    }
    noncurrent_version_expiration {
      noncurrent_days = var.retencao_backups_dias
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  # Limpa os marcadores de exclusão que ficam sozinhos depois que as versões antigas expiram.
  rule {
    id     = "limpar-marcadores"
    status = "Enabled"
    filter {}
    expiration {
      expired_object_delete_marker = true
    }
  }
}

# ------------------------------------------------------------------------------- o que a máquina pode fazer no bucket
# Ela GRAVA e LÊ, mas não apaga dumps: quem invadir o servidor não consegue apagar os backups do banco. Em arquivos/ pode apagar porque o
# `aws s3 sync --delete` espelha as exclusões da aplicação, e com o versionamento isso só cria um marcador (a versão anterior continua lá).
data "aws_iam_policy_document" "backup_servidor" {
  statement {
    sid       = "ListarOBucket"
    actions   = ["s3:ListBucket", "s3:GetBucketLocation"]
    resources = [aws_s3_bucket.backups.arn]
  }
  statement {
    sid       = "GravarELer"
    actions   = ["s3:PutObject", "s3:GetObject", "s3:AbortMultipartUpload", "s3:ListMultipartUploadParts"]
    resources = ["${aws_s3_bucket.backups.arn}/postgres/*", "${aws_s3_bucket.backups.arn}/arquivos/*"]
  }
  statement {
    sid       = "EspelharExclusoesSoEmArquivos"
    actions   = ["s3:DeleteObject"]
    resources = ["${aws_s3_bucket.backups.arn}/arquivos/*"]
  }
  # O script avisa o CloudWatch que o backup deu certo; o alarme (passo seguinte) dispara se o aviso parar de chegar.
  statement {
    sid       = "AvisarQueOBackupDeuCerto"
    actions   = ["cloudwatch:PutMetricData"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "cloudwatch:namespace"
      values   = ["TeMandei"]
    }
  }
}

resource "aws_iam_role_policy" "backup_servidor" {
  name   = "backup-no-s3"
  role   = aws_iam_role.servidor.id
  policy = data.aws_iam_policy_document.backup_servidor.json
}

# ----------------------------------------------------------------------------------------------- snapshot diário do disco
data "aws_iam_policy_document" "dlm_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["dlm.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "dlm" {
  name               = "temandei-prod-dlm"
  description        = "Papel do Data Lifecycle Manager para os snapshots diarios do disco"
  assume_role_policy = data.aws_iam_policy_document.dlm_assume.json
}

resource "aws_iam_role_policy_attachment" "dlm" {
  role       = aws_iam_role.dlm.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSDataLifecycleManagerServiceRole"
}

# Escolhe os discos pela etiqueta backup=diario (o disco da máquina tem, em servidor.tf). 05:00 UTC = 02:00 em Brasília.
resource "aws_dlm_lifecycle_policy" "disco" {
  description        = "Snapshot diario do disco de producao do TeMandei"
  execution_role_arn = aws_iam_role.dlm.arn
  state              = "ENABLED"

  policy_details {
    resource_types = ["VOLUME"]
    target_tags    = { backup = "diario" }

    schedule {
      name = "diario"
      create_rule {
        interval      = 24
        interval_unit = "HOURS"
        times         = ["05:00"]
      }
      retain_rule {
        count = var.snapshots_a_manter
      }
      copy_tags = true
      tags_to_add = {
        tipo = "dlm-diario"
      }
    }
  }
}
