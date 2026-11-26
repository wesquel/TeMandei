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
  /** O e-mail devolveu (bounce): os lembretes automáticos pulam este contato até o endereço ser corrigido. */
  emailInvalido: boolean;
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
  porQue: string | null;
  exemplo: string | null;
  opcoesNaoSeAplica: string[];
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

  /** Itens prontos para montar modelos: os do escritório (guardados e já usados) vêm primeiro, depois os de base. */
  itemsBase(filtro: { categoria?: string; busca?: string; sugeridos?: boolean }): Promise<ItemBase[]> {
    const params: Record<string, string | boolean> = {};
    if (filtro.categoria) {
      params['categoria'] = filtro.categoria;
    }
    if (filtro.busca) {
      params['busca'] = filtro.busca;
    }
    if (filtro.sugeridos) {
      params['sugeridos'] = true;
    }
    return call(this.http.get<ItemBase[]>('/api/modelos/itens-base', { params }));
  }

  /** "Guardar nos meus itens". */
  saveOwnItem(item: ItemModelo): Promise<ItemBase> {
    return call(this.http.post<ItemBase>('/api/modelos/itens-base/proprios', item));
  }

  deleteOwnItem(id: string): Promise<void> {
    return call(this.http.delete<void>(`/api/modelos/itens-base/proprios/${id}`));
  }
}

export type OrigemItem = 'BASE' | 'PROPRIO' | 'USADO';

export interface ItemBase {
  id: string;
  origem: OrigemItem;
  categoria: string | null;
  titulo: string;
  instrucao: string | null;
  porQue: string | null;
  exemplo: string | null;
  tipo: TipoItem;
  obrigatorio: boolean;
  sensivel: boolean;
  pedeArquivoSeSim: boolean;
  opcoesNaoSeAplica: string[];
  sugerido: boolean;
  revisadoPorContador: boolean;
}

export interface PassoPrevia {
  ordem: number;
  ref: 'INICIO' | 'PRAZO';
  dias: number;
  alertaContador: boolean;
  data: string;
  hora: number;
  ajuste: 'NENHUM' | 'DIA_UTIL_ANTERIOR' | 'DIA_UTIL_SEGUINTE';
  pulado: 'MESMO_DIA' | 'JA_PASSOU' | null;
}

export interface PreviaLembretes {
  criadaEm: string;
  prazo: string;
  janelaInicio: number;
  janelaFim: number;
  passos: PassoPrevia[];
}

/** Datas reais dos lembretes de um modelo (mesmo planejador da criação de verdade; não grava nada). */
@Injectable({ providedIn: 'root' })
export class ReminderPreviewApi {
  private readonly http = inject(HttpClient);

