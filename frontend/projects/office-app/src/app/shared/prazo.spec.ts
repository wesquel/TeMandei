import { diasEntre } from './formato';
import { dataBr, isoDe, prazoPermitido, somarDias } from './prazo';

describe('prazo', () => {
  it('escreve a data do computador no calendário local, com zeros à esquerda', () => {
    expect(isoDe(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(isoDe(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
  });

  it('soma dias atravessando mês, ano e ano bissexto', () => {
    expect(somarDias('2026-10-31', 1)).toBe('2026-11-01');
    expect(somarDias('2026-12-25', 10)).toBe('2027-01-04');
    expect(somarDias('2028-02-28', 1)).toBe('2028-02-29');
    expect(somarDias('2026-11-01', -1)).toBe('2026-10-31');
  });

  it('soma dias sem escorregar no horário de verão (a conta é em UTC)', () => {
    expect(somarDias('2026-10-17', 1)).toBe('2026-10-18');
    expect(somarDias('2026-02-14', 7)).toBe('2026-02-21');
  });

  it('somar e contar são inversas: o atraso de um prazo 100 dias atrás é 100', () => {
    const hoje = '2026-10-31';
    const prazo = somarDias(hoje, -100);
    expect(diasEntre(prazo, hoje)).toBe(100);
    expect(diasEntre(hoje, hoje)).toBe(0);
  });

  it('formata como dia/mês/ano e deixa passar o que não é data', () => {
    expect(dataBr('2026-10-31')).toBe('31/10/2026');
    expect(dataBr('')).toBe('');
  });

  it('só libera datas entre hoje e o limite, inclusive', () => {
    const hoje = '2026-10-31';
    const limite = somarDias(hoje, 365);
    expect(prazoPermitido(hoje, hoje, limite)).toBe(true);
    expect(prazoPermitido(limite, hoje, limite)).toBe(true);
    expect(prazoPermitido('2026-10-30', hoje, limite)).toBe(false);
    expect(prazoPermitido(somarDias(limite, 1), hoje, limite)).toBe(false);
    expect(prazoPermitido('', hoje, limite)).toBe(false);
    expect(prazoPermitido('31/10/2026', hoje, limite)).toBe(false);
  });

  it('recusa uma data malformada em vez de calcular com lixo', () => {
    expect(() => somarDias('31/10/2026', 1)).toThrow();
  });
});
