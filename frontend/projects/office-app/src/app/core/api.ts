import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { ApiError, toApiError } from './api-error';

/** Executa a chamada e devolve o erro já traduzido (`ApiError`) se falhar. */
export async function call<T>(request: Observable<T>): Promise<T> {
  try {
    return await firstValueFrom(request);
  } catch (error) {
    throw toApiError(error) satisfies ApiError;
  }
}

// ---------------------------------------------------------------- clientes

export type Canal = 'EMAIL' | 'WHATSAPP';

export interface Contato {
  id: string;
  nome: string;
  email: string | null;
  telefone: string | null;
  canalPreferido: Canal;
  principal: boolean;
  recusouMensagens: boolean;
}

export interface ContatoEntrada {
  nome: string;
  email?: string | null;
  telefone?: string | null;
  canalPreferido?: Canal | null;
  principal?: boolean;
  recusouMensagens?: boolean;
}

export interface Cliente {
  id: string;
  nome: string;
  etiquetas: string[];
  arquivado: boolean;
  contatos: Contato[];
}

export interface ClienteResumo {
  id: string;
  nome: string;
  etiquetas: string[];
  arquivado: boolean;
  totalContatos: number;
  contatoPrincipal: { nome: string; email: string | null; telefone: string | null } | null;
}

export interface Pagina<T> {
  itens: T[];
  total: number;
  pagina: number;
  tamanho: number;
}

export type Situacao = 'ATIVOS' | 'ARQUIVADOS' | 'TODOS';

export interface ClienteBusca {
  busca?: string;
  etiqueta?: string;
  situacao?: Situacao;
  pagina?: number;
  tamanho?: number;
}

export type CampoImportacao = 'nome' | 'etiquetas' | 'contatoNome' | 'email' | 'telefone' | 'canal';
export type Mapeamento = Partial<Record<CampoImportacao, number | null>>;

export interface PreviaImportacao {
  delimitador: string;
  cabecalhos: string[];
  amostra: string[][];
  totalLinhas: number;
  mapeamentoSugerido: Mapeamento;
}

export interface RelatorioImportacao {
  simulacao: boolean;
  totalLinhas: number;
  criados: number;
  atualizados: number;
  iguais: number;
  comErro: number;
  erros: { linha: number; mensagem: string }[];
}

@Injectable({ providedIn: 'root' })
export class ClientsApi {
  private readonly http = inject(HttpClient);

  list(search: ClienteBusca): Promise<Pagina<ClienteResumo>> {
    let params = new HttpParams();
    if (search.busca) params = params.set('busca', search.busca);
    if (search.etiqueta) params = params.set('etiqueta', search.etiqueta);
    params = params.set('situacao', search.situacao ?? 'ATIVOS');
    params = params.set('pagina', search.pagina ?? 0).set('tamanho', search.tamanho ?? 25);
    return call(this.http.get<Pagina<ClienteResumo>>('/api/clientes', { params }));
  }

  tags(): Promise<string[]> {
    return call(this.http.get<string[]>('/api/clientes/etiquetas'));
  }

  get(id: string): Promise<Cliente> {
    return call(this.http.get<Cliente>(`/api/clientes/${id}`));
  }

  create(body: { nome: string; etiquetas: string[]; contatos: ContatoEntrada[] }): Promise<Cliente> {
    return call(this.http.post<Cliente>('/api/clientes', body));
  }

  update(id: string, body: { nome: string; etiquetas: string[] }): Promise<Cliente> {
    return call(this.http.put<Cliente>(`/api/clientes/${id}`, body));
  }

  archive(id: string): Promise<Cliente> {
    return call(this.http.post<Cliente>(`/api/clientes/${id}/arquivar`, {}));
  }

  restore(id: string): Promise<Cliente> {
    return call(this.http.post<Cliente>(`/api/clientes/${id}/restaurar`, {}));
  }

  addContact(id: string, contato: ContatoEntrada): Promise<Cliente> {
    return call(this.http.post<Cliente>(`/api/clientes/${id}/contatos`, contato));
  }

  updateContact(id: string, contactId: string, contato: ContatoEntrada): Promise<Cliente> {
    return call(this.http.put<Cliente>(`/api/clientes/${id}/contatos/${contactId}`, contato));
  }

  deleteContact(id: string, contactId: string): Promise<Cliente> {
    return call(this.http.delete<Cliente>(`/api/clientes/${id}/contatos/${contactId}`));
  }

  previewImport(file: File): Promise<PreviaImportacao> {
    const form = new FormData();
    form.append('arquivo', file);
    return call(this.http.post<PreviaImportacao>('/api/clientes/importacao/previa', form));
  }

