import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { PassoLembrete, PreviaLembretes, ReminderPreviewApi } from '../core/api';
import { diaCurto } from '../shared/formato';
import { IdPredefinicao, MAX_LEMBRETES, ordenarPassos, passosDa, predefinicaoDe, PREDEFINICOES } from './modelo-form';

/** Como o passo é lido numa frase: "[2] dias depois da criação", "no dia do prazo"... */
type Unidade = 'NA_CRIACAO' | 'INICIO' | 'ANTES' | 'NO_PRAZO' | 'DEPOIS';

const UNIDADES: Unidade[] = ['NA_CRIACAO', 'INICIO', 'ANTES', 'NO_PRAZO', 'DEPOIS'];

function unidadeDe(p: PassoLembrete): Unidade {
  if (p.ref === 'INICIO') {
    return p.dias === 0 ? 'NA_CRIACAO' : 'INICIO';
  }
  return p.dias < 0 ? 'ANTES' : p.dias === 0 ? 'NO_PRAZO' : 'DEPOIS';
}

function passoDe(unidade: Unidade, quantidade: number, alertaContador: boolean): PassoLembrete {
  const n = Math.max(0, Math.min(90, Math.trunc(Number.isFinite(quantidade) ? quantidade : 0)));
  switch (unidade) {
    case 'NA_CRIACAO':
      return { ref: 'INICIO', dias: 0, alertaContador };
    case 'INICIO':
      return { ref: 'INICIO', dias: Math.max(1, n), alertaContador };
    case 'ANTES':
      return { ref: 'PRAZO', dias: -Math.max(1, Math.min(30, n)), alertaContador };
    case 'NO_PRAZO':
      return { ref: 'PRAZO', dias: 0, alertaContador };
    case 'DEPOIS':
      return { ref: 'PRAZO', dias: Math.max(1, n), alertaContador };
  }
}

/**
 * Lembretes automáticos de um modelo, sem números negativos: uma linha-resumo com predefinições (Sem lembretes, Suave, Padrão,
 * Intensivo) e, em "Personalizar", uma frase editável por passo. A prévia mostra as datas reais (dia útil, janela de envio do
 * escritório), calculadas pelo servidor com o mesmo planejador que cria os lembretes: o navegador não repete a regra.
 */
