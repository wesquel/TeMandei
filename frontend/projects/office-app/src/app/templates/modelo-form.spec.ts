import { FormBuilder } from '@angular/forms';
import { ItemBase, PassoLembrete } from '../core/api';
import {
  PREDEFINICOES,
  filtrarCatalogo,
  itemDoForm,
  itensDeUmaLista,
  normalizar,
  novoItemForm,
  ordenarPassos,
  passosDa,
  predefinicaoDe,
} from './modelo-form';

const base = (id: string, titulo: string, instrucao: string | null = null): ItemBase => ({
  id, origem: 'BASE', categoria: 'GERAL', titulo, instrucao, porQue: null, exemplo: null, tipo: 'ARQUIVO', obrigatorio: true,
  sensivel: false, pedeArquivoSeSim: false, opcoesNaoSeAplica: [], sugerido: false, revisadoPorContador: false,
});

describe('busca do catálogo de itens', () => {
  const catalogo = [
    base('1', 'Comprovante de residência'),
    base('2', 'Extratos de todas as contas', 'Baixe no aplicativo do banco'),
    base('3', 'Informe do empregador'),
  ];

  it('ignora acento e maiúscula', () => {
    expect(normalizar('  Residência  ')).toBe('residencia');
    expect(filtrarCatalogo(catalogo, 'RESIDENCIA').map((i) => i.id)).toEqual(['1']);
  });

  it('exige todas as palavras, em qualquer ordem', () => {
    expect(filtrarCatalogo(catalogo, 'residencia comprovante').map((i) => i.id)).toEqual(['1']);
    expect(filtrarCatalogo(catalogo, 'comprovante banco')).toEqual([]);
  });

  it('procura também na instrução', () => {
    expect(filtrarCatalogo(catalogo, 'aplicativo').map((i) => i.id)).toEqual(['2']);
  });

  it('sem busca devolve tudo', () => {
    expect(filtrarCatalogo(catalogo, '   ')).toHaveLength(3);
  });
});

describe('colar uma lista', () => {
  it('uma linha vira um item de arquivo obrigatório, sem numeração, vazios nem repetidos', () => {
    const itens = itensDeUmaLista('1. Holerite\n- Extrato da conta\n\n  \nholerite\n• Certidão');
    expect(itens.map((i) => i.titulo)).toEqual(['Holerite', 'Extrato da conta', 'Certidão']);
    expect(itens.every((i) => i.tipo === 'ARQUIVO' && i.obrigatorio && !i.sensivel)).toBe(true);
  });

  it('aceita fim de linha do Windows e corta títulos longos demais', () => {
    expect(itensDeUmaLista('A\r\nB').map((i) => i.titulo)).toEqual(['A', 'B']);
    expect(itensDeUmaLista('x'.repeat(300))[0].titulo).toHaveLength(200);
  });
});

describe('lembretes', () => {
  it('reconhece as predefinições e diz "personalizado" (null) para o resto', () => {
    for (const p of PREDEFINICOES) {
      expect(predefinicaoDe(passosDa(p.id))).toBe(p.id);
    }
    const alterado = passosDa('PADRAO');
    alterado[1] = { ...alterado[1], dias: 3 };
    expect(predefinicaoDe(alterado)).toBeNull();
  });

  it('a predefinição devolve uma cópia (mexer nela não estraga a original)', () => {
    const copia = passosDa('SUAVE');
    copia[0].dias = 99;
    expect(passosDa('SUAVE')[0].dias).toBe(-1);
  });

  it('ordena pelo calendário: criação, depois o que conta do prazo, com o prazo escolhido', () => {
    const passos: PassoLembrete[] = [
      { ref: 'PRAZO', dias: 3, alertaContador: true },
      { ref: 'INICIO', dias: 2, alertaContador: false },
      { ref: 'PRAZO', dias: -1, alertaContador: false },
      { ref: 'INICIO', dias: 0, alertaContador: false },
    ];
    expect(ordenarPassos(passos, 7).map((p) => `${p.ref}:${p.dias}`)).toEqual(['INICIO:0', 'INICIO:2', 'PRAZO:-1', 'PRAZO:3']);
    // com prazo curto, "1 dia antes do prazo" cai antes de "2 dias depois da criação"
    expect(ordenarPassos(passos, 2).map((p) => `${p.ref}:${p.dias}`)).toEqual(['INICIO:0', 'PRAZO:-1', 'INICIO:2', 'PRAZO:3']);
  });
});

describe('formulário de item', () => {
  const fb = new FormBuilder().nonNullable;

  it('guarda o item aparado, com vazios virando nulo e "pede arquivo" só para sim ou não', () => {
    const form = novoItemForm(fb, { titulo: '  Plano de saúde  ', instrucao: '  ', tipo: 'TEXTO', pedeArquivoSeSim: true });
    expect(itemDoForm(form)).toMatchObject({ titulo: 'Plano de saúde', instrucao: null, tipo: 'TEXTO', pedeArquivoSeSim: false });
    form.controls.tipo.setValue('SIM_NAO');
    form.controls.pedeArquivoSeSim.setValue(true);
    expect(itemDoForm(form).pedeArquivoSeSim).toBe(true);
  });

  it('o título é obrigatório', () => {
    expect(novoItemForm(fb).controls.titulo.invalid).toBe(true);
    expect(novoItemForm(fb, { titulo: 'Algo' }).controls.titulo.valid).toBe(true);
  });
});