  preview(prazoDias: number, sequencia: PassoLembrete[], criadaEm?: string): Promise<PreviaLembretes> {
    return call(this.http.post<PreviaLembretes>('/api/lembretes/previa', { prazoDias, sequencia, criadaEm: criadaEm ?? null }));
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
  /** Falso = desativado pelo administrador (não entra e não ocupa vaga do plano). */
  ativo: boolean;
  emailVerificado: boolean;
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

  deactivate(id: string): Promise<void> {
    return call(this.http.post<void>(`/api/usuarios/${id}/desativar`, {}));
  }

  reactivate(id: string): Promise<void> {
    return call(this.http.post<void>(`/api/usuarios/${id}/reativar`, {}));
  }

  inviteInfo(token: string): Promise<InfoConvite> {
    return call(this.http.get<InfoConvite>(`/api/convites/${token}`));
  }
}

// ------------------------------------------------------------ solicitações

/** Encerrada: o escritório desistiu de cobrar sem concluir (dá para reabrir). */
export type StatusSolicitacao = 'ABERTA' | 'PARCIAL' | 'COMPLETA' | 'CONCLUIDA' | 'ENCERRADA';
export type StatusItem = 'PENDENTE' | 'ENVIADO' | 'ACEITO' | 'CORRECAO_PEDIDA' | 'NAO_SE_APLICA';

export interface ProgressoSolicitacao {
  obrigatoriosConcluidos: number;
  obrigatoriosTotal: number;
  itensConcluidos: number;
  itensTotal: number;
}

export interface ResumoSolicitacao {
  id: string;
  titulo: string;
  clienteNome: string;
  prazo: string;
  status: StatusSolicitacao;
  atrasada: boolean;
  /** Atrasada há dias_parada dias ou mais: continua atrasada, mas vai para o grupo "Paradas". */
  parada: boolean;
  obrigatoriosConcluidos: number;
  obrigatoriosTotal: number;
  criadoEm: string;
}

export interface ArquivoSolicitacao {
  id: string;
  nome: string;
  tipo: string;
  tamanho: number;
  status: string;
  enviadoEm: string | null;
  /** Título do item que já recebeu exatamente o mesmo arquivo, se houver. */
  duplicadoDeItem: string | null;
}

export interface ItemSolicitacao {
  id: string;
  ordem: number;
  titulo: string;
  instrucao: string | null;
  porQue: string | null;
  exemplo: string | null;
  opcoesNaoSeAplica: string[];
  tipo: TipoItem;
  obrigatorio: boolean;
  /** Opcional que ficou de fora do pedido ao cliente: só o escritório vê, e pode solicitar depois. */
  solicitado: boolean;
  sensivel: boolean;
  pedeArquivoSeSim: boolean;
  status: StatusItem;
  respostaTexto: string | null;
  respostaValor: number | null;
  respostaData: string | null;
  respostaSimNao: boolean | null;
  motivoNaoSeAplica: string | null;
  motivoCorrecao: string | null;
  /** Quem aceitou (ou pediu correção) e quando; só enquanto o item está aceito ou em correção. */
  decididoPor: string | null;
  decididoEm: string | null;
  arquivos: ArquivoSolicitacao[];
}

export interface EventoSolicitacao {
  tipo: string;
  ator: string;
  criadoEm: string;
  /** Nome de quem fez, quando foi alguém do escritório. */
  atorNome: string | null;
  detalhes: Record<string, unknown>;
}

export interface Solicitacao {
  id: string;
  titulo: string;
  prazo: string;
  status: StatusSolicitacao;
  atrasada: boolean;
  parada: boolean;
  clienteId: string;
  clienteNome: string;
  contatoId: string;
  contatoNome: string;
  criadoEm: string;
  completaEm: string | null;
  /** Quando e por que o escritório encerrou sem concluir (nulos se não está encerrada). */
  encerradaEm: string | null;
  encerradaMotivo: string | null;
  linkAtivo: boolean;
  linkExpiraEm: string | null;
  progresso: ProgressoSolicitacao;
  itens: ItemSolicitacao[];
  eventos: EventoSolicitacao[];
  lembretesPausados: boolean;
  lembretes: Lembrete[];
  /** Quando os arquivos serão apagados pela retenção (nulo se já foram) e quando foram. */
  apagarEm: string | null;
  arquivosApagadosEm: string | null;
}

export type StatusLembrete = 'PENDENTE' | 'ENVIADO' | 'CANCELADO' | 'PULADO' | 'FALHOU';

/** Um passo da sequência de lembretes automáticos: quando sai (ou saiu) e em que pé está. */
export interface Lembrete {
  ordem: number;
  referencia: 'INICIO' | 'PRAZO';
  dias: number;
  programadoPara: string;
  status: StatusLembrete;
  motivo: string | null;
}

/** O link só aparece ao criar ou renovar: o servidor guarda apenas o hash do token. */
export interface SolicitacaoComLink {
  solicitacao: Solicitacao;
  link: string;
  linkExpiraEm: string;
}

/** Resposta do aviso por e-mail: o link só vem quando o aviso gerou um novo. */
export interface AvisoEnviado {
  solicitacao: Solicitacao;
  link: string | null;
  linkExpiraEm: string | null;
}

export interface Aviso {
  itemId?: string | null;
  /** O link atual (conferido no servidor) ou nada. */
  link?: string | null;
  /** Gera um link novo para a mensagem (o atual deixa de funcionar). */
  novoLink?: boolean;
}

export interface NovaSolicitacao {
  clienteId: string;
  contatoId?: string | null;
  modeloId: string;
  titulo?: string | null;
  prazo?: string | null;
  /** Ids dos itens OPCIONAIS do modelo que entram no pedido; omitido = todos. Os outros ficam disponíveis para solicitar depois. */
  opcionaisIncluidos?: string[];
  /** Lembretes automáticos por e-mail seguindo a sequência do modelo; omitido = ligados. */
  lembretesAutomaticos?: boolean;
}

@Injectable({ providedIn: 'root' })
export class RequestsApi {
  private readonly http = inject(HttpClient);

