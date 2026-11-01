/**
 * Chamadas à API pública da solicitação. Só `fetch` e `XMLHttpRequest` (para o progresso do envio): a página do
 * cliente final não usa HttpClient nem Router, para manter o pacote pequeno em conexões fracas.
 */

export interface PublicFile {
  id: string;
  nome: string;
  tamanho: number;
}

export type ItemType = 'ARQUIVO' | 'TEXTO' | 'VALOR' | 'DATA' | 'SIM_NAO';
export type ItemStatus = 'PENDENTE' | 'ENVIADO' | 'ACEITO' | 'CORRECAO_PEDIDA' | 'NAO_SE_APLICA';

export interface PublicItem {
  id: string;
  ordem: number;
  titulo: string;
  instrucao: string | null;
  porQue: string | null;
  exemplo: string | null;
  opcoesNaoSeAplica: string[];
  tipo: ItemType;
  obrigatorio: boolean;
  sensivel: boolean;
  pedeArquivoSeSim: boolean;
  status: ItemStatus;
  respostaTexto: string | null;
  respostaValor: number | null;
  respostaData: string | null;
  respostaSimNao: boolean | null;
  motivoNaoSeAplica: string | null;
  motivoCorrecao: string | null;
  arquivos: PublicFile[];
}

export interface PublicRequest {
  escritorioNome: string;
  escritorioTemLogo: boolean;
  titulo: string;
  prazo: string;
  /** Encerrada: o escritório desistiu de cobrar; a pessoa só vê o resumo e não envia mais nada. */
  status: 'ABERTA' | 'PARCIAL' | 'COMPLETA' | 'CONCLUIDA' | 'ENCERRADA';
  clienteNome: string;
  contatoNome: string;
  progresso: { obrigatoriosConcluidos: number; obrigatoriosTotal: number; itensConcluidos: number; itensTotal: number };
  itens: PublicItem[];
  limites: { tamanhoMaximoBytes: number; extensoes: string[]; arquivosPorItem: number };
  /** Retenção do escritório: dias, data em que os arquivos deste pedido serão apagados e se já foram. */
  retencaoDias: number;
  apagarEm: string | null;
  arquivosApagados: boolean;
}

export interface AnswerBody {
  texto?: string;
  valor?: number;
  data?: string;
  simNao?: boolean;
}

export interface UploadStarted {
  arquivoId: string;
  upload: { url: string; metodo: string; cabecalhos: Record<string, string>; expiraEm: string };
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const NETWORK_MESSAGE = 'Não foi possível conectar. Verifique sua internet e tente de novo.';

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'REDE', NETWORK_MESSAGE);
  }
  if (!response.ok) {
    let code = 'ERRO';
    let detail = 'Algo deu errado. Tente de novo em instantes.';
    try {
      const problem = await response.json();
      code = problem.code ?? code;
      detail = problem.detail ?? detail;
    } catch {
      // corpo sem JSON: fica a mensagem genérica
    }
    throw new ApiError(response.status, code, detail);
  }
  return (await response.json()) as T;
}

export class RequestApi {
  private readonly base: string;

  constructor(token: string) {
    this.base = `/api/public/r/${encodeURIComponent(token)}`;
  }

  view(): Promise<PublicRequest> {
    return call('GET', this.base);
  }

  startUpload(itemId: string, nome: string, tamanho: number): Promise<UploadStarted> {
    return call('POST', `${this.base}/itens/${itemId}/envios`, { nome, tamanho });
  }

  completeUpload(itemId: string, fileId: string): Promise<PublicRequest> {
    return call('POST', `${this.base}/itens/${itemId}/envios/${fileId}/concluir`);
  }

  removeFile(itemId: string, fileId: string): Promise<PublicRequest> {
    return call('DELETE', `${this.base}/itens/${itemId}/envios/${fileId}`);
  }

  answer(itemId: string, body: AnswerBody): Promise<PublicRequest> {
    return call('PUT', `${this.base}/itens/${itemId}/resposta`, body);
  }

  notApplicable(itemId: string, motivo: string): Promise<PublicRequest> {
    return call('POST', `${this.base}/itens/${itemId}/nao-se-aplica`, { motivo });
  }
}

/** Envia os bytes direto à URL assinada, informando o progresso (0 a 100). */
export function putFile(
  target: UploadStarted['upload'],
  file: File,
  onProgress: (percent: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', target.url);
    for (const [name, value] of Object.entries(target.cabecalhos)) {
      xhr.setRequestHeader(name, value);
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else if (xhr.status === 403) {
        reject(new ApiError(403, 'URL_INVALIDA', 'O envio expirou. Tente enviar o arquivo de novo.'));
      } else {
        reject(new ApiError(xhr.status, 'ENVIO_FALHOU', 'Não foi possível enviar o arquivo. Tente de novo.'));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, 'REDE', NETWORK_MESSAGE));
    xhr.ontimeout = () => reject(new ApiError(0, 'REDE', NETWORK_MESSAGE));
    xhr.send(file);
  });
}
