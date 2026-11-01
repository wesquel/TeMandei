import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@design/icon';
import { PublicItem } from './api';
import { daysUntil, formatDate, plural, retentionNote } from './format';
import { Session, isProvided } from './session';
import { greeting, itemIcon, itemSub, itemTone } from './status';

/**
 * Resumo do envio, a última etapa da fita: quem pede, o que falta e até quando, e todos os itens com o estado de cada um (cada
 * linha leva ao item). Os obrigatórios vêm primeiro; os opcionais ficam à parte. Correção pedida, mesmo em item opcional,
 * aparece no topo, em vermelho, e a barra dos obrigatórios nunca fica verde enquanto houver uma.
 */
@Component({
  selector: 'app-summary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, NgTemplateOutlet],
  template: `
    @if (session.view(); as view) {
      <header class="summary__head">
        <p class="story__eyebrow">Resumo do envio</p>
        <h1 tabindex="-1" data-panel-title>{{ headline() }}</h1>
        <p class="summary__title">{{ view.titulo }}</p>
        <p class="text-muted">{{ lead() }}</p>
      </header>

      @if (deadline(); as due) {
        <p [class]="'deadline deadline--' + due.tone">
          <app-icon [name]="due.icon" [size]="18" />{{ due.text }}
        </p>
      }
      <p class="story__note"><app-icon name="lock" [size]="14" />{{ retention() }}</p>

      <div
        class="an-progress"
        [class.an-progress-success]="session.pendingRequired() === 0 && session.corrections().length === 0 && view.progresso.obrigatoriosTotal > 0"
        [class.an-progress-danger]="session.corrections().length > 0"
      >
        <div class="an-progress-head">
          <span class="an-progress-label">Itens obrigatórios</span>
          <span class="an-progress-value">{{ view.progresso.obrigatoriosConcluidos }} de {{ view.progresso.obrigatoriosTotal }}</span>
        </div>
        <div
          class="an-progress-track"
          role="progressbar"
          aria-label="Itens obrigatórios prontos"
          [attr.aria-valuenow]="view.progresso.obrigatoriosConcluidos"
          aria-valuemin="0"
          [attr.aria-valuemax]="view.progresso.obrigatoriosTotal"
        >
          <div class="an-progress-fill" [style.width.%]="percent()"></div>
        </div>
        @if (session.corrections().length > 0) {
          <p class="progress-alert" role="status">
            <app-icon name="error" [size]="18" />
            Precisa de correção em {{ session.corrections().length }} {{ session.corrections().length === 1 ? 'item' : 'itens' }}
          </p>
        }
      </div>

      @if (view.status === 'CONCLUIDA') {
        <div class="done-banner done-banner--info" role="status">
          <app-icon name="verified_user" [size]="24" />
          <div>
            <strong>Pedido concluído</strong>
            O escritório já conferiu tudo. Não precisa fazer mais nada. Obrigado!
          </div>
        </div>
      } @else if (view.status === 'ENCERRADA') {
        <div class="done-banner done-banner--info" role="status" data-encerrado>
          <app-icon name="info" [size]="24" />
          <div>
            <strong>Pedido encerrado</strong>
            {{ view.escritorioNome }} encerrou este pedido e não precisa mais que você envie nada. Se tiver dúvida, fale com o escritório.
          </div>
        </div>
      } @else if (session.corrections().length > 0) {
        <div class="done-banner done-banner--fix" role="alert">
          <app-icon name="error" [size]="24" />
          <div>
            <strong>
              {{ session.corrections().length === 1 ? 'O escritório pediu uma correção' : 'O escritório pediu ' + session.corrections().length + ' correções' }}
            </strong>
            Corrija {{ session.corrections().length === 1 ? 'o item' : 'os itens' }} abaixo para o escritório conseguir concluir o seu pedido.
          </div>
        </div>
      } @else if (session.pendingRequired() === 0 && view.progresso.obrigatoriosTotal > 0) {
        <div class="done-banner" role="status">
          <app-icon name="check_circle" [size]="24" />
          <div>
            <strong>Tudo o que é obrigatório foi enviado!</strong>
            O escritório vai conferir. Se lembrar de algo, toque no item para alterar.
          </div>
        </div>
      }

      @if (session.notice()) {
        <p class="note note--fix" role="alert"><app-icon name="error" [size]="18" /><span>{{ session.notice() }}</span></p>
      }

      @if (session.corrections().length > 0) {
        <section class="an-card an-card-flush checklist checklist--fix" aria-labelledby="titulo-correcoes">
          <header class="checklist__head">
            <h2 id="titulo-correcoes">Precisa de correção</h2>
            <span class="text-muted">{{ session.corrections().length }}</span>
          </header>
          <ul class="checklist__rows">
            @for (item of session.corrections(); track item.id) {
              <li>
                <button type="button" class="check-row check-row--fix" (click)="session.goToItem(item)">
                  <span class="check-row__icon check-row__icon--fix"><app-icon name="error" [size]="22" /></span>
                  <span class="check-row__main">
                    <span class="check-row__title">{{ item.titulo }}{{ item.obrigatorio ? '' : ' (opcional)' }}</span>
                    <span class="check-row__sub">{{ item.motivoCorrecao || 'O escritório pediu um ajuste' }}</span>
                  </span>
                  <app-icon name="chevron_right" [size]="20" />
                </button>
              </li>
            }
          </ul>
        </section>
      }

      @if (session.required().length > 0) {
        <section class="an-card an-card-flush checklist" aria-labelledby="titulo-obrigatorios">
          <header class="checklist__head">
            <h2 id="titulo-obrigatorios">O que precisamos</h2>
            <span class="text-muted">{{ doneCount(session.required()) }} de {{ session.required().length }}</span>
          </header>
          <ul class="checklist__rows">
            @for (item of session.required(); track item.id) {
              <li><ng-container *ngTemplateOutlet="row; context: { $implicit: item }" /></li>
            }
          </ul>
        </section>
      }

      @if (session.optional().length > 0) {
        <section class="an-card an-card-flush checklist checklist--optional" aria-labelledby="titulo-opcionais">
          <header class="checklist__head">
            <div>
              <h2 id="titulo-opcionais">Se puder, envie também</h2>
              <p class="text-sm text-muted">Opcionais: ajudam o escritório, mas você pode deixar para depois.</p>
            </div>
            <span class="text-muted">{{ doneCount(session.optional()) }} de {{ session.optional().length }}</span>
          </header>
          <ul class="checklist__rows">
            @for (item of session.optional(); track item.id) {
              <li><ng-container *ngTemplateOutlet="row; context: { $implicit: item }" /></li>
            }
          </ul>
        </section>
      }

      <p class="client-footer">
        <app-icon name="lock" [size]="16" />
        Seus arquivos são enviados com segurança e só o escritório tem acesso a eles.
      </p>
    }

    <ng-template #row let-item>
      <button type="button" class="check-row" [class.check-row--fix]="item.status === 'CORRECAO_PEDIDA'" (click)="session.goToItem(item)">
        <span class="check-row__icon" [class]="'check-row__icon check-row__icon--' + tone(item)">
          <app-icon [name]="icon(item)" [size]="22" />
        </span>
        <span class="check-row__main">
          <span class="check-row__title">{{ item.titulo }}</span>
          <span class="check-row__sub">{{ sub(item) }}</span>
        </span>
        <app-icon name="chevron_right" [size]="20" />
      </button>
    </ng-template>
  `,
})
export class Summary {
  protected readonly session = inject(Session);

