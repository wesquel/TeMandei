import { Lembrete, StatusItem, StatusSolicitacao } from '../core/api';

/** Classe da pílula (design system) para cada status; o texto vem sempre junto, nunca só a cor. */
export function classeStatusSolicitacao(status: StatusSolicitacao): string {
  switch (status) {
    case 'ABERTA':
      return 'an-badge-warning';
    case 'PARCIAL':
      return 'an-badge-info';
    case 'COMPLETA':
      return 'an-badge-success';
    default:
      return 'an-badge-neutral';
  }
}

/** Lembrete automático: agendado e enviado são o caminho normal; cancelado e pulado são neutros; falha é vermelha. */
export function classeStatusLembrete(status: Lembrete['status']): string {
  switch (status) {
    case 'ENVIADO':
      return 'an-badge-success';
    case 'PENDENTE':
      return 'an-badge-info';
    case 'FALHOU':
      return 'an-badge-danger';
    default:
      return 'an-badge-neutral';
  }
}

export function classeStatusItem(status: StatusItem): string {
  switch (status) {
    case 'PENDENTE':
      return 'an-badge-warning';
    case 'ENVIADO':
      return 'an-badge-info';
    case 'ACEITO':
      return 'an-badge-success';
    case 'CORRECAO_PEDIDA':
      return 'an-badge-danger';
    default:
      return 'an-badge-neutral';
  }
}
