import { Injectable, computed, signal } from '@angular/core';
import { ApiError, PublicItem, PublicRequest, RequestApi } from './api';

export type PageState = 'carregando' | 'ok' | 'invalido' | 'erro';

/**
 * ola: boas-vindas e como vai ser · obrigatorios: explicação da etapa dos obrigatórios · item: um documento ou pergunta ·
 * fechamento: fim dos obrigatórios (agradece, ou avisa de itens pulados ou de correções) · opcionais: explicação da etapa dos
 * opcionais · resumo: tudo o que foi pedido e como está.
 */
export type PanelKind = 'ola' | 'obrigatorios' | 'item' | 'fechamento' | 'opcionais' | 'resumo';

/** Uma etapa da fita horizontal: ocupa a tela inteira. */
export interface Panel {
  key: string;
  kind: PanelKind;
  itemId?: string;
}

/** Os três blocos do indicador do topo. */
export type Block = 'inicio' | 'obrigatorios' | 'opcionais';

/** Estado guardado em cada entrada do histórico: a etapa e, se a folha de etapas estava aberta, `sheet`. */
interface HistoryState {
  i?: number;
  sheet?: boolean;
}

/** O token do link é o último trecho de /r/<token>. */
function tokenFromPath(path: string): string {
  const parts = path.split('/').filter(Boolean);
  const at = parts.indexOf('r');
  return at >= 0 && parts[at + 1] ? parts[at + 1] : '';
}

/**
 * Estado da página: a solicitação, o resultado da última operação e em que etapa da fita a pessoa está. Toda resposta da API
 * traz a tela inteira. Cada mudança de etapa entra no histórico do navegador, então "voltar" (inclusive o do celular) volta
 * uma etapa em vez de sair da página.
 *
 * A fita sempre tem a mesma ordem: [boas-vindas e explicação dos obrigatórios] · documentos obrigatórios · fechamento ·
 * [explicação dos opcionais] · documentos opcionais · resumo. As explicações só existem para uma etapa que ainda não foi
 * tocada quando o link é aberto; a primeira etapa mostrada depende de onde a pessoa parou (ver `initialIndex`).
 */
@Injectable({ providedIn: 'root' })
export class Session {
  readonly token = tokenFromPath(location.pathname);
  readonly api = new RequestApi(this.token);
  readonly view = signal<PublicRequest | null>(null);
  readonly state = signal<PageState>('carregando');
  readonly notice = signal<string | null>(null);
  /** Etapa atual da fita. */
  readonly index = signal(0);
  /** Etapa mais à frente a que a pessoa já chegou: até ali ela pode voltar e avançar arrastando o dedo. */
  readonly reached = signal(0);
  readonly sheetOpen = signal(false);
  /** Aviso curto sobre a fita ("Salvo! Indo para o próximo…"). */
  readonly toast = signal<string | null>(null);

  /** Decididas ao abrir o link: as explicações não reaparecem no meio do uso. */
  private readonly introRequired = signal(false);
  private readonly introOptional = signal(false);
  /** Etapas visitadas nesta sessão de histórico, para "voltar" desfazer o último passo em vez de empilhar outro. */
  private trail: number[] = [];

  /** Obrigatórios primeiro, depois os opcionais: é a ordem do fluxo. */
  readonly required = computed(() => (this.view()?.itens ?? []).filter((i) => i.obrigatorio));
  readonly optional = computed(() => (this.view()?.itens ?? []).filter((i) => !i.obrigatorio));
  /** Itens em que o escritório pediu correção, obrigatórios ou opcionais: nunca podem passar batido. */
  readonly corrections = computed(() => (this.view()?.itens ?? []).filter((i) => i.status === 'CORRECAO_PEDIDA'));
  /** Próximo passo da pessoa: correção primeiro, depois o obrigatório pendente, depois o opcional. */
  readonly nextAction = computed<PublicItem | null>(
    () =>
      this.corrections()[0] ??
      this.required().find((i) => i.status === 'PENDENTE') ??
      this.optional().find((i) => i.status === 'PENDENTE') ??
      null,
  );
  readonly pendingRequired = computed(() => this.required().filter(needsAction).length);
  readonly pendingOptional = computed(() => this.optional().filter(needsAction).length);
  /** Concluída ou encerrada pelo escritório: a pessoa só consulta, não envia mais nada. */
  readonly readonly = computed(() => this.view()?.status === 'CONCLUIDA' || this.view()?.status === 'ENCERRADA');

