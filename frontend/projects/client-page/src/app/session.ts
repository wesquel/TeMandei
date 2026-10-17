import { Injectable, signal } from '@angular/core';
import { ApiError, PublicRequest, RequestApi } from './api';

export type PageState = 'carregando' | 'ok' | 'invalido' | 'erro';

/** O token do link é o último trecho de /r/<token>. */
function tokenFromPath(path: string): string {
  const parts = path.split('/').filter(Boolean);
  const at = parts.indexOf('r');
  return at >= 0 && parts[at + 1] ? parts[at + 1] : '';
}

/** Estado da página: a solicitação atual e o resultado da última operação. Toda resposta da API traz a tela inteira. */
@Injectable({ providedIn: 'root' })
export class Session {
  readonly token = tokenFromPath(location.pathname);
  readonly api = new RequestApi(this.token);
  readonly view = signal<PublicRequest | null>(null);
  readonly state = signal<PageState>('carregando');
  readonly notice = signal<string | null>(null);

  async load(): Promise<void> {
    if (!this.token) {
      this.state.set('invalido');
      return;
    }
    this.state.set('carregando');
    try {
      this.view.set(await this.api.view());
      this.state.set('ok');
    } catch (error) {
      this.state.set(error instanceof ApiError && error.status === 404 ? 'invalido' : 'erro');
      this.notice.set(this.messageOf(error));
    }
  }

  /** Executa uma operação que devolve a tela completa. Retorna a mensagem de erro, ou null se deu certo. */
  async apply(operation: () => Promise<PublicRequest>): Promise<string | null> {
    try {
      this.view.set(await operation());
      this.notice.set(null);
      return null;
    } catch (error) {
      return this.messageOf(error);
    }
  }

  messageOf(error: unknown): string {
    if (error instanceof ApiError) {
      if (error.code === 'LINK_INVALIDO') {
        this.state.set('invalido');
      }
      return error.message;
    }
    return 'Algo deu errado. Tente de novo em instantes.';
  }
}
