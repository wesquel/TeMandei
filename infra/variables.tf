variable "dominio" {
  description = "Domínio do produto, sem https:// (ADR 0029)."
  type        = string
  default     = "temandei.com.br"
}

variable "repositorio_github" {
  description = <<-EOT
    Repositório que pode fazer deploy, EXATAMENTE como o GitHub o escreve no crachá (claim "sub") do OIDC: dono@id-do-dono/repositório@id-do-repositório.
    Os ids são imutáveis: um repositório renomeado ou recriado com o mesmo nome não herda o acesso. Maiúsculas importam. Para conferir o que o GitHub
    envia de verdade, veja no CloudTrail (AssumeRoleWithWebIdentity) o campo userIdentity.userName de uma tentativa.
  EOT
  type        = string
  default     = "wesquel@51407794/TeMandei@1429081753"
}

variable "ambiente_github" {
  description = "Ambiente do GitHub (Settings > Environments) em que o job do Deploy roda; o papel só é assumido a partir dele."
  type        = string
  default     = "production"
}

variable "retencao_backups_dias" {
  description = "Dias que os dumps do banco ficam no S3 (e as versões antigas dos arquivos). A Política de Privacidade precisa citar este prazo."
  type        = number
  default     = 35
}

variable "retencao_versoes_arquivos_dias" {
  description = "Dias que as versões antigas dos arquivos dos clientes ficam no bucket de arquivos (apagados ou sobrescritos). A Política de Privacidade precisa citar este prazo."
  type        = number
  default     = 7
}

variable "snapshots_a_manter" {
  description = "Quantos snapshots diários do disco o DLM guarda."
  type        = number
  default     = 7
}

variable "email_dos_alarmes" {
  description = <<-EOT
    E-mail que recebe os alarmes. Sem valor padrão de propósito (não vai para o repositório): passe por TF_VAR_email_dos_alarmes ou -var.
    Cada tópico do SNS manda um e-mail de confirmação que a pessoa precisa clicar; sem o clique nenhum alarme chega.
  EOT
  type        = string

  validation {
    condition     = can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.email_dos_alarmes))
    error_message = "Informe um e-mail valido em email_dos_alarmes."
  }
}

variable "tipo_instancia" {
  description = "Tipo da máquina de produção. t4g.small = 2 vCPU ARM e 2 GB, com 1 GB de swap (ADR 0036, atualização de 2026-11-23). NÃO usar t4g.micro: com 1 GB o Java é morto por falta de memória."
  type        = string
  default     = "t4g.small"
}

variable "zona_de_disponibilidade" {
  description = "Zona de disponibilidade da máquina e do disco (uma só: o ADR 0033 aceita o risco de uma zona fora do ar em troca de custo)."
  type        = string
  default     = "sa-east-1a"
}

variable "tamanho_disco_gb" {
  description = "Disco único da máquina (sistema, imagens, banco e arquivos dos clientes). Aumentar depois é possível sem desligar; diminuir não."
  type        = number
  default     = 30
}