  list(filtro: {
    status?: string;
    situacao?: string;
    busca?: string;
    clienteId?: string;
    pagina?: number;
    tamanho?: number;
  }): Promise<Pagina<ResumoSolicitacao>> {
    let params = new HttpParams();
    if (filtro.status) params = params.set('status', filtro.status);
    if (filtro.situacao) params = params.set('situacao', filtro.situacao);
    if (filtro.busca) params = params.set('busca', filtro.busca);
    if (filtro.clienteId) params = params.set('clienteId', filtro.clienteId);
    params = params.set('pagina', filtro.pagina ?? 0).set('tamanho', filtro.tamanho ?? 25);
    return call(this.http.get<Pagina<ResumoSolicitacao>>('/api/solicitacoes', { params }));
  }

  get(id: string): Promise<Solicitacao> {
    return call(this.http.get<Solicitacao>(`/api/solicitacoes/${id}`));
  }

  create(body: NovaSolicitacao): Promise<SolicitacaoComLink> {
    return call(this.http.post<SolicitacaoComLink>('/api/solicitacoes', body));
  }

  /** O link atual do cliente, sem invalidar nada (409 `LINK_NAO_RECUPERAVEL` se for de uma versão antiga). */
  currentLink(id: string): Promise<SolicitacaoComLink> {
    return call(this.http.get<SolicitacaoComLink>(`/api/solicitacoes/${id}/link`));
  }

  renewLink(id: string): Promise<SolicitacaoComLink> {
    return call(this.http.post<SolicitacaoComLink>(`/api/solicitacoes/${id}/link/renovar`, {}));
  }

  revokeLink(id: string): Promise<Solicitacao> {
    return call(this.http.post<Solicitacao>(`/api/solicitacoes/${id}/link/revogar`, {}));
  }

  acceptItem(id: string, itemId: string): Promise<Solicitacao> {
    return call(this.http.post<Solicitacao>(`/api/solicitacoes/${id}/itens/${itemId}/aceitar`, {}));
  }

  requestCorrection(id: string, itemId: string, motivo: string): Promise<Solicitacao> {
    return call(this.http.post<Solicitacao>(`/api/solicitacoes/${id}/itens/${itemId}/corrigir`, { motivo }));
  }

  reopenItem(id: string, itemId: string): Promise<Solicitacao> {
    return call(this.http.post<Solicitacao>(`/api/solicitacoes/${id}/itens/${itemId}/reabrir`, {}));
  }

  /** Pede ao cliente um opcional que ficou de fora. */
  requestOptional(id: string, itemId: string): Promise<Solicitacao> {
    return call(this.http.post<Solicitacao>(`/api/solicitacoes/${id}/itens/${itemId}/solicitar`, {}));
  }

  /** Um opcional que o cliente ainda não respondeu passa a ser obrigatório. */
  makeRequired(id: string, itemId: string): Promise<Solicitacao> {
    return call(this.http.post<Solicitacao>(`/api/solicitacoes/${id}/itens/${itemId}/obrigatorio`, {}));
  }

