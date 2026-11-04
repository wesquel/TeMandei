variable "dominio" {
  description = "Domínio do produto, sem https:// (ADR 0029)."
  type        = string
  default     = "temandei.com.br"
}

variable "repositorio_github" {
  description = "Repositório que pode fazer deploy, no formato dono/nome (maiúsculas importam: a regra do OIDC compara o texto exato)."
  type        = string
  default     = "wesquel/TeMandei"
}

variable "ambiente_github" {
  description = "Ambiente do GitHub (Settings > Environments) em que o job do Deploy roda; o papel só é assumido a partir dele."
  type        = string
  default     = "production"
}

variable "tipo_instancia" {
  description = "Tipo da máquina de produção. t4g.medium = 2 vCPU ARM e 4 GB (ADR 0036); reavaliar para small só com a memória medida."
  type        = string
  default     = "t4g.medium"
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
