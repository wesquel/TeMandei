import { Injectable, computed, signal } from '@angular/core';
import { ApiError, PublicItem, PublicRequest, RequestApi } from './api';

export type PageState = 'carregando' | 'ok' | 'invalido' | 'erro';
/** lista = visão geral; passo = um item por vez; slides = apresentação (boas-vindas, explicação de cada etapa, agradecimento). */
export type Screen = 'lista' | 'passo' | 'slides';
/**
 * ola: boas-vindas e como vai ser · obrigatorios: explicação da etapa dos obrigatórios · obrigado: agradecimento ao
 * terminar os obrigatórios · opcionais: explicação da etapa dos opcionais · correcoes: o que o escritório pediu para corrigir
 * · pendencias: obrigatórios que foram pulados.
 */
export type SlideKey = 'ola' | 'obrigatorios' | 'obrigado' | 'opcionais' | 'correcoes' | 'pendencias';

/** O token do link é o último trecho de /r/<token>. */
function tokenFromPath(path: string): string {
  const parts = path.split('/').filter(Boolean);
  const at = parts.indexOf('r');
  return at >= 0 && parts[at + 1] ? parts[at + 1] : '';
}

interface NavState {
  screen: Screen;
  id: string | null;
  deck?: SlideKey[];
  index?: number;
}