  /** Avisa o cliente por e-mail do que falta (um item ou tudo). */
  notifyClient(id: string, aviso: Aviso): Promise<AvisoEnviado> {
    return call(this.http.post<AvisoEnviado>(`/api/solicitacoes/${id}/avisos`, aviso));
  }

  /** Pausa ou retoma os lembretes automáticos desta solicitação. */
  pauseReminders(id: string, pausados: boolean): Promise<Solicitacao> {
    return call(this.http.post<Solicitacao>(`/api/solicitacoes/${id}/lembretes/pausa`, { pausados }));
  }

  acceptAll(id: string): Promise<Solicitacao> {
    return call(this.http.post<Solicitacao>(`/api/solicitacoes/${id}/aceitar-todos`, {}));
  }

  conclude(id: string): Promise<Solicitacao> {
    return call(this.http.post<Solicitacao>(`/api/solicitacoes/${id}/concluir`, {}));
  }

  /** Muda o prazo (prorroga ou antecipa); os lembretes do prazo são refeitos e o link volta a valer. */
  changeDeadline(id: string, prazo: string, motivo: string | null): Promise<Solicitacao> {
    return call(this.http.post<Solicitacao>(`/api/solicitacoes/${id}/prazo`, { prazo, motivo }));
  }

  /** O escritório desiste de cobrar: encerra sem concluir, com motivo. Reversível. */
  close(id: string, motivo: string): Promise<Solicitacao> {
    return call(this.http.post<Solicitacao>(`/api/solicitacoes/${id}/encerrar`, { motivo }));
  }

  /** Desfaz o encerramento; se o prazo já passou, é preciso informar um novo. */
  reopen(id: string, prazo: string | null): Promise<Solicitacao> {
    return call(this.http.post<Solicitacao>(`/api/solicitacoes/${id}/reabrir`, prazo ? { prazo } : {}));
  }

  /** Link de download de 2 minutos; cada chamada fica registrada na trilha. */
  downloadLink(id: string, fileId: string): Promise<{ url: string; expiraEm: string; nome: string }> {
    return call(this.http.post<{ url: string; expiraEm: string; nome: string }>(`/api/solicitacoes/${id}/arquivos/${fileId}/baixar`, {}));
  }

  /** Link de 10 minutos para ver o arquivo no navegador (só PDF e imagens); cada chamada fica registrada na trilha. */
  viewLink(id: string, fileId: string): Promise<{ url: string; expiraEm: string; nome: string }> {
    return call(this.http.post<{ url: string; expiraEm: string; nome: string }>(`/api/solicitacoes/${id}/arquivos/${fileId}/visualizar`, {}));
  }

  markViewed(id: string): Promise<void> {
    return call(this.http.post<void>(`/api/solicitacoes/${id}/visualizada`, {}));
  }

  today(): Promise<Hoje> {
    return call(this.http.get<Hoje>('/api/painel/hoje'));
  }
}

// ------------------------------------------------------------------- painel Hoje

export type Urgencia = 'ATRASADA' | 'REVISAR' | 'HOJE' | 'PRAZO';

export interface ItemHoje {
  id: string;
  titulo: string;
  clienteNome: string;
  prazo: string;
  status: StatusSolicitacao;
  urgencia: Urgencia;
  /** Dias até o prazo; negativo quando atrasada. */
  dias: number;
  obrigatoriosConcluidos: number;
  obrigatoriosTotal: number;
}

export interface Hoje {
  /** `atrasadas` só tem as recentes; as que passaram de `diasParada` dias estão em `paradas`. */
  contagem: { venceHoje: number; atrasadas: number; paraRevisar: number; emAndamento: number; paradas: number };
  precisaDeVoce: ItemHoje[];
  totalSolicitacoes: number;
}

// ------------------------------------------------------------ recorrência e avisos por e-mail

export interface Recorrencia {
  id: string;
  nome: string | null;
  modeloId: string;
  modeloNome: string | null;
  etiqueta: string | null;
  diaDoMes: number;
  prazoDias: number;
  ativa: boolean;
  /** Último mês (AAAA-MM) já gerado. */
  ultimaCompetencia: string | null;
}

export interface RecorrenciaEntrada {
  nome?: string | null;
  modeloId: string;
  etiqueta?: string | null;
  diaDoMes: number;
  prazoDias: number;
  ativa?: boolean;
}

@Injectable({ providedIn: 'root' })
export class RecurrencesApi {
  private readonly http = inject(HttpClient);

