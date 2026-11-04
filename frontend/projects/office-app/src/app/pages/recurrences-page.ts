import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ClientsApi, ModeloResumo, Recorrencia, RecurrencesApi, TemplatesApi } from '../core/api';
import { Dialog } from '../shared/dialog';
import { ModelCombobox } from '../shared/model-combobox';
import { PassoDoTour } from '../shared/tour';
import { TourAjuda } from '../shared/tour-ajuda';

/** Passo a passo das recorrências; o passo da lista só entra quando já existe alguma (ver `passosTour`). */
const PASSOS_TOUR: PassoDoTour[] = [
  { alvo: '[data-tour="rec-nova"]', titulo: 'tour.recorrencias.nova.titulo', texto: 'tour.recorrencias.nova.texto' },
  { alvo: '[data-tour="rec-lista"]', titulo: 'tour.recorrencias.lista.titulo', texto: 'tour.recorrencias.lista.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

/** Formulário em edição: `id` nulo = recorrência nova. */
interface Edicao {
  id: string | null;
  nome: string;
  modeloId: string;
  etiqueta: string;
  diaDoMes: number;
  prazoDias: number;
  ativa: boolean;
}

/**
 * Recorrências mensais: "todo dia 5, peça o fechamento a todos os clientes da etiqueta X". O servidor cria uma solicitação por
 * cliente no dia combinado (uma só por cliente por mês, mesmo que o job rode várias vezes) e os lembretes seguem a sequência do modelo.
 */
@Component({
  selector: 'app-recurrences-page',
  imports: [TranslocoPipe, Icon, Dialog, ModelCombobox, TourAjuda],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header page-header--split">
        <div class="page-header__text">
          <h1>{{ 'recorrencias.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'recorrencias.subtitulo' | transloco }}</p>
        </div>
        <div class="actions">
          <button class="an-btn an-btn-md an-btn-primary" type="button" data-tour="rec-nova" (click)="nova()">
            <app-icon name="add" [size]="18" />{{ 'recorrencias.nova' | transloco }}
          </button>
          <app-tour-ajuda tourId="recorrencias" [passos]="passosTour()" [pronto]="!carregando()" />
        </div>
      </header>

      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }

      @if (carregando()) {
        <div class="skeleton" style="height: 120px"></div>
      } @else if (recorrencias().length === 0) {
        <div class="an-card empty-state" data-tour="rec-lista">
          <span class="empty-state__icon"><app-icon name="event_repeat" [size]="28" /></span>
          <p>{{ 'recorrencias.vazio' | transloco }}</p>
          <p class="text-sm text-muted">{{ 'recorrencias.vazioDica' | transloco }}</p>
        </div>
      } @else {
        <ul class="recurrence-list" data-tour="rec-lista">
          @for (r of recorrencias(); track r.id) {
            <li class="an-card recurrence">
              <div class="recurrence__text">
                <span class="recurrence__title">{{ r.nome || r.modeloNome }}</span>
                <span class="text-sm text-muted">
                  {{ 'recorrencias.resumo' | transloco: { dia: r.diaDoMes, quem: r.etiqueta || ('recorrencias.todos' | transloco), prazo: r.prazoDias } }}
                </span>
                <span class="text-sm text-muted">
                  {{ r.modeloNome }} ·
                  @if (r.ultimaCompetencia) {
                    {{ 'recorrencias.ultima' | transloco: { mes: mesPorExtenso(r.ultimaCompetencia) } }}
                  } @else {
                    {{ 'recorrencias.nuncaRodou' | transloco }}
                  }
                </span>
              </div>
              <div class="actions">
                <span [class]="'an-badge an-badge-dotted ' + (r.ativa ? 'an-badge-success' : 'an-badge-neutral')">
                  {{ (r.ativa ? 'recorrencias.ativa' : 'recorrencias.pausada') | transloco }}
                </span>
                <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="alternarAtiva(r)">
                  <app-icon [name]="r.ativa ? 'pause' : 'play_arrow'" [size]="15" />
                  {{ (r.ativa ? 'recorrencias.pausar' : 'recorrencias.ativar') | transloco }}
                </button>
                <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="editar(r)">
                  <app-icon name="edit" [size]="15" />{{ 'recorrencias.editar' | transloco }}
                </button>
                <button class="an-btn an-btn-sm an-btn-danger" type="button" [disabled]="ocupado()" (click)="excluindo.set(r)">
                  <app-icon name="delete" [size]="15" />{{ 'recorrencias.excluir' | transloco }}
                </button>
              </div>
            </li>
          }
        </ul>
        <p class="text-sm text-muted">{{ 'recorrencias.dicaExplicacao' | transloco }}</p>
      }

      @if (edicao(); as e) {
        <app-dialog variant="medium" [title]="(e.id ? 'recorrencias.editar' : 'recorrencias.nova') | transloco" (closed)="edicao.set(null)">
          <form class="stack" id="form-recorrencia" (submit)="$event.preventDefault(); salvar()">
            @if (erroForm()) {
              <p class="an-alert an-alert-danger" role="alert">{{ erroForm() }}</p>
            }
            <div class="an-field">
              <label class="an-field-label" for="rec-nome">{{ 'recorrencias.nome' | transloco }}</label>
              <input id="rec-nome" class="an-input" maxlength="120" [value]="e.nome" (input)="mudar('nome', $any($event.target).value)" />
              <span class="an-field-hint">{{ 'recorrencias.nomeDica' | transloco }}</span>
            </div>
            <div class="an-field">
              <label class="an-field-label" for="rec-modelo">{{ 'recorrencias.modelo' | transloco }}</label>
              <app-model-combobox
                inputId="rec-modelo"
                [rotuloAria]="'recorrencias.modelo' | transloco"
                [placeholder]="'recorrencias.escolhaModelo' | transloco"
                [proprios]="proprios()"
                [biblioteca]="biblioteca()"
                [selecionadoId]="e.modeloId"
                (escolher)="mudar('modeloId', $event)"
                (limpar)="mudar('modeloId', '')"
              />
            </div>
            <div class="an-field">
              <label class="an-field-label" for="rec-etiqueta">{{ 'recorrencias.etiqueta' | transloco }}</label>
              <input id="rec-etiqueta" class="an-input" maxlength="40" list="rec-etiquetas" [value]="e.etiqueta"
                     (input)="mudar('etiqueta', $any($event.target).value)" />
              <datalist id="rec-etiquetas">
                @for (t of etiquetas(); track t) {
                  <option [value]="t"></option>
                }
              </datalist>
              <span class="an-field-hint">{{ 'recorrencias.etiquetaDica' | transloco }}</span>
            </div>
            <div class="grid-2">
              <div class="an-field">
                <label class="an-field-label" for="rec-dia">{{ 'recorrencias.dia' | transloco }}</label>
                <input id="rec-dia" class="an-input" type="number" min="1" max="28" [value]="e.diaDoMes"
                       (input)="mudar('diaDoMes', +$any($event.target).value)" />
                <span class="an-field-hint">{{ 'recorrencias.diaDica' | transloco }}</span>
              </div>
              <div class="an-field">
                <label class="an-field-label" for="rec-prazo">{{ 'recorrencias.prazo' | transloco }}</label>
                <input id="rec-prazo" class="an-input" type="number" min="1" max="90" [value]="e.prazoDias"
                       (input)="mudar('prazoDias', +$any($event.target).value)" />
                <span class="an-field-hint">{{ 'recorrencias.prazoDica' | transloco }}</span>
              </div>
            </div>
          </form>
          <div dialogActions>
            <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="edicao.set(null)">{{ 'recorrencias.cancelar' | transloco }}</button>
            <span class="dlg__spacer"></span>
            <button class="an-btn an-btn-md an-btn-primary" type="submit" form="form-recorrencia" [disabled]="ocupado()">
              {{ (ocupado() ? 'recorrencias.salvando' : e.id ? 'recorrencias.salvar' : 'recorrencias.criar') | transloco }}
            </button>
          </div>
        </app-dialog>
      }

      @if (excluindo(); as r) {
        <app-dialog [title]="'recorrencias.dialogoExcluir' | transloco" (closed)="excluindo.set(null)">
          <p>{{ 'recorrencias.confirmarExclusao' | transloco }}</p>
          <p class="text-muted">{{ r.nome || r.modeloNome }}</p>
          <div dialogActions>
            <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="excluindo.set(null)">{{ 'recorrencias.cancelar' | transloco }}</button>
            <span class="dlg__spacer"></span>
            <button class="an-btn an-btn-md an-btn-danger" type="button" [disabled]="ocupado()" (click)="excluir(r)">
              <app-icon name="delete" [size]="16" />{{ 'recorrencias.excluir' | transloco }}
            </button>
          </div>
        </app-dialog>
      }
    </section>
  `,
})
export class RecurrencesPage implements OnInit {
  private readonly api = inject(RecurrencesApi);
  private readonly templatesApi = inject(TemplatesApi);
  private readonly clientsApi = inject(ClientsApi);
  private readonly i18n = inject(TranslocoService);

  protected readonly recorrencias = signal<Recorrencia[]>([]);
  protected readonly passosTour = computed(() => PASSOS_TOUR.filter((p) => !p.alvo?.includes('rec-lista') || this.recorrencias().length > 0));
  protected readonly proprios = signal<ModeloResumo[]>([]);
  protected readonly biblioteca = signal<ModeloResumo[]>([]);
  protected readonly etiquetas = signal<string[]>([]);
  protected readonly carregando = signal(true);
  protected readonly ocupado = signal(false);
  protected readonly erro = signal('');
  protected readonly erroForm = signal('');
  protected readonly edicao = signal<Edicao | null>(null);
  protected readonly excluindo = signal<Recorrencia | null>(null);
  protected readonly modelos = computed(() => [...this.proprios(), ...this.biblioteca()]);

  async ngOnInit(): Promise<void> {
    try {
      const [recorrencias, proprios, biblioteca, etiquetas] = await Promise.all([
        this.api.list(),
        this.templatesApi.list(false),
        this.templatesApi.library(),
        this.clientsApi.tags(),
      ]);
      this.recorrencias.set(recorrencias);
      this.proprios.set(proprios);
      this.biblioteca.set(biblioteca);
      this.etiquetas.set(etiquetas);
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.carregando.set(false);
    }
  }

  /** "2026-10" vira "10/2026". */
  protected mesPorExtenso(competencia: string): string {
    const [ano, mes] = competencia.split('-');
    return `${mes}/${ano}`;
  }

  protected nova(): void {
    this.erroForm.set('');
    this.edicao.set({ id: null, nome: '', modeloId: '', etiqueta: '', diaDoMes: 5, prazoDias: 5, ativa: true });
  }

  protected editar(r: Recorrencia): void {
    this.erroForm.set('');
    this.edicao.set({
      id: r.id,
      nome: r.nome ?? '',
      modeloId: r.modeloId,
      etiqueta: r.etiqueta ?? '',
      diaDoMes: r.diaDoMes,
      prazoDias: r.prazoDias,
      ativa: r.ativa,
    });
  }

  protected mudar<K extends keyof Edicao>(campo: K, valor: Edicao[K]): void {
    const atual = this.edicao();
    if (atual) {
      this.edicao.set({ ...atual, [campo]: valor });
    }
  }

  protected async salvar(): Promise<void> {
    const e = this.edicao();
    if (!e) {
      return;
    }
    if (!e.modeloId) {
      this.erroForm.set(this.i18n.translate('recorrencias.erroModelo'));
      return;
    }
    if (!Number.isInteger(e.diaDoMes) || e.diaDoMes < 1 || e.diaDoMes > 28) {
      this.erroForm.set(this.i18n.translate('recorrencias.erroDia'));
      return;
    }
    if (!Number.isInteger(e.prazoDias) || e.prazoDias < 1 || e.prazoDias > 90) {
      this.erroForm.set(this.i18n.translate('recorrencias.erroPrazo'));
      return;
    }
    this.erroForm.set('');
    this.ocupado.set(true);
    try {
      const corpo = {
        nome: e.nome.trim() || null,
        modeloId: e.modeloId,
        etiqueta: e.etiqueta.trim() || null,
        diaDoMes: e.diaDoMes,
        prazoDias: e.prazoDias,
        ativa: e.ativa,
      };
      const salva = e.id ? await this.api.update(e.id, corpo) : await this.api.create(corpo);
      this.recorrencias.update((lista) => (e.id ? lista.map((r) => (r.id === salva.id ? salva : r)) : [...lista, salva]));
      this.edicao.set(null);
    } catch (error) {
      this.erroForm.set((error as ApiError).detail);
    } finally {
      this.ocupado.set(false);
    }
  }

  protected async alternarAtiva(r: Recorrencia): Promise<void> {
    this.ocupado.set(true);
    this.erro.set('');
    try {
      const salva = await this.api.update(r.id, {
        nome: r.nome,
        modeloId: r.modeloId,
        etiqueta: r.etiqueta,
        diaDoMes: r.diaDoMes,
        prazoDias: r.prazoDias,
        ativa: !r.ativa,
      });
      this.recorrencias.update((lista) => lista.map((x) => (x.id === salva.id ? salva : x)));
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.ocupado.set(false);
    }
  }

  protected async excluir(r: Recorrencia): Promise<void> {
    this.ocupado.set(true);
    this.erro.set('');
    try {
      await this.api.remove(r.id);
      this.recorrencias.update((lista) => lista.filter((x) => x.id !== r.id));
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.ocupado.set(false);
      this.excluindo.set(null);
    }
  }
}
