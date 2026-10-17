import { Injectable, computed, signal } from '@angular/core';
import { ApiError, PublicItem, PublicRequest, RequestApi } from './api';

export type PageState = 'carregando' | 'ok' | 'invalido' | 'erro';
/** lista = visão geral; passo = um item por vez; fim = "o obrigatório está pronto". */
export type Screen = 'lista' | 'passo' | 'fim';

/** O token do link é o último trecho de /r/<token>. */
function tokenFromPath(path: string): string {
  const parts = path.split('/').filter(Boolean);
  const at = parts.indexOf('r');
  return at >= 0 && parts[at + 1] ? parts[at + 1] : '';
}

interface NavState {
  screen: Screen;
  id: string | null;
}

/**
 * Estado da página: a solicitação atual, o resultado da última operação e em que tela o cliente está. Toda resposta da API
 * traz a tela inteira. A navegação usa o histórico do navegador, para o botão "voltar" do celular fazer o que a pessoa espera
 * em vez de sair da página.
 */
@Injectable({ providedIn: 'root' })
export class Session {
  readonly token = tokenFromPath(location.pathname);
  readonly api = new RequestApi(this.token);
  readonly view = signal<PublicRequest | null>(null);
  readonly state = signal<PageState>('carregando');
  readonly notice = signal<string | null>(null);
  readonly screen = signal<Screen>('lista');
  readonly currentId = signal<string | null>(null);

  /** Obrigatórios primeiro, depois os opcionais: é a ordem do fluxo. */
  readonly required = computed(() => (this.view()?.itens ?? []).filter((i) => i.obrigatorio));
  readonly optional = computed(() => (this.view()?.itens ?? []).filter((i) => !i.obrigatorio));
  readonly current = computed(() => this.view()?.itens.find((i) => i.id === this.currentId()) ?? null);
  /** Próximo passo da pessoa: correção pedida primeiro, depois o obrigatório pendente, depois o opcional. */
  readonly nextAction = computed<PublicItem | null>(() => {
    const required = this.required();
    return (
      required.find((i) => i.status === 'CORRECAO_PEDIDA') ??
      required.find((i) => i.status === 'PENDENTE') ??
      this.optional().find((i) => i.status === 'PENDENTE' || i.status === 'CORRECAO_PEDIDA') ??
      null
    );
  });
  readonly pendingRequired = computed(() => this.required().filter(needsAction).length);
  readonly pendingOptional = computed(() => this.optional().filter(needsAction).length);

  constructor() {
    window.addEventListener('popstate', (event) => {
      const state = event.state as NavState | null;
      this.screen.set(state?.screen ?? 'lista');
      this.currentId.set(state?.id ?? null);
      window.scrollTo(0, 0);
    });
  }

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

  // ------------------------------------------------------------------ navegação

  /** Vai para uma tela. `replace` troca a entrada atual do histórico (passo a passo não empilha). */
  go(screen: Screen, id: string | null = null, replace = false): void {
    this.screen.set(screen);
    this.currentId.set(id);
    const state: NavState = { screen, id };
    if (replace) {
      history.replaceState(state, '');
    } else {
      history.pushState(state, '');
    }
    window.scrollTo(0, 0);
  }

  open(item: PublicItem): void {
    this.go('passo', item.id);
  }

  /** Começa ou continua: leva ao próximo item que pede ação, ou à tela de conclusão. */
  continue(): void {
    const next = this.nextAction();
    if (next) {
      this.go('passo', next.id);
    } else {
      this.go('fim');
    }
  }

  /** Depois de resolver um item: o próximo do mesmo grupo; acabou o grupo, vai para a conclusão (ou a lista). */
  advance(): void {
    const item = this.current();
    if (!item) {
      this.go('lista', null, true);
      return;
    }
    const group = item.obrigatorio ? this.required() : this.optional();
    const pending = group.filter((i) => i.id !== item.id && needsAction(i));
    const next = pending.find((i) => i.ordem > item.ordem) ?? pending[0];
    if (next) {
      this.go('passo', next.id, true);
    } else {
      this.go(item.obrigatorio ? 'fim' : 'lista', null, true);
    }
  }

  // --------------------------------------------------------------------- API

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

/** O item ainda pede algo do cliente: nada enviado ou correção pedida. */
export function needsAction(item: PublicItem): boolean {
  return item.status === 'PENDENTE' || item.status === 'CORRECAO_PEDIDA';
}

/** O cliente já deu o que o item pedia (o escritório pode ainda não ter conferido). */
export function isProvided(item: PublicItem): boolean {
  return item.status === 'ENVIADO' || item.status === 'ACEITO' || item.status === 'NAO_SE_APLICA';
}