  list(): Promise<Recorrencia[]> {
    return call(this.http.get<Recorrencia[]>('/api/recorrencias'));
  }

  create(body: RecorrenciaEntrada): Promise<Recorrencia> {
    return call(this.http.post<Recorrencia>('/api/recorrencias', body));
  }

  update(id: string, body: RecorrenciaEntrada): Promise<Recorrencia> {
    return call(this.http.put<Recorrencia>(`/api/recorrencias/${id}`, body));
  }

  remove(id: string): Promise<void> {
    return call(this.http.delete<void>(`/api/recorrencias/${id}`));
  }
}

/** Uma sessão aberta da conta (o identificador é derivado: o da sessão de verdade nunca chega ao navegador). */
export interface SessaoAtiva {
  id: string;
  dispositivo: string;
  ip: string;
  iniciadaEm: string;
  ultimoAcesso: string;
  atual: boolean;
}

@Injectable({ providedIn: 'root' })
export class SessionsApi {
  private readonly http = inject(HttpClient);

  list(): Promise<SessaoAtiva[]> {
    return call(this.http.get<SessaoAtiva[]>('/api/auth/sessoes'));
  }

  end(id: string): Promise<void> {
    return call(this.http.delete<void>(`/api/auth/sessoes/${id}`));
  }

  endOthers(): Promise<{ encerradas: number }> {
    return call(this.http.post<{ encerradas: number }>('/api/auth/sessoes/encerrar-outras', {}));
  }
}

/** O que o usuário quer receber por e-mail do sistema. */
export interface PreferenciasAvisos {
  avisarConclusao: boolean;
  resumoDiario: boolean;
  dicasInicio: boolean;
  /** Esconder o checklist de primeiros passos da tela inicial (vale em qualquer navegador). */
  checklistDispensado?: boolean;
}

/** Os três primeiros passos do escritório, calculados do que ele já fez. */
export interface PassoOnboarding {
  numero: number;
  codigo: 'CLIENTE' | 'SOLICITACAO' | 'ENVIO';
  feito: boolean;
}

export interface Onboarding {
  passos: PassoOnboarding[];
  completo: boolean;
  proximoPasso: number;
}

@Injectable({ providedIn: 'root' })
export class OnboardingApi {
  private readonly http = inject(HttpClient);

  get(): Promise<Onboarding> {
    return call(this.http.get<Onboarding>('/api/onboarding'));
  }
}

@Injectable({ providedIn: 'root' })
export class NoticePreferencesApi {
  private readonly http = inject(HttpClient);

  get(): Promise<PreferenciasAvisos> {
    return call(this.http.get<PreferenciasAvisos>('/api/conta/notificacoes'));
  }

  save(body: PreferenciasAvisos): Promise<PreferenciasAvisos> {
    return call(this.http.put<PreferenciasAvisos>('/api/conta/notificacoes', body));
  }
}

// ------------------------------------------------------------ configurações do escritório

export interface ConfiguracoesEscritorio {
  nome: string;
  fuso: string;
  diasRetencao: number;
  /** Janela de horas (no fuso do escritório) em que os lembretes podem sair: início inclusive, fim exclusive. */
  lembreteInicio: number;
  lembreteFim: number;
  remetenteNome: string | null;
  responderPara: string | null;
  temLogo: boolean;
  canceladoEm: string | null;
  exclusaoEm: string | null;
  /** Atraso (em dias) a partir do qual uma solicitação vira "parada". */
  diasParada: number;
}

export interface ConfiguracoesEntrada {
  nome: string;
  fuso: string;
  diasRetencao: number;
  lembreteInicio: number;
  lembreteFim: number;
  remetenteNome: string | null;
  responderPara: string | null;
  diasParada?: number;
}

@Injectable({ providedIn: 'root' })
export class OfficeApi {
  private readonly http = inject(HttpClient);

