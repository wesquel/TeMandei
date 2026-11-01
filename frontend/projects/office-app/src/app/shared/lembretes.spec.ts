import { Lembrete, StatusLembrete } from '../core/api';
import { construirMeses, rotuloPasso, tomLembrete } from './lembretes';

/** Um lembrete às 9h do dia (mês de 1 a 12) no calendário do computador, que é o que a tela usa. */
function lembrete(ordem: number, ano: number, mes: number, dia: number, status: StatusLembrete, extra: Partial<Lembrete> = {}): Lembrete {
  return {
    ordem,
    referencia: 'PRAZO',
    dias: 0,
    programadoPara: new Date(ano, mes - 1, dia, 9, 0).toISOString(),
    status,
    motivo: null,
    ...extra,
  };
}

describe('tomLembrete', () => {
  it('a cor do quadrado é a mesma do selo da lista', () => {
    expect(tomLembrete('PENDENTE')).toBe('info');
    expect(tomLembrete('ENVIADO')).toBe('success');
    expect(tomLembrete('FALHOU')).toBe('danger');
    expect(tomLembrete('PULADO')).toBe('neutral');
    expect(tomLembrete('CANCELADO')).toBe('neutral');
  });
});

describe('construirMeses', () => {
  const lista = [
    lembrete(1, 2026, 10, 19, 'ENVIADO', { referencia: 'INICIO' }),
    lembrete(2, 2026, 10, 21, 'PULADO', { referencia: 'INICIO', dias: 2, motivo: 'JA_PASSOU' }),
    lembrete(3, 2026, 10, 23, 'PENDENTE', { dias: -1 }),
    lembrete(4, 2026, 10, 26, 'FALHOU'),
    lembrete(5, 2026, 11, 3, 'CANCELADO', { dias: 3 }),
  ];

  it('mostra só os meses que têm lembrete ou o prazo, em ordem', () => {
    const meses = construirMeses(lista, '2026-10-26', '2026-10-20');
    expect(meses.map((m) => m.chave)).toEqual(['2026-10', '2026-11']);
    expect(meses[0].titulo).toBe('Outubro de 2026');
    expect(construirMeses([], '2026-12-05', '2026-10-20').map((m) => m.chave)).toEqual(['2026-12']);
  });

  it('um ano de distância não vira doze calendários', () => {
    const longe = [lembrete(1, 2026, 10, 19, 'ENVIADO'), lembrete(2, 2027, 10, 20, 'PENDENTE')];
    expect(construirMeses(longe, '2027-10-21', '2026-10-20').map((m) => m.chave)).toEqual(['2026-10', '2027-10']);
  });

  it('as semanas começam no domingo e fecham completas, com vazios no começo e no fim', () => {
    const [outubro] = construirMeses(lista, '2026-10-26', '2026-10-20');
    // 1º de outubro de 2026 é quinta-feira: quatro vazios antes (dom a qua)
    expect(outubro.celulas.slice(0, 4)).toEqual([null, null, null, null]);
    expect(outubro.celulas[4]?.dia).toBe(1);
    expect(outubro.celulas.filter((c) => c !== null)).toHaveLength(31);
    expect(outubro.celulas.length % 7).toBe(0);
  });

  it('cada dia leva a cor do status, os pontos e a hora do lembrete', () => {
    const [outubro, novembro] = construirMeses(lista, '2026-10-26', '2026-10-20');
    const dia = (mes: typeof outubro, n: number) => mes.celulas.find((c) => c?.dia === n)!;
    expect(dia(outubro, 19).tom).toBe('success');
    expect(dia(outubro, 21).tom).toBe('neutral');
    expect(dia(outubro, 23).tom).toBe('info');
    expect(dia(outubro, 26).tom).toBe('danger');
    expect(dia(novembro, 3).tom).toBe('neutral');
    expect(dia(outubro, 22).tom).toBeNull();
    expect(dia(outubro, 23).itens).toHaveLength(1);
    expect(dia(outubro, 23).itens[0].hora).toBe('09:00');
    expect(dia(outubro, 23).extenso).toBe('23 de outubro');
    expect(dia(outubro, 23).completo).toBe('Sexta-feira, 23 de outubro');
  });

  it('marca hoje e o prazo, e o prazo sem lembrete também aparece', () => {
    const [outubro] = construirMeses(lista, '2026-10-26', '2026-10-20');
    expect(outubro.celulas.find((c) => c?.hoje)?.dia).toBe(20);
    expect(outubro.celulas.find((c) => c?.prazo)?.dia).toBe(26);
    const semLembrete = construirMeses([lembrete(1, 2026, 10, 19, 'ENVIADO')], '2026-10-30', '2026-10-20')[0];
    const prazo = semLembrete.celulas.find((c) => c?.prazo)!;
    expect(prazo.itens).toHaveLength(0);
    expect(prazo.tom).toBeNull();
  });

  it('com dois lembretes no mesmo dia, o quadrado leva a cor do que mais pede atenção, e a ordem é a das horas', () => {
    const cedo = lembrete(1, 2026, 10, 19, 'ENVIADO');
    const tarde = lembrete(2, 2026, 10, 19, 'FALHOU', { programadoPara: new Date(2026, 9, 19, 15, 0).toISOString() });
    const pendente = lembrete(3, 2026, 10, 20, 'PENDENTE');
    const envio = lembrete(4, 2026, 10, 20, 'ENVIADO', { programadoPara: new Date(2026, 9, 20, 8, 0).toISOString() });
    const [mes] = construirMeses([tarde, cedo, pendente, envio], '2026-10-30', '2026-10-01');
    const d19 = mes.celulas.find((c) => c?.dia === 19)!;
    const d20 = mes.celulas.find((c) => c?.dia === 20)!;
    expect(d19.tom).toBe('danger');
    expect(d19.itens.map((i) => i.hora)).toEqual(['09:00', '15:00']);
    expect(d20.tom).toBe('info');
    expect(d20.itens.map((i) => i.lembrete.status)).toEqual(['ENVIADO', 'PENDENTE']);
  });
});

describe('rotuloPasso', () => {
  const t = (chave: string, params?: Record<string, unknown>) => `${chave}|${JSON.stringify(params ?? {})}`;

  it('escolhe o texto pelo tipo do passo e usa sempre o número positivo', () => {
    expect(rotuloPasso({ referencia: 'INICIO', dias: 0 }, t)).toBe('solicitacao.lembretes.passoInicio0|{"n":0}');
    expect(rotuloPasso({ referencia: 'INICIO', dias: 2 }, t)).toBe('solicitacao.lembretes.passoInicio|{"n":2}');
    expect(rotuloPasso({ referencia: 'PRAZO', dias: -1 }, t)).toBe('solicitacao.lembretes.passoAntes|{"n":1}');
    expect(rotuloPasso({ referencia: 'PRAZO', dias: 0 }, t)).toBe('solicitacao.lembretes.passoNoPrazo|{}');
    expect(rotuloPasso({ referencia: 'PRAZO', dias: 3 }, t)).toBe('solicitacao.lembretes.passoDepois|{"n":3}');
  });
});
