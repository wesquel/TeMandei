import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, untracked } from '@angular/core';
import { Icon } from '@design/icon';
import { Panel, Session } from './session';
import { itemIcon, itemSub, itemTone } from './status';

interface Row {
  index: number;
  panel: Panel;
  title: string;
  sub: string;
  icon: string;
  tone: string;
  current: boolean;
}

interface Group {
  title: string;
  rows: Row[];
}

/**
 * Folha de baixo para cima com todas as etapas e o estado de cada uma. Tocar numa linha vai direto àquela etapa. Fecha com o
 * "Fechar", tocando fora, com Esc ou com o "voltar" do celular.
 */
@Component({
  selector: 'app-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { '(document:keydown.escape)': 'session.closeSheet()' },
  template: `
    @if (session.sheetOpen()) {
      <div class="sheet-backdrop" (click)="session.closeSheet()"></div>
      <section class="sheet" role="dialog" aria-modal="true" aria-labelledby="folha-titulo">
        <div class="sheet__grip" aria-hidden="true"></div>
        <header class="sheet__head">
          <h2 id="folha-titulo">Todas as etapas</h2>
          <button type="button" class="icon-btn sheet__close" aria-label="Fechar" (click)="session.closeSheet()">
            <app-icon name="close" />
          </button>
        </header>
        <div class="sheet__body">
          @for (group of groups(); track group.title) {
            <section class="sheet__group" [attr.aria-label]="group.title">
              <h3>{{ group.title }}</h3>
              <ul class="checklist__rows">
                @for (row of group.rows; track row.panel.key) {
                  <li>
                    <button
                      type="button"
                      class="check-row check-row--compact"
                      [class.check-row--fix]="row.tone === 'fix'"
                      [class.check-row--current]="row.current"
                      [attr.aria-current]="row.current ? 'step' : null"
                      (click)="session.goTo(row.index)"
                    >
                      <span [class]="'check-row__icon check-row__icon--' + row.tone"><app-icon [name]="row.icon" [size]="20" /></span>
                      <span class="check-row__main">
                        <span class="check-row__title">{{ row.title }}</span>
                        @if (row.sub) {
                          <span class="check-row__sub">{{ row.sub }}</span>
                        }
                      </span>
                      @if (row.current) {
                        <span class="sheet__here">Você está aqui</span>
                      } @else {
                        <app-icon name="chevron_right" [size]="20" />
                      }
                    </button>
                  </li>
                }
              </ul>
            </section>
          }
        </div>
      </section>
    }
  `,
})
export class Sheet {
  protected readonly session = inject(Session);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private wasOpen = false;

  protected readonly groups = computed<Group[]>(() => {
    const session = this.session;
    const at = session.index();
    const groups: Group[] = [];
    const add = (title: string, row: Row) => {
      const last = groups[groups.length - 1];
      if (last?.title === title) last.rows.push(row);
      else groups.push({ title, rows: [row] });
    };
    session.panels().forEach((panel, index) => {
      const current = index === at;
      const base = { index, panel, current };
      const item = session.itemOf(panel);
      if (item) {
        add(item.obrigatorio ? 'Obrigatórios' : 'Opcionais', {
          ...base,
          title: item.titulo,
          sub: itemSub(item, session.readonly()),
          icon: itemIcon(item),
          tone: itemTone(item),
        });
      } else if (panel.kind === 'ola' || panel.kind === 'obrigatorios') {
        add('Começo', { ...base, title: session.label(panel), sub: '', icon: panel.kind === 'ola' ? 'waving_hand' : 'checklist', tone: index < at ? 'ok' : 'todo' });
      } else if (panel.kind === 'opcionais') {
        add('Opcionais', { ...base, title: session.label(panel), sub: 'Explicação', icon: 'stars', tone: index < at ? 'ok' : 'todo' });
      } else if (panel.kind === 'resumo') {
        add('Para terminar', { ...base, title: 'Resumo do envio', sub: 'Tudo o que foi pedido e como está', icon: 'fact_check', tone: 'todo' });
      }
    });
    return groups;
  });

  constructor() {
    // Ao abrir, o foco vai para o "Fechar"; ao fechar, volta para o indicador que abriu a folha.
    effect(() => {
      const open = this.session.sheetOpen();
      untracked(() => {
        if (open) {
          setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.sheet__close')?.focus());
        } else if (this.wasOpen) {
          setTimeout(() => document.querySelector<HTMLElement>('.steps-indicator')?.focus({ preventScroll: true }));
        }
        this.wasOpen = open;
      });
    });
  }
}
