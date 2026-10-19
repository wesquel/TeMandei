import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@design/icon';
import { PublicItem } from './api';
import { plural } from './format';
import { Block, Panel, Session, isProvided } from './session';
import { itemTone } from './status';

const TONE = { ok: 'ok', muted: 'ok', fix: 'fix', todo: 'todo' } as const;

interface Seg {
  /** cur: etapa atual · ok: pronta · fix: correção pedida · todo: falta. */
  tone: 'cur' | 'ok' | 'fix' | 'todo';
  on: boolean;
}

interface BlockView {
  key: Block;
  name: string;
  sub: string;
  fix: string;
  active: boolean;
  segs: Seg[];
}

/**
 * Indicador do topo, em três blocos: Boas-vindas/resumo · Obrigatórios · Opcionais. O bloco da etapa atual fica em destaque, cada
 * bloco tem um tracinho por etapa (verde: pronta, vermelho: correção, cor da marca: etapa atual) e a correção pendente aparece
 * escrita no bloco. Tocar abre a folha com todas as etapas.
 */
@Component({
  selector: 'app-indicator',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    <button type="button" class="steps-indicator" aria-haspopup="dialog" (click)="session.openSheet()">
      <!-- o nome acessível começa pela ação e inclui o texto visível (WCAG 2.5.3, "rótulo no nome") -->
      <span class="sr-only">Ver todas as etapas. </span>
      <span class="steps-indicator__blocks">
        @for (block of blocks(); track block.key) {
          <span class="block" [class.block--on]="block.active" [attr.data-block]="block.key" [attr.aria-current]="block.active ? 'step' : null">
            <span class="block__name">{{ block.name }}</span>
            <span class="block__sub" [class.block__sub--fix]="!!block.fix">{{ block.fix || block.sub }}</span>
            <span class="block__segs" aria-hidden="true">
              @for (seg of block.segs; track $index) {
                <span class="seg" [class]="'seg seg--' + seg.tone" [class.seg--on]="seg.on"></span>
              }
            </span>
          </span>
        }
      </span>
      <app-icon name="keyboard_arrow_down" [size]="20" />
    </button>
    <span class="sr-only" role="status" aria-live="polite">{{ announcement() }}</span>
  `,
})
export class Indicator {
  protected readonly session = inject(Session);

  protected readonly announcement = computed(() => {
    const panel = this.session.panel();
    return panel ? `Etapa ${this.session.index() + 1} de ${this.session.panels().length}: ${this.session.label(panel)}` : '';
  });

  protected readonly blocks = computed<BlockView[]>(() => {
    const session = this.session;
    const panels = session.panels();
    const at = session.index();
    const active = session.activeBlock();
    const hasIntro = panels.some((p) => p.kind === 'ola');

    const seg = (panel: Panel, i: number): Seg => {
      const item = session.itemOf(panel);
      const fix = item?.status === 'CORRECAO_PEDIDA';
      if (i === at) return { tone: fix ? 'fix' : 'cur', on: true };
      if (item) return { tone: TONE[itemTone(item)], on: false };
      return { tone: i < at ? 'ok' : 'todo', on: false };
    };
    const segsOf = (belongs: (p: Panel) => boolean): Seg[] => panels.flatMap((p, i) => (belongs(p) ? [seg(p, i)] : []));
    const fixText = (items: PublicItem[]): string => {
      const n = items.filter((i) => i.status === 'CORRECAO_PEDIDA').length;
      return n > 0 ? `${n} ${plural(n, 'correção', 'correções')}` : '';
    };
    const position = session.position();
    const counter = (required: boolean, items: PublicItem[]): string => {
      if (items.length === 0) return required ? 'Nenhum' : 'Nada opcional';
      if (active === (required ? 'obrigatorios' : 'opcionais') && position) return `Item ${position.at} de ${position.of}`;
      return `${items.filter(isProvided).length} de ${items.length} prontos`;
    };

    const required = session.required();
    const optional = session.optional();
    const inicioSegs = segsOf((p) => p.kind === 'ola' || p.kind === 'obrigatorios' || p.kind === 'resumo');
    const atSummary = session.panel()?.kind === 'resumo';

    return [
      {
        key: 'inicio',
        name: atSummary || !hasIntro ? 'Resumo' : 'Boas-vindas',
        sub: atSummary ? 'Último passo' : hasIntro ? 'Início e resumo' : 'Do envio',
        fix: '',
        active: active === 'inicio',
        segs: inicioSegs,
      },
      {
        key: 'obrigatorios',
        name: 'Obrigatórios',
        sub: counter(true, required),
        fix: fixText(required),
        active: active === 'obrigatorios',
        segs: segsOf((p) => !!session.itemOf(p)?.obrigatorio),
      },
      {
        key: 'opcionais',
        name: 'Opcionais',
        sub: counter(false, optional),
        fix: fixText(optional),
        active: active === 'opcionais',
        segs: segsOf((p) => p.kind === 'item' && session.itemOf(p)?.obrigatorio === false),
      },
    ];
  });
}