  get(): Promise<ConfiguracoesEscritorio> {
    return call(this.http.get<ConfiguracoesEscritorio>('/api/escritorio'));
  }

  update(body: ConfiguracoesEntrada): Promise<ConfiguracoesEscritorio> {
    return call(this.http.put<ConfiguracoesEscritorio>('/api/escritorio', body));
  }

  uploadLogo(arquivo: File): Promise<ConfiguracoesEscritorio> {
    const dados = new FormData();
    dados.append('arquivo', arquivo, arquivo.name);
    return call(this.http.post<ConfiguracoesEscritorio>('/api/escritorio/logo', dados));
  }

  removeLogo(): Promise<ConfiguracoesEscritorio> {
    return call(this.http.delete<ConfiguracoesEscritorio>('/api/escritorio/logo'));
  }

  /** Pede o cancelamento (30 dias para exportar e depois exclusão total); confirma com a senha. */
  cancel(senha: string): Promise<ConfiguracoesEscritorio> {
    return call(this.http.post<ConfiguracoesEscritorio>('/api/escritorio/cancelamento', { senha }));
  }

  reactivate(): Promise<ConfiguracoesEscritorio> {
    return call(this.http.post<ConfiguracoesEscritorio>('/api/escritorio/reativacao', {}));
  }
}

// ------------------------------------------------------------ assinatura e painel do operador

export type StatusAssinatura = 'TRIAL' | 'ATIVA' | 'ATRASADA' | 'CANCELADA';

export interface Plano {
  codigo: string;
  nome: string;
  precoCentavos: number;
  clientesAtivos: number;
  /** Nulos (ou ausentes) enquanto os planos não limitam usuários e armazenamento (ADR 0040). */
  usuarios?: number | null;
  armazenamentoMb?: number | null;
  /** O que ESTE escritório paga (desconto de fundador vigente); nulo se não há desconto. `precoCentavos` é sempre o da tabela. */
  precoComDescontoCentavos: number | null;
}

/** O desconto do escritório (hoje o de fundador). `ate` é nulo até a primeira cobrança: os meses só começam a contar nela. */
export interface Desconto {
  percentual: number;
  meses: number;
  ate: string | null;
  vigente: boolean;
}

/** Um medidor de uso: `nivel` é OK, AVISO (80%+), NO_LIMITE (100%+) ou ACIMA (passou da tolerância de 10%). */
export interface Medidor {
  usado: number;
  limite: number;
  percentual: number;
  nivel: 'OK' | 'AVISO' | 'NO_LIMITE' | 'ACIMA';
}

export interface Assinatura {
  status: StatusAssinatura;
  /** Trial ou ativa: pode criar solicitações; atrasada e cancelada só leem e exportam. */
  liberada: boolean;
  plano: Plano;
  trialAte: string | null;
  diasDeTrial: number | null;
  proximoVencimento: string | null;
  uso: { clientes: Medidor; usuarios?: Medidor | null; armazenamento?: Medidor | null; competencia: string };
  planos: Plano[];
  eventos: { tipo: string; ocorridoEm: string; resultado: string }[];
  /** Já existe assinatura no Asaas. */
  temGateway: boolean;
  /** Entrou por um código de fundador (teste grátis mais longo). */
  fundador: boolean;
  /** CPF ou CNPJ de cobrança, já formatado; nulo até a pessoa informar. */
  documentoCobranca: string | null;
  /** Este ambiente tem a chave do Asaas. Sem ela só existe o teste grátis. */
  pagamentoDisponivel: boolean;
  /** Desconto de fundador; nulo para quem não é fundador. */
  desconto: Desconto | null;
}

@Injectable({ providedIn: 'root' })
export class BillingApi {
  private readonly http = inject(HttpClient);

