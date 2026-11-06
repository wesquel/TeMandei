# Versões, estado remoto e provedor da AWS. Tudo aqui vale para a conta de PRODUÇÃO (temandei-prod).
terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }

  # O estado fica no bucket privado, criptografado e versionado, da própria conta de produção. O bloqueio é um arquivo no mesmo
  # bucket (use_lockfile): não precisa de tabela do DynamoDB. O perfil da CLI vem da variável de ambiente AWS_PROFILE (ver README.md).
  backend "s3" {
    bucket       = "temandei-tfstate-079131596920"
    key          = "producao/terraform.tfstate"
    region       = "sa-east-1"
    encrypt      = true
    use_lockfile = true
  }
}

# Segundo provedor, só para o que a AWS obriga a ficar em us-east-1: as métricas de saúde do Route 53 (e, por isso, o alarme e o tópico dele).
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"

  allowed_account_ids = ["079131596920"]

  default_tags {
    tags = {
      projeto    = "temandei"
      ambiente   = "producao"
      gerenciado = "terraform"
    }
  }
}

provider "aws" {
  region = "sa-east-1"

  # Trava de segurança: o Terraform recusa rodar se o perfil apontar para outra conta (por exemplo a de gerenciamento).
  allowed_account_ids = ["079131596920"]

  default_tags {
    tags = {
      projeto    = "temandei"
      ambiente   = "producao"
      gerenciado = "terraform"
    }
  }
}