/**
 * Estado da página: a solicitação atual, o resultado da última operação e em que tela o cliente está. Toda resposta da API
 * traz a tela inteira. A navegação usa o histórico do navegador, para o botão "voltar" do celular fazer o que a pessoa espera
 * em vez de sair da página.
 *
 * Os slides de explicação só aparecem quando a etapa ainda não foi tocada: quem abre o link sem ter enviado nada vê a
 * boas-vindas e a explicação dos obrigatórios; quem já terminou os obrigatórios e não mexeu nos opcionais vê a explicação dos
 * opcionais; quem já está no meio de uma etapa cai direto na visão geral.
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
  readonly deck = signal<SlideKey[]>([]);
  readonly slideIndex = signal(0);

  /** Obrigatórios primeiro, depois os opcionais: é a ordem do fluxo. */
  readonly required = computed(() => (this.view()?.itens ?? []).filter((i) => i.obrigatorio));
  readonly optional = computed(() => (this.view()?.itens ?? []).filter((i) => !i.obrigatorio));
  readonly current = computed(() => this.view()?.itens.find((i) => i.id === this.currentId()) ?? null);
  /** Itens em que o escritório pediu correção, obrigatórios ou opcionais: nunca podem passar batido. */
  readonly corrections = computed(() => (this.view()?.itens ?? []).filter((i) => i.status === 'CORRECAO_PEDIDA'));
  /** Próximo passo da pessoa: correção pedida primeiro, depois o obrigatório pendente, depois o opcional. */
  readonly nextAction = computed<PublicItem | null>(
    () =>
      this.corrections()[0] ??
      this.required().find((i) => i.status === 'PENDENTE') ??
      this.optional().find((i) => i.status === 'PENDENTE') ??
      null,
  );
  readonly pendingRequired = computed(() => this.required().filter(needsAction).length);
  readonly pendingOptional = computed(() => this.optional().filter(needsAction).length);

  constructor() {
    window.addEventListener('popstate', (event) => {
      const state = event.state as NavState | null;
      this.screen.set(state?.screen ?? 'lista');
      this.currentId.set(state?.id ?? null);
      this.deck.set(state?.deck ?? []);
      this.slideIndex.set(state?.index ?? 0);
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
      this.start();
    } catch (error) {
      this.state.set(error instanceof ApiError && error.status === 404 ? 'invalido' : 'erro');
      this.notice.set(this.messageOf(error));
    }
  }

  /** Decide a primeira tela: slides se a etapa ainda não foi tocada, senão a visão geral. */
  private start(): void {
    const deck = this.initialDeck();
    if (deck) {
      this.screen.set('slides');
      this.deck.set(deck);
      this.slideIndex.set(0);
      history.replaceState({ screen: 'slides', id: null, deck, index: 0 } satisfies NavState, '');
    } else {
      this.screen.set('lista');
      history.replaceState({ screen: 'lista', id: null } satisfies NavState, '');
    }
  }

  private initialDeck(): SlideKey[] | null {
    const view = this.view();
    if (!view || view.status === 'CONCLUIDA' || this.corrections().length > 0) {
      return null;
    }
    const required = this.required();
    if (required.length > 0 && untouched(required)) {
      return ['ola', 'obrigatorios'];
    }
    if (untouched(this.optional()) && this.pendingRequired() === 0) {
      return required.length === 0 ? ['ola', 'opcionais'] : ['opcionais'];
    }
    return null;
  }

  // ------------------------------------------------------------------ navegação

  /** Vai para uma tela. `replace` troca a entrada atual do histórico (passo a passo não empilha). */
  go(screen: Screen, id: string | null = null, replace = false): void {
    this.screen.set(screen);
    this.currentId.set(id);
    this.commit({ screen, id }, replace);
  }

  showSlides(deck: SlideKey[], replace = false): void {
    this.screen.set('slides');
    this.currentId.set(null);
    this.deck.set(deck);
    this.slideIndex.set(0);
    this.commit({ screen: 'slides', id: null, deck, index: 0 }, replace);
  }

  /** Muda de slide sem empilhar histórico, mas guardando a posição para o "voltar" do navegador. */
  setSlide(index: number): void {
    this.slideIndex.set(index);
    history.replaceState({ screen: 'slides', id: null, deck: this.deck(), index } satisfies NavState, '');
  }

  private commit(state: NavState, replace: boolean): void {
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

  /** Começa ou continua: leva ao próximo item que pede ação (correção primeiro). */
  continue(): void {
    const next = this.nextAction();
    if (next) {
      this.go('passo', next.id);
    } else {
      this.go('lista');
    }
  }

  /** Abre o primeiro item de um grupo que ainda pede algo (ou o primeiro, se nada pede). */
  openGroup(items: PublicItem[]): void {
    const target = items.find((i) => i.status === 'CORRECAO_PEDIDA') ?? items.find(needsAction) ?? items[0];
    if (target) {
      this.go('passo', target.id);
    } else {
      this.go('lista');
    }
  }

  /** Depois de resolver um item: o próximo do mesmo grupo; acabou o grupo, os slides de fechamento (ou a lista). */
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
    } else if (item.obrigatorio) {
      this.showSlides(this.afterRequired(), true);
    } else if (this.corrections().length > 0) {
      this.showSlides(['correcoes'], true);
    } else {
      this.go('lista', null, true);
    }
  }

  /** O que mostrar quando acaba a etapa dos obrigatórios. */
  private afterRequired(): SlideKey[] {
    if (this.pendingRequired() > 0) return ['pendencias'];
    if (this.corrections().length > 0) return ['correcoes'];
    return untouched(this.optional()) ? ['obrigado', 'opcionais'] : ['obrigado'];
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

/** Nenhum item do grupo foi tocado ainda (todos pendentes, sem envio, resposta nem "não se aplica"). */
function untouched(items: PublicItem[]): boolean {
  return items.length > 0 && items.every((i) => i.status === 'PENDENTE');
}

/** O item ainda pede algo do cliente: nada enviado ou correção pedida. */
export function needsAction(item: PublicItem): boolean {
  return item.status === 'PENDENTE' || item.status === 'CORRECAO_PEDIDA';
}

/** O cliente já deu o que o item pedia (o escritório pode ainda não ter conferido). */
export function isProvided(item: PublicItem): boolean {
  return item.status === 'ENVIADO' || item.status === 'ACEITO' || item.status === 'NAO_SE_APLICA';
}
