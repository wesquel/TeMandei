import { diaCurto, diasEntre, iniciais, ipAmigavel, tempoRelativo } from './formato';

describe('formato', () => {
  it('iniciais: duas letras do primeiro e do último nome', () => {
    expect(iniciais('Ana Souza')).toBe('AS');
    expect(iniciais('ana maria da silva')).toBe('AS');
    expect(iniciais('Beatriz')).toBe('BE');
    expect(iniciais('   ')).toBe('?');
  });

  it('tempoRelativo: do "agora mesmo" a "ontem" e depois a data', () => {
    const agora = new Date('2026-10-18T12:00:00Z').getTime();
    const antes = (segundos: number) => new Date(agora - segundos * 1000).toISOString();
    expect(tempoRelativo(antes(10), agora)).toBe('agora mesmo');
    expect(tempoRelativo(antes(5 * 60), agora)).toBe('há 5 min');
    expect(tempoRelativo(antes(3600), agora)).toBe('há 1 hora');
    expect(tempoRelativo(antes(3 * 3600), agora)).toBe('há 3 horas');
    expect(tempoRelativo(antes(30 * 3600), agora)).toBe('ontem');
    expect(tempoRelativo(antes(3 * 86400), agora)).toBe('há 3 dias');
    expect(tempoRelativo(antes(20 * 86400), agora)).toMatch(/\d{2}\/\d{2}\/\d{4}/);
  });

  it('ipAmigavel: a própria máquina vira "este computador"', () => {
    expect(ipAmigavel('0:0:0:0:0:0:0:1')).toBe('este computador');
    expect(ipAmigavel('127.0.0.1')).toBe('este computador');
    expect(ipAmigavel('200.1.2.3')).toBe('200.1.2.3');
    expect(ipAmigavel('')).toBe('');
  });

  it('diaCurto: dia da semana e data', () => {
    expect(diaCurto('2026-10-19')).toBe('seg 19/10');
    expect(diaCurto('2026-11-03')).toBe('ter 03/11');
  });

  it('diasEntre conta datas, não horas', () => {
    expect(diasEntre('2026-10-18', '2026-10-25')).toBe(7);
    expect(diasEntre('2026-10-25', '2026-10-18')).toBe(-7);
    expect(diasEntre('2026-03-01', '2026-04-01')).toBe(31);
  });
});