  /** A fita de etapas. Só muda de tamanho se a solicitação mudar de itens. */
  readonly panels = computed<Panel[]>(() => {
    const required = this.required();
    const optional = this.optional();
    const list: Panel[] = [];
    if (this.introRequired() || (required.length === 0 && this.introOptional())) {
      list.push({ key: 'ola', kind: 'ola' });
    }
    if (this.introRequired()) {
      list.push({ key: 'obrigatorios', kind: 'obrigatorios' });
    }
    required.forEach((i) => list.push({ key: i.id, kind: 'item', itemId: i.id }));
    if (required.length > 0) {
      list.push({ key: 'fechamento', kind: 'fechamento' });
    }
    if (this.introOptional() && optional.length > 0) {
      list.push({ key: 'opcionais', kind: 'opcionais' });
    }
    optional.forEach((i) => list.push({ key: i.id, kind: 'item', itemId: i.id }));
    list.push({ key: 'resumo', kind: 'resumo' });
    return list;
  });
  readonly panel = computed(() => this.panels()[this.index()] ?? this.panels()[0]);
  readonly currentItem = computed(() => this.itemOf(this.panel()));
  readonly isFirst = computed(() => this.index() <= 0);
  readonly isLast = computed(() => this.index() >= this.panels().length - 1);