@Component({
  selector: 'app-reminders-editor',
  imports: [FormsModule, Icon, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rem">
      <div class="rem__presets" role="group" [attr.aria-label]="'modelos.lemb.ritmo' | transloco">
        @for (p of predefinicoes; track p.id) {
          <button
            type="button"
            class="an-btn an-btn-sm"
            [class.an-btn-primary]="predefinicao() === p.id"
            [class.an-btn-secondary]="predefinicao() !== p.id"
            [attr.aria-pressed]="predefinicao() === p.id"
            [attr.data-predefinicao]="p.id"
            [disabled]="somenteLeitura()"
            (click)="aplicar(p.id)"
          >
            {{ 'modelos.lemb.pre.' + p.id | transloco }}
          </button>
        }
        @if (predefinicao() === null) {
          <span class="an-badge an-badge-neutral">{{ 'modelos.lemb.personalizado' | transloco }}</span>
        }
      </div>

      <p class="rem__summary" data-resumo>{{ resumo() }}</p>

      @if (previa(); as pv) {
        <p class="rem__dates" data-previa>
          <app-icon name="calendar_month" [size]="16" />
          <span>
            {{ 'modelos.lemb.previaIntro' | transloco: { criada: dia(pv.criadaEm), prazo: dia(pv.prazo) } }}
            <strong>{{ datasDaPrevia() }}</strong>
          </span>
        </p>
      }

      @if (!somenteLeitura()) {
        <div class="actions">
          <button type="button" class="an-btn an-btn-sm an-btn-ghost" [attr.aria-expanded]="editando()" (click)="editando.set(!editando())">
            <app-icon name="tune" [size]="16" />{{ (editando() ? 'modelos.lemb.fechar' : 'modelos.lemb.personalizar') | transloco }}
          </button>
        </div>
      }

      @if (editando() && !somenteLeitura()) {
        <ol class="rem__rows" data-passos>
          @for (p of passos(); track $index; let i = $index) {
            <li class="rem__row" [class.rem__row--skipped]="pulado(i)">
              <span class="rem__lead">{{ 'modelos.lemb.avisar' | transloco }}</span>
              @if (unidadeDe(p) === 'INICIO' || unidadeDe(p) === 'ANTES' || unidadeDe(p) === 'DEPOIS') {
                <input
                  class="an-input an-input-sm rem__qty"
                  type="number"
                  min="1"
                  [max]="unidadeDe(p) === 'ANTES' ? 30 : 90"
                  [id]="'lemb-qtd-' + i"
                  [attr.aria-label]="'modelos.lemb.quantosDias' | transloco"
                  [value]="quantidade(p)"
                  (change)="mudar(i, unidadeDe(p), $any($event.target).value, p.alertaContador)"
                />
              }
              <select
                class="an-input an-input-sm rem__unit"
                [id]="'lemb-unid-' + i"
                [attr.aria-label]="'modelos.lemb.quando' | transloco"
                [ngModel]="unidadeDe(p)"
                (ngModelChange)="mudar(i, $event, quantidade(p) || 1, p.alertaContador)"
              >
                @for (u of unidades; track u) {
                  <option [value]="u">{{ rotuloUnidade(u, quantidade(p)) }}</option>
                }
              </select>
              <span class="rem__when text-sm text-muted">{{ quandoSai(i) }}</span>
              <label class="check--inline rem__alert">
                <input type="checkbox" [ngModel]="p.alertaContador" (ngModelChange)="mudar(i, unidadeDe(p), quantidade(p), $event)" />
                {{ 'modelos.lemb.avisarVoce' | transloco }}
              </label>
              <button
                type="button"
                class="icon-btn"
                [attr.aria-label]="'modelos.lemb.removerPasso' | transloco"
                (click)="remover(i)"
              >
                <app-icon name="delete" [size]="18" />
              </button>
              @if (repetido(i)) {
                <span class="an-field-hint an-field-hint-error rem__dup">{{ 'modelos.lemb.repetido' | transloco }}</span>
              }
            </li>
          }
        </ol>
        <div class="actions">
          <button type="button" class="an-btn an-btn-sm an-btn-secondary" [disabled]="passos().length >= maxLembretes" (click)="adicionar()">
            <app-icon name="add" [size]="16" />{{ 'modelos.lemb.adicionar' | transloco }}
          </button>
          @if (passos().length >= maxLembretes) {
            <span class="text-sm text-muted">{{ 'modelos.lemb.limite' | transloco: { n: maxLembretes } }}</span>
          }
        </div>
        <p class="text-sm text-muted">{{ 'modelos.lemb.avisarVoceDica' | transloco }}</p>
      }

      <details class="rem__rules hint-more">
        <summary>{{ 'modelos.lemb.regras' | transloco }}</summary>
        <ul>
          <li>{{ 'modelos.lemb.regra1' | transloco }}</li>
          <li>{{ 'modelos.lemb.regra2' | transloco }}</li>
          <li>{{ 'modelos.lemb.regra3' | transloco }}</li>
          <li>{{ 'modelos.lemb.regra4' | transloco }}</li>
        </ul>
      </details>
    </div>
  `,
})
export class RemindersEditor {
  private readonly api = inject(ReminderPreviewApi);
  private readonly i18n = inject(TranslocoService);

  readonly passos = input.required<PassoLembrete[]>();
  readonly prazoDias = input.required<number>();
  readonly somenteLeitura = input(false);
  readonly passosChange = output<PassoLembrete[]>();

  protected readonly predefinicoes = PREDEFINICOES;
  protected readonly unidades = UNIDADES;
  protected readonly maxLembretes = MAX_LEMBRETES;
  protected readonly editando = signal(false);
  protected readonly previa = signal<PreviaLembretes | null>(null);
  protected readonly predefinicao = computed(() => predefinicaoDe(this.passos()));
  protected readonly unidadeDe = unidadeDe;

  protected readonly resumo = computed(() => {
    const passos = this.passos();
    if (passos.length === 0) {
      return this.i18n.translate('modelos.lemb.resumoNenhum');
    }
    const lista = passos.map((p) => this.frase(p)).join(', ');
    const resumo = this.i18n.translate(passos.length === 1 ? 'modelos.lemb.resumo1' : 'modelos.lemb.resumoN', { n: passos.length, lista });
    return passos.some((p) => p.alertaContador) ? `${resumo} ${this.i18n.translate('modelos.lemb.resumoAlerta')}` : resumo;
  });

  protected readonly datasDaPrevia = computed(() => {
    const pv = this.previa();
    return pv ? pv.passos.filter((p) => !p.pulado).map((p) => diaCurto(p.data).replace(/^\S+ /, '')).join(', ') : '';
  });

  private contador = 0;

  constructor() {
    // A prévia vem do servidor (mesmo planejador da criação de verdade). Espera a pessoa parar de mexer e ignora respostas atrasadas.
    effect((onCleanup) => {
      const passos = this.passos();
      const prazo = this.prazoDias();
      const eu = ++this.contador;
      if (passos.length === 0 || !(prazo >= 1 && prazo <= 90)) {
        this.previa.set(null);
        return;
      }
      const timer = setTimeout(() => {
        this.api
          .preview(prazo, passos)
          .then((pv) => {
            if (eu === this.contador) {
              this.previa.set(pv);
            }
          })
          .catch(() => {
            if (eu === this.contador) {
              this.previa.set(null);
            }
          });
      }, 250);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected dia(iso: string): string {
    return diaCurto(iso);
  }

  protected aplicar(id: IdPredefinicao): void {
    this.passosChange.emit(passosDa(id));
  }

  protected quantidade(p: PassoLembrete): number {
    return Math.abs(p.dias);
  }

  protected rotuloUnidade(u: Unidade, quantidade: number): string {
    return this.i18n.translate(`modelos.lemb.u.${u}.${quantidade === 1 ? 'um' : 'mais'}`);
  }

  /** "2 dias depois da criação", "no dia do prazo": o passo como uma frase curta. */
  private frase(p: PassoLembrete): string {
    const u = unidadeDe(p);
    const n = Math.abs(p.dias);
    return u === 'NA_CRIACAO' || u === 'NO_PRAZO' ? this.rotuloUnidade(u, 0) : `${n} ${this.rotuloUnidade(u, n)}`;
  }

  protected mudar(index: number, unidade: Unidade, quantidade: unknown, alertaContador: boolean): void {
    const lista = this.passos().map((p) => ({ ...p }));
    lista[index] = passoDe(unidade, Number(quantidade), alertaContador);
    this.passosChange.emit(ordenarPassos(lista, this.prazoDias()));
  }

  protected adicionar(): void {
    const existentes = this.passos();
    // o primeiro passo comum que ainda não existe, para o novo aviso não nascer repetido
    const candidatos: PassoLembrete[] = [
      { ref: 'PRAZO', dias: 0, alertaContador: false }, { ref: 'PRAZO', dias: 1, alertaContador: false },
      { ref: 'PRAZO', dias: -1, alertaContador: false }, { ref: 'PRAZO', dias: 2, alertaContador: false },
      { ref: 'INICIO', dias: 1, alertaContador: false }, { ref: 'PRAZO', dias: -2, alertaContador: false },
      { ref: 'INICIO', dias: 3, alertaContador: false }, { ref: 'PRAZO', dias: 5, alertaContador: false },
    ];
    const novo = candidatos.find((c) => !existentes.some((p) => p.ref === c.ref && p.dias === c.dias)) ?? candidatos[0];
    const lista = [...existentes.map((p) => ({ ...p })), novo];
    this.passosChange.emit(ordenarPassos(lista, this.prazoDias()));
  }

  protected remover(index: number): void {
    this.passosChange.emit(this.passos().filter((_, i) => i !== index).map((p) => ({ ...p })));
  }

  protected repetido(index: number): boolean {
    const p = this.passos()[index];
    return this.passos().some((q, i) => i < index && q.ref === p.ref && q.dias === p.dias);
  }

  private passoDaPrevia(index: number) {
    const pv = this.previa();
    return pv && pv.passos.length === this.passos().length ? pv.passos[index] : null;
  }

  protected pulado(index: number): boolean {
    return !!this.passoDaPrevia(index)?.pulado;
  }

  /** "seg 19/10 às 9h", ou o motivo de este aviso não sair. */
  protected quandoSai(index: number): string {
    const passo = this.passoDaPrevia(index);
    if (!passo) {
      return '';
    }
    if (passo.pulado) {
      return this.i18n.translate(`modelos.lemb.pulado.${passo.pulado}`);
    }
    const ajuste = passo.ajuste === 'NENHUM' ? '' : ' ' + this.i18n.translate(`modelos.lemb.ajuste.${passo.ajuste}`);
    return this.i18n.translate('modelos.lemb.sai', { data: diaCurto(passo.data), hora: passo.hora }) + ajuste;
  }
}
