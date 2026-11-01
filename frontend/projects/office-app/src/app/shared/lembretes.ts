import { Lembrete, StatusLembrete } from '../core/api';
import { isoDe } from './prazo';

/** A cor de um lembrete, a mesma do selo de status na lista: agendado azul, enviado verde, falhou vermelho, pulado e cancelado cinza. */
export type TomLembrete = 'success' | 'info' | 'danger' | 'neutral';

export function tomLembrete(status: StatusLembrete): TomLembrete {
  switch (status) {
    case 'ENVIADO':
      return 'success';
    case 'PENDENTE':
      return 'info';
    case 'FALHOU':
      return 'danger';
    default:
      return 'neutral';
  }
}

/** Quando um dia tem mais de um lembrete, o quadrado leva a cor do que mais pede atenção: falhou, depois agendado, enviado e, por fim, cinza. */
const PRIORIDADE: TomLembrete[] = ['danger', 'info', 'success', 'neutral'];

type Traduzir = (chave: string, params?: Record<string, unknown>) => string;

/** "Ao criar a solicitação", "2 dias depois de criar", "1 dia(s) antes do prazo"...: o que o passo é, na sequência do modelo. */
export function rotuloPasso(lembrete: Pick<Lembrete, 'referencia' | 'dias'>, t: Traduzir): string {
  const n = Math.abs(lembrete.dias);
  if (lembrete.referencia === 'INICIO') {
    return t(lembrete.dias === 0 ? 'solicitacao.lembretes.passoInicio0' : 'solicitacao.lembretes.passoInicio', { n });
  }
  if (lembrete.dias === 0) return t('solicitacao.lembretes.passoNoPrazo');
  return t(lembrete.dias < 0 ? 'solicitacao.lembretes.passoAntes' : 'solicitacao.lembretes.passoDepois', { n });
}

export interface ItemDoDia {
  lembrete: Lembrete;
  /** "09:00", no horário do computador (o mesmo da lista). */
  hora: string;
}

export interface Dia {
  /** "aaaa-mm-dd" */
  iso: string;
  dia: number;
  /** "31 de outubro" */
  extenso: string;
  /** "Sábado, 3 de outubro", o título do painel do dia. */
  completo: string;
  hoje: boolean;
  prazo: boolean;
  itens: ItemDoDia[];
  /** A cor do quadrado; nulo quando o dia não tem lembrete. */
  tom: TomLembrete | null;
}

export interface Mes {
  /** "aaaa-mm" */
  chave: string;
  /** "Outubro de 2026" */
  titulo: string;
  /** Semanas de domingo a sábado: o que não é dia do mês vem nulo (os vazios do começo e do fim). */
  celulas: (Dia | null)[];
}

const FORMATO_HORA = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const FORMATO_MES = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });
const FORMATO_EXTENSO = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' });
const FORMATO_COMPLETO = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

function maiuscula(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/**
 * Os meses que têm lembrete (ou o prazo), cada um como uma grade de semanas. Não mostra mês vazio no meio: uma solicitação de um ano
 * não vira doze calendários. O dia leva a cor do lembrete e marca "hoje" e o prazo.
 */
export function construirMeses(lembretes: Lembrete[], prazo: string, hoje: string): Mes[] {
  const porDia = new Map<string, ItemDoDia[]>();
  for (const lembrete of lembretes) {
    const quando = new Date(lembrete.programadoPara);
    const chave = isoDe(quando);
    const itens = porDia.get(chave) ?? [];
    itens.push({ lembrete, hora: FORMATO_HORA.format(quando) });
    porDia.set(chave, itens);
  }

  const meses = new Set<string>([...porDia.keys(), prazo].map((iso) => iso.slice(0, 7)));
  return [...meses].sort().map((chave) => {
    const [ano, mes] = chave.split('-').map(Number);
    const primeiro = new Date(ano, mes - 1, 1);
    const diasNoMes = new Date(ano, mes, 0).getDate();
    const celulas: (Dia | null)[] = Array.from({ length: primeiro.getDay() }, () => null);
    for (let dia = 1; dia <= diasNoMes; dia++) {
      const iso = `${chave}-${String(dia).padStart(2, '0')}`;
      const itens = (porDia.get(iso) ?? []).sort((a, b) => a.lembrete.programadoPara.localeCompare(b.lembrete.programadoPara));
      const tons = itens.map((i) => tomLembrete(i.lembrete.status));
      celulas.push({
        iso,
        dia,
        extenso: FORMATO_EXTENSO.format(new Date(ano, mes - 1, dia)),
        completo: maiuscula(FORMATO_COMPLETO.format(new Date(ano, mes - 1, dia))),
        hoje: iso === hoje,
        prazo: iso === prazo,
        itens,
        tom: PRIORIDADE.find((tom) => tons.includes(tom)) ?? null,
      });
    }
    while (celulas.length % 7 !== 0) celulas.push(null);
    return { chave, titulo: maiuscula(FORMATO_MES.format(primeiro)), celulas };
  });
}