  runImport(file: File, mapeamento: Mapeamento, validarApenas: boolean): Promise<RelatorioImportacao> {
    const form = new FormData();
    form.append('arquivo', file);
    form.append('mapeamento', JSON.stringify(mapeamento));
    form.append('validarApenas', String(validarApenas));
    return call(this.http.post<RelatorioImportacao>('/api/clientes/importacao', form));
  }
}

// ----------------------------------------------------------------- modelos

export type TipoItem = 'ARQUIVO' | 'TEXTO' | 'VALOR' | 'DATA' | 'SIM_NAO';

export interface ItemModelo {
  id?: string;
  ordem?: number;
  titulo: string;
  instrucao: string | null;
  tipo: TipoItem;
  obrigatorio: boolean;
  sensivel: boolean;
  pedeArquivoSeSim: boolean;
}

export interface PassoLembrete {
  ref: 'INICIO' | 'PRAZO';
  dias: number;
  alertaContador: boolean;
}

export interface Modelo {
  id: string;
  nome: string;
  descricao: string | null;
  categoria: string;
  prazoPadraoDias: number;
  sequenciaLembretes: PassoLembrete[];
  revisadoPorContador: boolean;
  somenteLeitura: boolean;
  arquivado: boolean;
  origemId: string | null;
  itens: ItemModelo[];
}

export interface ModeloResumo {
  id: string;
  nome: string;
  descricao: string | null;
  categoria: string;
  prazoPadraoDias: number;
  totalItens: number;
  revisadoPorContador: boolean;
  somenteLeitura: boolean;
  arquivado: boolean;
}

export interface ModeloEntrada {
  nome: string;
  descricao: string | null;
  categoria: string;
  prazoPadraoDias: number;
  sequenciaLembretes: PassoLembrete[];
  revisadoPorContador: boolean;
  itens: ItemModelo[];
}

@Injectable({ providedIn: 'root' })
export class TemplatesApi {
  private readonly http = inject(HttpClient);

  list(arquivados: boolean): Promise<ModeloResumo[]> {
    return call(this.http.get<ModeloResumo[]>('/api/modelos', { params: { arquivados } }));
  }

  library(): Promise<ModeloResumo[]> {
    return call(this.http.get<ModeloResumo[]>('/api/modelos/biblioteca'));
  }

  get(id: string): Promise<Modelo> {
    return call(this.http.get<Modelo>(`/api/modelos/${id}`));
  }

  create(body: ModeloEntrada): Promise<Modelo> {
    return call(this.http.post<Modelo>('/api/modelos', body));
  }

  update(id: string, body: ModeloEntrada): Promise<Modelo> {
    return call(this.http.put<Modelo>(`/api/modelos/${id}`, body));
  }

  duplicate(id: string): Promise<Modelo> {
    return call(this.http.post<Modelo>(`/api/modelos/${id}/duplicar`, {}));
  }

  archive(id: string): Promise<Modelo> {
    return call(this.http.post<Modelo>(`/api/modelos/${id}/arquivar`, {}));
  }

  restore(id: string): Promise<Modelo> {
    return call(this.http.post<Modelo>(`/api/modelos/${id}/restaurar`, {}));
  }
}

// ------------------------------------------------------------------ equipe

export type Papel = 'ADMIN' | 'COLAB';

export interface MembroEquipe {
  id: string;
  nome: string;
  email: string;
  papel: Papel;
  doisFatoresAtivo: boolean;
  ultimoAcesso: string | null;
}

export interface ConvitePendente {
  id: string;
  email: string;
  papel: Papel;
  expiraEm: string;
  criadoEm: string;
}

export interface ConviteCriado {
  id: string;
  email: string;
  papel: Papel;
  expiraEm: string;
  link: string;
  emailEnviado: boolean;
}

export interface InfoConvite {
  escritorioNome: string;
  email: string;
  papel: Papel;
}

@Injectable({ providedIn: 'root' })
export class TeamApi {
  private readonly http = inject(HttpClient);

  team(): Promise<{ usuarios: MembroEquipe[]; convites: ConvitePendente[] }> {
    return call(this.http.get<{ usuarios: MembroEquipe[]; convites: ConvitePendente[] }>('/api/usuarios'));
  }

  invite(email: string, papel: Papel): Promise<ConviteCriado> {
    return call(this.http.post<ConviteCriado>('/api/usuarios/convites', { email, papel }));
  }

  revoke(id: string): Promise<void> {
    return call(this.http.delete<void>(`/api/usuarios/convites/${id}`));
  }

  inviteInfo(token: string): Promise<InfoConvite> {
    return call(this.http.get<InfoConvite>(`/api/convites/${token}`));
  }
}
