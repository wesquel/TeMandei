import { PublicItem } from './api';
import { plural } from './format';

/** Ícone do tipo de resposta que o item pede. */
export const TYPE_ICON: Record<string, string> = {
  ARQUIVO: 'upload_file',
  TEXTO: 'edit_note',
  VALOR: 'attach_money',
  DATA: 'event',
  SIM_NAO: 'help',
};

const HINT: Record<string, string> = {
  ARQUIVO: 'Enviar arquivo ou foto',
  TEXTO: 'Escrever a resposta',
  VALOR: 'Informar o valor',
  DATA: 'Escolher a data',
  SIM_NAO: 'Responder sim ou não',
};

/** Cor do ícone do item: ok (enviado/aceito), fix (correção), muted (não se aplica) ou todo (falta). */
export function itemTone(item: PublicItem): 'ok' | 'fix' | 'muted' | 'todo' {
  switch (item.status) {
    case 'ENVIADO':
    case 'ACEITO':
      return 'ok';
    case 'CORRECAO_PEDIDA':
      return 'fix';
    case 'NAO_SE_APLICA':
      return 'muted';
    default:
      return 'todo';
  }
}

export function itemIcon(item: PublicItem): string {
  switch (item.status) {
    case 'ENVIADO':
    case 'ACEITO':
      return 'check_circle';
    case 'CORRECAO_PEDIDA':
      return 'error';
    case 'NAO_SE_APLICA':
      return 'block';
    default:
      return TYPE_ICON[item.tipo] ?? 'radio_button_unchecked';
  }
}

/** Estado do item em palavras de gente. Com o pedido fechado (concluido ou encerrado) nao se convida a enviar: so se diz o que ficou. */
export function itemSub(item: PublicItem, closed = false): string {
  switch (item.status) {
    case 'ENVIADO':
      return item.arquivos.length > 0
        ? `Enviado · ${item.arquivos.length} ${plural(item.arquivos.length, 'arquivo', 'arquivos')}`
        : 'Respondido';
    case 'ACEITO':
      return 'Aceito pelo escritório';
    case 'CORRECAO_PEDIDA':
      return closed ? 'Correção não enviada' : 'Precisa de correção';
    case 'NAO_SE_APLICA':
      return 'Não se aplica';
    default:
      return closed ? 'Não enviado' : (HINT[item.tipo] ?? 'Responder');
  }
}

/** Saudação pela hora do aparelho da pessoa. */
export function greeting(): string {
  const hour = new Date().getHours();
  return hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
}
