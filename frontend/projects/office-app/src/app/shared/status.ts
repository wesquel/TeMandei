import { StatusItem, StatusSolicitacao } from '../core/api';

/** Classe da pílula (design system) para cada status; o texto vem sempre junto, nunca só a cor. */
export function classeStatusSolicitacao(status: StatusSolicitacao): string {
  switch (status) {
    case 'ABERTA':
      return 'pill--pendente';
    case 'PARCIAL':
      return 'pill--enviado';
    case 'COMPLETA':
      return 'pill--aceito';
    default:
      return '';
  }
}

export function classeStatusItem(status: StatusItem): string {
  switch (status) {
    case 'PENDENTE':
      return 'pill--pendente';
    case 'ENVIADO':
      return 'pill--enviado';
    case 'ACEITO':
      return 'pill--aceito';
    case 'CORRECAO_PEDIDA':
      return 'pill--correcao';
    default:
      return '';
  }
}
