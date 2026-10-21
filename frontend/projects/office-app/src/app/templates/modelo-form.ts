import { FormControl, FormGroup, NonNullableFormBuilder, Validators } from '@angular/forms';
import { ItemBase, ItemModelo, ModeloEntrada, PassoLembrete, TipoItem } from '../core/api';

/** Formulário de um item do modelo: o que a pessoa edita na linha e em "Mais opções". */
export type ItemForm = FormGroup<{
  titulo: FormControl<string>;
  instrucao: FormControl<string>;
  porQue: FormControl<string>;
  exemplo: FormControl<string>;
  opcoesNaoSeAplica: FormControl<string[]>;
  tipo: FormControl<TipoItem>;
  obrigatorio: FormControl<boolean>;
  sensivel: FormControl<boolean>;
  pedeArquivoSeSim: FormControl<boolean>;
}>;

export const CATEGORIAS = ['IRPF', 'FECHAMENTO_MENSAL', 'ADMISSAO', 'ABERTURA_EMPRESA', 'OUTRO'];
export const TIPOS: TipoItem[] = ['ARQUIVO', 'TEXTO', 'VALOR', 'DATA', 'SIM_NAO'];
export const MAX_OPCOES = 6;
export const MAX_ITENS = 100;
export const MAX_LEMBRETES = 10;

/** O que cada categoria já traz ao começar: o prazo mais comum e a sequência de lembretes padrão. */
export const PRAZO_DA_CATEGORIA: Record<string, number> = {
  IRPF: 15,
  FECHAMENTO_MENSAL: 5,
  ADMISSAO: 3,
  ABERTURA_EMPRESA: 7,
  OUTRO: 5,
};

export type IdPredefinicao = 'NENHUM' | 'SUAVE' | 'PADRAO' | 'INTENSIVO';

const passo = (ref: 'INICIO' | 'PRAZO', dias: number, alertaContador = false): PassoLembrete => ({ ref, dias, alertaContador });

/** Predefinições de lembretes: o ritmo de insistência, sem a pessoa montar passo a passo. */
export const PREDEFINICOES: { id: IdPredefinicao; passos: PassoLembrete[] }[] = [
  { id: 'NENHUM', passos: [] },
  { id: 'SUAVE', passos: [passo('PRAZO', -1), passo('PRAZO', 0), passo('PRAZO', 3, true)] },
  {
    id: 'PADRAO',
    passos: [passo('INICIO', 0), passo('INICIO', 2), passo('PRAZO', -1), passo('PRAZO', 0), passo('PRAZO', 1), passo('PRAZO', 3, true)],
  },
  {
    id: 'INTENSIVO',
    passos: [
      passo('INICIO', 0), passo('INICIO', 1), passo('INICIO', 3), passo('PRAZO', -2), passo('PRAZO', -1),
      passo('PRAZO', 0), passo('PRAZO', 1), passo('PRAZO', 2), passo('PRAZO', 3, true),
    ],
  },
];

export function passosDa(id: IdPredefinicao): PassoLembrete[] {
  return (PREDEFINICOES.find((p) => p.id === id)?.passos ?? []).map((p) => ({ ...p }));
}

/** Qual predefinição a sequência é (na ordem em que está), ou nenhuma se foi personalizada. */
export function predefinicaoDe(passos: PassoLembrete[]): IdPredefinicao | null {
  const chave = (lista: PassoLembrete[]) => lista.map((p) => `${p.ref}:${p.dias}:${p.alertaContador}`).join('|');
  return PREDEFINICOES.find((p) => chave(p.passos) === chave(passos))?.id ?? null;
}

/** Distância do passo até o prazo, para colocar a sequência em ordem de calendário. */
export function posicaoDoPasso(p: PassoLembrete, prazoDias: number): number {
  return p.ref === 'INICIO' ? p.dias : prazoDias + p.dias;
}

export function ordenarPassos(passos: PassoLembrete[], prazoDias: number): PassoLembrete[] {
  return passos
    .map((p, i) => ({ p, i }))
    .sort((a, b) => posicaoDoPasso(a.p, prazoDias) - posicaoDoPasso(b.p, prazoDias) || a.i - b.i)
    .map((x) => x.p);
}

