import { HttpErrorResponse } from '@angular/common/http';

/** Erro da API (ProblemDetail): `detail` vem em português e pode ser exibido ao usuário. */
export interface ApiError {
  status: number;
  code: string;
  detail: string;
  campos: Record<string, string>;
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof HttpErrorResponse) {
    const body = error.error as Partial<{ code: string; detail: string; campos: Record<string, string> }> | null;
    if (body && typeof body === 'object' && body.detail) {
      return { status: error.status, code: body.code ?? 'ERRO', detail: body.detail, campos: body.campos ?? {} };
    }
    if (error.status === 0) {
      return { status: 0, code: 'SEM_CONEXAO', detail: 'Não foi possível conectar ao servidor. Verifique sua conexão.', campos: {} };
    }
    if (error.status === 401) {
      return { status: 401, code: 'NAO_AUTORIZADO', detail: 'Acesso não autorizado.', campos: {} };
    }
    if (error.status === 403) {
      return { status: 403, code: 'PROIBIDO', detail: 'Sua sessão expirou. Entre novamente.', campos: {} };
    }
  }
  return { status: 500, code: 'ERRO', detail: 'Algo deu errado. Tente novamente em instantes.', campos: {} };
}