  constructor() {
    window.addEventListener('popstate', (event) => {
      const state = event.state as HistoryState | null;
      const i = Math.min(state?.i ?? this.initialIndex(), this.panels().length - 1);
      this.index.set(i);
      this.sheetOpen.set(!!state?.sheet);
      const at = this.trail.lastIndexOf(i);
      this.trail = at >= 0 ? this.trail.slice(0, at + 1) : [i];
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

  /** Decide quais explicações a fita terá e em que etapa a pessoa começa. */
  private start(): void {
    const open = !this.readonly() && this.corrections().length === 0;
    this.introRequired.set(open && untouched(this.required()));
    this.introOptional.set(open && untouched(this.optional()));
    const start = this.initialIndex();
    this.index.set(start);
    this.reached.set(start);
    this.trail = [start];
    history.replaceState({ i: start } satisfies HistoryState, '');
  }

  /**
   * Onde a pessoa começa: correção pedida primeiro; sem nada enviado, na boas-vindas; no meio dos obrigatórios, no próximo que
   * falta; obrigatórios prontos e nenhum opcional tocado, na explicação dos opcionais; senão, no resumo.
   */
  private initialIndex(): number {
    const panels = this.panels();
    const at = (predicate: (p: Panel) => boolean) => panels.findIndex(predicate);
    const itemAt = (id: string) => at((p) => p.itemId === id);
    if (this.readonly()) return at((p) => p.kind === 'resumo');
    const fix = this.corrections()[0];
    if (fix) return itemAt(fix.id);
    if (this.introRequired()) return 0;
    const pending = this.required().find((i) => i.status === 'PENDENTE');
    if (pending) return itemAt(pending.id);
    const intro = at((p) => p.kind === 'opcionais');
    if (intro >= 0) return intro;
    return at((p) => p.kind === 'resumo');
  }

  itemOf(panel: Panel | undefined): PublicItem | null {
    return panel?.itemId ? (this.view()?.itens.find((i) => i.id === panel.itemId) ?? null) : null;
  }

  // ------------------------------------------------------------------ navegação

  /** Vai para uma etapa da fita (a fita desliza). Cada mudança entra no histórico. */
  goTo(target: number): void {
    const i = Math.min(target, this.panels().length - 1);
    if (target < 0 || i === this.index()) return;
    this.toast.set(null);
    this.index.set(i);
    this.reached.update((r) => Math.max(r, i));
    this.trail.push(i);
    if (this.sheetOpen()) {
      // A entrada do histórico da folha vira a da etapa: voltar não passa por uma entrada repetida.
      this.sheetOpen.set(false);
      history.replaceState({ i } satisfies HistoryState, '');
    } else {
      history.pushState({ i } satisfies HistoryState, '');
    }
  }

  /** A etapa seguinte, sem pular nada. */
  next(): void {
    this.goTo(this.index() + 1);
  }

  /** A etapa anterior. Se a pessoa chegou aqui pelo "avançar", desfaz o passo no histórico (o "voltar" do celular faz o mesmo). */
  prev(): void {
    if (this.index() <= 0) return;
    if (this.trail.length > 1 && this.trail[this.trail.length - 2] === this.index() - 1) {
      history.back();
    } else {
      this.goTo(this.index() - 1);
    }
  }

  /**
   * Segue para o que ainda precisa de alguma coisa: pula os itens que já estão prontos, mas para em cada item pendente, em
   * cada correção e em cada etapa que não é um item (fechamento, explicação dos opcionais, resumo).
   */
  advance(): void {
    const panels = this.panels();
    let i = this.index() + 1;
    while (i < panels.length - 1) {
      const item = this.itemOf(panels[i]);
      if (panels[i].kind !== 'item' || !item || needsAction(item)) break;
      i++;
    }
    this.goTo(i);
  }

  goToItem(item: PublicItem): void {
    this.goTo(this.panels().findIndex((p) => p.itemId === item.id));
  }

  goToKind(kind: PanelKind): void {
    this.goTo(this.panels().findIndex((p) => p.kind === kind));
  }

  /** Vai para o item que pede algo (correção primeiro), ou para o resumo se nada pede. */
  continue(): void {
    const next = this.nextAction();
    if (next) {
      this.goToItem(next);
    } else {
      this.goToKind('resumo');
    }
  }

  /** Pode seguir para a frente arrastando o dedo? Etapas já resolvidas, explicações e agradecimentos, e qualquer etapa já visitada. */
  canAdvance(): boolean {
    const panel = this.panel();
    if (!panel || this.isLast()) return false;
    if (this.index() < this.reached()) return true;
    if (panel.kind === 'item') {
      const item = this.currentItem();
      return !!item && isProvided(item);
    }
    if (panel.kind === 'fechamento') return this.pendingRequired() === 0 && this.corrections().length === 0;
    return true;
  }

  // -------------------------------------------------------------------- folha

  /** Abre a folha com todas as etapas. Ela ocupa uma entrada do histórico, então o "voltar" do celular só a fecha. */
  openSheet(): void {
    if (this.sheetOpen()) return;
    this.sheetOpen.set(true);
    history.pushState({ i: this.index(), sheet: true } satisfies HistoryState, '');
  }

  closeSheet(): void {
    if (!this.sheetOpen()) return;
    if ((history.state as HistoryState | null)?.sheet) {
      history.back();
    } else {
      this.sheetOpen.set(false);
    }
  }

  // ---------------------------------------------------------------- indicador

  /** Bloco do indicador a que a etapa atual pertence. */
  readonly activeBlock = computed<Block>(() => {
    const panel = this.panel();
    if (!panel || panel.kind === 'ola' || panel.kind === 'obrigatorios' || panel.kind === 'resumo') return 'inicio';
    if (panel.kind === 'fechamento') return 'obrigatorios';
    if (panel.kind === 'opcionais') return 'opcionais';
    return this.currentItem()?.obrigatorio === false ? 'opcionais' : 'obrigatorios';
  });

  /** Posição do item atual dentro do grupo dele (obrigatórios ou opcionais), de 1 em diante, e o tamanho do grupo. */
  readonly position = computed(() => {
    const item = this.currentItem();
    if (!item) return null;
    const group = item.obrigatorio ? this.required() : this.optional();
    return { at: group.findIndex((i) => i.id === item.id) + 1, of: group.length, required: item.obrigatorio };
  });

  /** Nome da etapa, para o leitor de tela e para a folha. */
  label(panel: Panel): string {
    switch (panel.kind) {
      case 'ola':
        return 'Boas-vindas';
      case 'obrigatorios':
        return 'Documentos obrigatórios';
      case 'fechamento':
        return 'Fim dos obrigatórios';
      case 'opcionais':
        return 'Documentos opcionais';
      case 'resumo':
        return 'Resumo do envio';
      default:
        return this.itemOf(panel)?.titulo ?? 'Item';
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