  get(): Promise<Assinatura> {
    return call(this.http.get<Assinatura>('/api/assinatura'));
  }

  changePlan(plano: string): Promise<Assinatura> {
    return call(this.http.post<Assinatura>('/api/assinatura/plano', { plano }));
  }

  /** Assina de novo depois de cancelada (fica aguardando o pagamento). */
  resubscribe(plano: string): Promise<Assinatura> {
    return call(this.http.post<Assinatura>('/api/assinatura/reativar', { plano }));
  }

  /** CPF ou CNPJ de cobrança: o Asaas exige para criar a assinatura. */
  saveBillingData(documento: string): Promise<Assinatura> {
    return call(this.http.put<Assinatura>('/api/assinatura/dados-de-cobranca', { documento }));
  }

  /** Cria a assinatura no Asaas; a primeira cobrança vence no último dia do teste grátis. */
  subscribe(plano: string): Promise<Assinatura> {
    return call(this.http.post<Assinatura>('/api/assinatura/assinar', { plano }));
  }

  /** Endereço da fatura em aberto, onde se escolhe Pix, boleto ou cartão. */
  invoiceUrl(): Promise<{ url: string }> {
    return call(this.http.get<{ url: string }>('/api/assinatura/fatura'));
  }

  /** "Já paguei": consulta o Asaas agora, sem esperar o aviso automático. */
  refresh(): Promise<Assinatura> {
    return call(this.http.post<Assinatura>('/api/assinatura/atualizar', {}));
  }
}

export interface ResumoOperador {
  escritorios: number;
  cancelados: number;
  porAssinatura: Record<string, number>;
  porPlano: Record<string, number>;
  trialsVencendoEm3Dias: number;
  mrrCentavos: number;
  armazenamentoTotalBytes: number;
}

export interface EscritorioOperador {
  id: string;
  nome: string;
  criadoEm: string;
  plano: string;
  assinatura: string;
  cancelado: boolean;
  usuarios: number;
  clientesAtivosNoMes: number;
  armazenamentoBytes: number;
  solicitacoes: number;
  ultimaAtividade: string | null;
}

export interface ErrosOperador {
  eventosDoGatewayComErro: number;
  webhooksNaFila: number;
  idadeDoMaisAntigoSegundos: number | null;
  envios7DiasComFalha: number;
  lembretesComFalha: number;
  recentes: { origem: string; tipo: string; detalhe: string; quando: string }[];
}

export interface FunilOperador {
  listaDeEspera: number;
  cadastros: number;
  comCliente: number;
  comSolicitacao: number;
  comClienteQueCompletou: number;
  comSolicitacaoConcluida: number;
  pagantes: number;
}

/** Painel de quem opera o serviço: token próprio (não é usuário de escritório) e só números, nunca conteúdo. */
@Injectable({ providedIn: 'root' })
export class OperatorApi {
  private readonly http = inject(HttpClient);

  summary(token: string): Promise<ResumoOperador> {
    return call(this.http.get<ResumoOperador>('/api/operador/resumo', { headers: { 'X-Operator-Token': token } }));
  }

  offices(token: string): Promise<EscritorioOperador[]> {
    return call(this.http.get<EscritorioOperador[]>('/api/operador/escritorios', { headers: { 'X-Operator-Token': token } }));
  }

  errors(token: string): Promise<ErrosOperador> {
    return call(this.http.get<ErrosOperador>('/api/operador/erros', { headers: { 'X-Operator-Token': token } }));
  }

  funnel(token: string): Promise<FunilOperador> {
    return call(this.http.get<FunilOperador>('/api/operador/funil', { headers: { 'X-Operator-Token': token } }));
  }
}