  protected readonly percent = computed(() => {
    const progress = this.session.view()?.progresso;
    return progress && progress.obrigatoriosTotal > 0
      ? Math.round((progress.obrigatoriosConcluidos / progress.obrigatoriosTotal) * 100)
      : 0;
  });

  protected readonly headline = computed(() => {
    const view = this.session.view();
    if (!view) return '';
    if (view.status === 'CONCLUIDA') return 'Pedido concluído';
    if (view.status === 'ENCERRADA') return 'Pedido encerrado';
    const missing = this.session.pendingRequired();
    const fixes = this.session.corrections().length;
    const fixText = `${fixes} ${plural(fixes, 'correção', 'correções')}`;
    if (missing > 0 && fixes > 0) {
      return `Faltam ${missing} ${plural(missing, 'item', 'itens')} e ${fixText}`;
    }
    if (missing > 0) {
      return `${plural(missing, 'Falta', 'Faltam')} ${missing} ${plural(missing, 'item', 'itens')}`;
    }
    if (fixes > 0) {
      return `${plural(fixes, 'Falta', 'Faltam')} ${fixText}`;
    }
    return this.session.pendingOptional() > 0 ? 'O essencial já foi enviado' : 'Tudo certo por aqui';
  });

  protected readonly lead = computed(() => {
    const view = this.session.view();
    if (!view) return '';
    const sent = view.progresso.obrigatoriosConcluidos;
    if (view.status === 'CONCLUIDA') return `${view.escritorioNome} já tem tudo o que precisava de ${view.clienteNome}.`;
    if (view.status === 'ENCERRADA') return `${view.escritorioNome} encerrou este pedido. O que você já enviou continua com o escritório.`;
    if (this.session.corrections().length > 0 && this.session.pendingRequired() === 0) {
      return `${view.escritorioNome} conferiu o que você mandou e pediu um ajuste. Corrija para o pedido poder ser concluído.`;
    }
    if (this.session.pendingRequired() === 0) return `${greeting()}, ${view.contatoNome}! ${view.escritorioNome} vai conferir o que você mandou e avisa se precisar de algo.`;
    return sent === 0
      ? `${view.escritorioNome} precisa de algumas informações de ${view.clienteNome}. É um item de cada vez e leva poucos minutos.`
      : `Obrigado pelo que já enviou! Falta pouco para ${view.escritorioNome} ter tudo.`;
  });

  protected readonly retention = computed(() => {
    const view = this.session.view();
    return view ? retentionNote(view) : '';
  });

  protected readonly deadline = computed(() => {
    const view = this.session.view();
    if (!view || !view.prazo || this.session.readonly() || (this.session.pendingRequired() === 0 && this.session.corrections().length === 0)) {
      return null;
    }
    const days = daysUntil(view.prazo);
    const date = formatDate(view.prazo);
    if (days > 1) return { icon: 'calendar_month', tone: days <= 3 ? 'soon' : 'ok', text: `Faltam ${days} dias · prazo até ${date}` };
    if (days === 1) return { icon: 'schedule', tone: 'soon', text: `Falta 1 dia · prazo até ${date}` };
    if (days === 0) return { icon: 'schedule', tone: 'soon', text: 'O prazo é hoje' };
    return { icon: 'flag', tone: 'late', text: `O prazo era ${date}. Envie assim que puder, o escritório espera por você.` };
  });

  protected doneCount(items: PublicItem[]): number {
    return items.filter(isProvided).length;
  }

  protected tone(item: PublicItem): string {
    return itemTone(item);
  }

  protected icon(item: PublicItem): string {
    return itemIcon(item);
  }

  protected sub(item: PublicItem): string {
    return itemSub(item, this.session.readonly());
  }
}