export function novoItemForm(fb: NonNullableFormBuilder, item?: Partial<ItemModelo>): ItemForm {
  return fb.group({
    titulo: [item?.titulo ?? '', [Validators.required, Validators.maxLength(200)]],
    instrucao: [item?.instrucao ?? ''],
    porQue: [item?.porQue ?? ''],
    exemplo: [item?.exemplo ?? ''],
    opcoesNaoSeAplica: [item?.opcoesNaoSeAplica ?? ([] as string[])],
    tipo: [item?.tipo ?? ('ARQUIVO' as TipoItem)],
    obrigatorio: [item?.obrigatorio ?? true],
    sensivel: [item?.sensivel ?? false],
    pedeArquivoSeSim: [item?.pedeArquivoSeSim ?? false],
  });
}

/** O item do catálogo como entra no modelo (sem os campos do catálogo: origem, categoria, sugerido). */
export function itemDoCatalogo(base: ItemBase): ItemModelo {
  return {
    titulo: base.titulo,
    instrucao: base.instrucao,
    porQue: base.porQue,
    exemplo: base.exemplo,
    opcoesNaoSeAplica: [...base.opcoesNaoSeAplica],
    tipo: base.tipo,
    obrigatorio: base.obrigatorio,
    sensivel: base.sensivel,
    pedeArquivoSeSim: base.pedeArquivoSeSim,
  };
}

export function itemDoForm(item: ItemForm): ItemModelo {
  const v = item.getRawValue();
  return {
    titulo: v.titulo.trim(),
    instrucao: v.instrucao.trim() || null,
    porQue: v.porQue.trim() || null,
    exemplo: v.exemplo.trim() || null,
    opcoesNaoSeAplica: v.opcoesNaoSeAplica,
    tipo: v.tipo,
    obrigatorio: v.obrigatorio,
    sensivel: v.sensivel,
    pedeArquivoSeSim: v.tipo === 'SIM_NAO' && v.pedeArquivoSeSim,
  };
}

/** Minúsculas e sem acento: a busca acha "Comprovante de residência" digitando "residencia". */
export function normalizar(texto: string | null | undefined): string {
  return (texto ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

/** Mesma regra da busca do servidor: cada palavra precisa estar no título ou na instrução, em qualquer ordem. */
export function filtrarCatalogo(itens: ItemBase[], busca: string): ItemBase[] {
  const palavras = normalizar(busca).split(/\s+/).filter(Boolean);
  if (palavras.length === 0) {
    return itens;
  }
  return itens.filter((i) => {
    const texto = `${normalizar(i.titulo)} ${normalizar(i.instrucao)}`;
    return palavras.every((w) => texto.includes(w));
  });
}

/** Uma linha por item: "Holerite dos últimos 3 meses" vira um item de arquivo obrigatório. */
export function itensDeUmaLista(texto: string): ItemModelo[] {
  const vistos = new Set<string>();
  const itens: ItemModelo[] = [];
  for (const linha of texto.split(/\r?\n/)) {
    const titulo = linha.replace(/^\s*(?:\d+[.)]|[-•*])\s+/, '').trim().slice(0, 200);
    if (titulo && !vistos.has(normalizar(titulo))) {
      vistos.add(normalizar(titulo));
      itens.push({
        titulo, instrucao: null, porQue: null, exemplo: null, opcoesNaoSeAplica: [], tipo: 'ARQUIVO', obrigatorio: true,
        sensivel: false, pedeArquivoSeSim: false,
      });
    }
  }
  return itens;
}

// ----------------------------------------------------------------- rascunho no navegador

const CHAVE_RASCUNHO = 'temandei.modelo.rascunho';

export interface Rascunho {
  salvoEm: string;
  entrada: ModeloEntrada;
}

export function lerRascunho(): Rascunho | null {
  try {
    const bruto = localStorage.getItem(CHAVE_RASCUNHO);
    return bruto ? (JSON.parse(bruto) as Rascunho) : null;
  } catch {
    return null;
  }
}

export function guardarRascunho(entrada: ModeloEntrada): void {
  try {
    localStorage.setItem(CHAVE_RASCUNHO, JSON.stringify({ salvoEm: new Date().toISOString(), entrada } satisfies Rascunho));
  } catch {
    // sem armazenamento (janela privativa, por exemplo): o rascunho é só uma comodidade
  }
}

export function apagarRascunho(): void {
  try {
    localStorage.removeItem(CHAVE_RASCUNHO);
  } catch {
    // idem
  }
}

/** Um rascunho só vale a pena guardar se a pessoa já escreveu alguma coisa. */
export function entradaTemConteudo(entrada: ModeloEntrada): boolean {
  return entrada.nome.trim() !== '' || entrada.itens.length > 0;
}
