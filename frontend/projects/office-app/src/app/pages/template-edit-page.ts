import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import {
  FormArray,
  FormControl,
  FormGroup,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ChipsInput } from '../shared/chips-input';
import { ItemModelo, Modelo, ModeloEntrada, PassoLembrete, TemplatesApi, TipoItem } from '../core/api';

type ItemForm = FormGroup<{
  titulo: FormControl<string>;
  instrucao: FormControl<string>;
  porQue: FormControl<string>;
  exemplo: FormControl<string>;
  opcoesNaoSeAplica: FormControl<string[]>;
  tipo: FormControl<TipoItem>;
  obrigatorio: FormControl<boolean>;
  sensivel: FormControl<boolean>;
  pedeArquivoSeSim: FormControl<boolean>;
}>;

type LembreteForm = FormGroup<{
  ref: FormControl<'INICIO' | 'PRAZO'>;
  dias: FormControl<number>;
  alertaContador: FormControl<boolean>;
}>;

const CATEGORIAS = ['IRPF', 'FECHAMENTO_MENSAL', 'ADMISSAO', 'ABERTURA_EMPRESA', 'OUTRO'];
const TIPOS: TipoItem[] = ['ARQUIVO', 'TEXTO', 'VALOR', 'DATA', 'SIM_NAO'];
const MAX_OPCOES = 6;
const SUGESTOES_OPCOES = ['modelos.opcaoSugestao1', 'modelos.opcaoSugestao2', 'modelos.opcaoSugestao3'];

/**
 * Cria (`/modelos/novo`) ou edita (`/modelos/:id`) um modelo. Os modelos da biblioteca abrem somente para leitura,
 * com o botão "Usar este modelo", que cria a cópia editável.
 */
@Component({
  selector: 'app-template-edit-page',
  imports: [ReactiveFormsModule, RouterLink, TranslocoPipe, ChipsInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page page--narrow">
      <header class="page-header">
        <div class="page-header__text">
          <a routerLink="/modelos" class="text-sm">{{ 'modelos.voltar' | transloco }}</a>
          <h1>{{ (modelo() ? (somenteLeitura() ? 'modelos.ver' : 'modelos.editar') : 'modelos.novo') | transloco }}</h1>
          @if (modelo()?.arquivado) {
            <span class="an-badge an-badge-dotted an-badge-neutral">{{ 'modelos.arquivado' | transloco }}</span>
          }
        </div>
        @if (somenteLeitura()) {
          <button class="an-btn an-btn-md an-btn-primary" type="button" (click)="usar()">{{ 'modelos.usar' | transloco }}</button>
        }
      </header>

      @if (carregando()) {
        <p class="text-muted">{{ 'comum.carregando' | transloco }}</p>
      } @else {
        @if (aviso()) {
          <p class="an-alert an-alert-success" role="status">{{ aviso() }}</p>
        }
        @if (erro()) {
          <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
        }
        @if (somenteLeitura()) {
          <p class="an-alert an-alert-warning">{{ 'modelos.somenteLeituraAviso' | transloco }}</p>
        }

        <form class="stack" [formGroup]="form" (ngSubmit)="salvar()" novalidate>
          <fieldset class="an-card stack" [disabled]="somenteLeitura()" style="border: 1px solid var(--border)">
            <div class="an-field" [class.an-field-error]="form.controls.nome.invalid && form.controls.nome.touched">
              <label class="an-field-label" for="nome">{{ 'modelos.nome' | transloco }}</label>
              <input id="nome" class="an-input" type="text" formControlName="nome" autocomplete="off" />
              @if (form.controls.nome.invalid && form.controls.nome.touched) {
                <span class="an-field-hint an-field-hint-error">{{ 'modelos.nomeObrigatorio' | transloco }}</span>
              }
            </div>
            <div class="an-field">
              <label class="an-field-label" for="descricao">{{ 'modelos.descricao' | transloco }}</label>
              <textarea id="descricao" class="an-input" formControlName="descricao" rows="2"></textarea>
            </div>
            <div class="grid-2">
              <div class="an-field">
                <label class="an-field-label" for="categoria">{{ 'modelos.categoria' | transloco }}</label>
                <select id="categoria" class="an-input" formControlName="categoria">
                  @for (c of categorias; track c) {
                    <option [value]="c">{{ 'modelos.categorias.' + c | transloco }}</option>
                  }
                </select>
              </div>
              <div class="an-field">
                <label class="an-field-label" for="prazo">{{ 'modelos.prazoPadrao' | transloco }}</label>
                <span class="an-field-hint">{{ 'modelos.prazoPadraoDica' | transloco }}</span>
                <input id="prazo" class="an-input" type="number" min="1" max="90" formControlName="prazoPadraoDias" />
              </div>
            </div>
            <label class="check--inline">
              <input type="checkbox" formControlName="revisadoPorContador" /> {{ 'modelos.revisadoPorContador' | transloco }}
            </label>
          </fieldset>

          <h2>{{ 'modelos.lembretes' | transloco }}</h2>
          <p class="text-muted text-sm">{{ 'modelos.lembretesDica' | transloco }}</p>
          <fieldset class="stack" [disabled]="somenteLeitura()" style="border: 0; padding: 0; margin: 0" formArrayName="lembretes">
            @for (passo of lembretes.controls; track passo; let i = $index) {
              <div class="item-card" [formGroupName]="i">
                <div class="reminder-row">
                  <div class="an-field">
                    <label class="an-field-label" [attr.for]="'lembrete-ref-' + i">{{ 'modelos.lembreteQuando' | transloco }}</label>
                    <select [id]="'lembrete-ref-' + i" class="an-input" formControlName="ref">
                      <option value="INICIO">{{ 'modelos.lembreteInicio' | transloco }}</option>
                      <option value="PRAZO">{{ 'modelos.lembretePrazo' | transloco }}</option>
                    </select>
                  </div>
                  <div class="an-field">
                    <label class="an-field-label" [attr.for]="'lembrete-dias-' + i">{{ 'modelos.lembreteDias' | transloco }}</label>
                    <input [id]="'lembrete-dias-' + i" class="an-input" type="number" min="-30" max="90" formControlName="dias" />
                    <span class="an-field-hint">{{ 'modelos.lembreteDiasDica' | transloco }}</span>
                  </div>
                  <div class="reminder-row__foot">
                    <label class="check--inline">
                      <input type="checkbox" formControlName="alertaContador" /> {{ 'modelos.lembreteAlerta' | transloco }}
                    </label>
                    @if (!somenteLeitura()) {
                      <button class="an-btn an-btn-sm an-btn-danger" type="button" (click)="removerLembrete(i)">{{ 'comum.remover' | transloco }}</button>
                    }
                  </div>
                </div>
              </div>
            }
          </fieldset>
          @if (!somenteLeitura()) {
            <div class="actions">
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" (click)="adicionarLembrete()">
                {{ 'modelos.adicionarLembrete' | transloco }}
              </button>
            </div>
          }

          <h2>{{ 'modelos.itens' | transloco }}</h2>
          <fieldset class="stack" [disabled]="somenteLeitura()" style="border: 0; padding: 0; margin: 0" formArrayName="itens">
            @for (item of itens.controls; track item; let i = $index) {
              <div class="item-card" [formGroupName]="i">
                <div class="item-card__bar">
                  <strong>{{ 'modelos.itemN' | transloco: { n: i + 1 } }}</strong>
                  @if (!somenteLeitura()) {
                    <span class="actions">
                      <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="i === 0" (click)="mover(i, -1)"
                              [attr.aria-label]="'modelos.subir' | transloco">↑</button>
                      <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="i === itens.length - 1" (click)="mover(i, 1)"
                              [attr.aria-label]="'modelos.descer' | transloco">↓</button>
                      <button class="an-btn an-btn-sm an-btn-danger" type="button" (click)="removerItem(i)">{{ 'comum.remover' | transloco }}</button>
                    </span>
                  }
                </div>
                <div class="an-field">
                  <label class="an-field-label" [attr.for]="'item-titulo-' + i">{{ 'modelos.itemTitulo' | transloco }}</label>
                  <input [id]="'item-titulo-' + i" class="an-input" type="text" formControlName="titulo" autocomplete="off" />
                </div>
                <div class="an-field">
                  <label class="an-field-label" [attr.for]="'item-instrucao-' + i">{{ 'modelos.itemInstrucao' | transloco }}</label>
                  <span class="an-field-hint">{{ 'modelos.itemInstrucaoDica' | transloco }}</span>
                  <textarea [id]="'item-instrucao-' + i" class="an-input" formControlName="instrucao" rows="4" maxlength="1500"></textarea>
                </div>
                <div class="grid-2">
                  <div class="an-field">
                    <label class="an-field-label" [attr.for]="'item-porque-' + i">{{ 'modelos.itemPorQue' | transloco }}</label>
                    <span class="an-field-hint">{{ 'modelos.itemPorQueDica' | transloco }}</span>
                    <textarea [id]="'item-porque-' + i" class="an-input" formControlName="porQue" rows="3" maxlength="300"></textarea>
                  </div>
                  <div class="an-field">
                    <label class="an-field-label" [attr.for]="'item-exemplo-' + i">{{ 'modelos.itemExemplo' | transloco }}</label>
                    <span class="an-field-hint">{{ 'modelos.itemExemploDica' | transloco }}</span>
                    <textarea [id]="'item-exemplo-' + i" class="an-input" formControlName="exemplo" rows="3" maxlength="300"></textarea>
                  </div>
                </div>
                <div class="an-field">
                  <label class="an-field-label" [attr.for]="'item-opcoes-' + i">{{ 'modelos.itemOpcoes' | transloco }}</label>
                  <span class="an-field-hint">{{ 'modelos.itemOpcoesDica' | transloco }}</span>
                  <app-chips-input
                    [inputId]="'item-opcoes-' + i"
                    [value]="item.controls.opcoesNaoSeAplica.value"
                    (valueChange)="item.controls.opcoesNaoSeAplica.setValue($event)"
                    [placeholder]="'modelos.itemOpcoesPlaceholder' | transloco"
                    [commaCommits]="false"
                    [maxLength]="80"
                    [maxItems]="maxOpcoes"
                  />
                  @if (!somenteLeitura()) {
                    <span class="actions field-extra">
                      <span class="text-sm text-muted">{{ 'modelos.itemOpcoesSugestoes' | transloco }}</span>
                      @for (chave of sugestoesOpcoes; track chave) {
                        <button class="an-btn an-btn-sm an-btn-ghost" type="button" (click)="sugerirOpcao(item, chave)">+ {{ chave | transloco }}</button>
                      }
                    </span>
                  }
                </div>
                <div class="grid-2">
                  <div class="an-field">
                    <label class="an-field-label" [attr.for]="'item-tipo-' + i">{{ 'modelos.itemTipo' | transloco }}</label>
                    <select [id]="'item-tipo-' + i" class="an-input" formControlName="tipo">
                      @for (t of tipos; track t) {
                        <option [value]="t">{{ 'modelos.tipos.' + t | transloco }}</option>
                      }
                    </select>
                  </div>
                  <div class="stack-sm field-aside field-aside--stack">
                    <label class="check--inline"><input type="checkbox" formControlName="obrigatorio" /> {{ 'modelos.itemObrigatorio' | transloco }}</label>
                    <label class="check--inline"><input type="checkbox" formControlName="sensivel" /> {{ 'modelos.itemSensivel' | transloco }}</label>
                    @if (item.controls.tipo.value === 'SIM_NAO') {
                      <label class="check--inline"><input type="checkbox" formControlName="pedeArquivoSeSim" /> {{ 'modelos.itemPedeArquivo' | transloco }}</label>
                    }
                  </div>
                </div>
              </div>
            }
          </fieldset>
          @if (!somenteLeitura()) {
            <div class="actions">
              <button class="an-btn an-btn-md an-btn-secondary" type="button" (click)="adicionarItem()">{{ 'modelos.adicionarItem' | transloco }}</button>
            </div>

            <div class="actions">
              <button class="an-btn an-btn-md an-btn-primary" type="submit" [disabled]="enviando()">
                {{ (enviando() ? 'comum.salvando' : 'comum.salvar') | transloco }}
              </button>
              @if (modelo(); as m) {
                @if (m.arquivado) {
                  <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="enviando()" (click)="restaurar()">{{ 'comum.restaurar' | transloco }}</button>
                } @else {
                  <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="enviando()" (click)="arquivar()">{{ 'comum.arquivar' | transloco }}</button>
                }
              }
            </div>
          }
        </form>
      }
    </section>
  `,
})
export class TemplateEditPage implements OnInit {
  private readonly api = inject(TemplatesApi);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly categorias = CATEGORIAS;
  protected readonly tipos = TIPOS;
  protected readonly maxOpcoes = MAX_OPCOES;
  protected readonly sugestoesOpcoes = SUGESTOES_OPCOES;
  protected readonly form = this.fb.group({
    nome: ['', [Validators.required, Validators.maxLength(120)]],
    descricao: [''],
    categoria: ['OUTRO'],
    prazoPadraoDias: [5, [Validators.required, Validators.min(1), Validators.max(90)]],
    revisadoPorContador: [false],
    lembretes: this.fb.array<LembreteForm>([]),
    itens: this.fb.array<ItemForm>([]),
  });
  protected readonly modelo = signal<Modelo | null>(null);
  protected readonly carregando = signal(true);
  protected readonly enviando = signal(false);
  protected readonly erro = signal('');
  protected readonly aviso = signal('');
  protected readonly somenteLeitura = computed(() => this.modelo()?.somenteLeitura ?? false);

  protected get lembretes(): FormArray<LembreteForm> {
    return this.form.controls.lembretes;
  }

  protected get itens(): FormArray<ItemForm> {
    return this.form.controls.itens;
  }

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      try {
        this.adotar(await this.api.get(id));
        if (history.state?.copiado) {
          this.aviso.set(this.i18n.translate('modelos.copiado'));
        } else if (history.state?.criado) {
          this.aviso.set(this.i18n.translate('modelos.criado'));
        }
      } catch (error) {
        this.erro.set((error as ApiError).detail);
      }
    } else {
      this.adicionarItem();
      this.adicionarPadraoDeLembretes();
    }
    this.carregando.set(false);
  }

  protected adicionarItem(item?: ItemModelo): void {
    this.itens.push(
      this.fb.group({
        titulo: [item?.titulo ?? '', [Validators.required, Validators.maxLength(200)]],
        instrucao: [item?.instrucao ?? ''],
        porQue: [item?.porQue ?? ''],
        exemplo: [item?.exemplo ?? ''],
        opcoesNaoSeAplica: [item?.opcoesNaoSeAplica ?? ([] as string[])],
        tipo: [item?.tipo ?? ('ARQUIVO' as TipoItem)],
        obrigatorio: [item?.obrigatorio ?? true],
        sensivel: [item?.sensivel ?? false],
        pedeArquivoSeSim: [item?.pedeArquivoSeSim ?? false],
      }),
    );
  }

  /** Acrescenta uma opção sugerida de "não se aplica" (sem repetir e respeitando o limite). */
  protected sugerirOpcao(item: ItemForm, chave: string): void {
    const texto = this.i18n.translate(chave);
    const atuais = item.controls.opcoesNaoSeAplica.value;
    if (atuais.length < MAX_OPCOES && !atuais.some((o) => o.toLowerCase() === texto.toLowerCase())) {
      item.controls.opcoesNaoSeAplica.setValue([...atuais, texto]);
    }
  }

  protected removerItem(index: number): void {
    this.itens.removeAt(index);
  }

  protected mover(index: number, delta: number): void {
    const control = this.itens.at(index);
    this.itens.removeAt(index);
    this.itens.insert(index + delta, control);
  }

  protected adicionarLembrete(passo?: PassoLembrete): void {
    this.lembretes.push(
      this.fb.group({
        ref: [passo?.ref ?? ('PRAZO' as 'INICIO' | 'PRAZO')],
        dias: [passo?.dias ?? 0],
        alertaContador: [passo?.alertaContador ?? false],
      }),
    );
  }

  protected removerLembrete(index: number): void {
    this.lembretes.removeAt(index);
  }

  protected async salvar(): Promise<void> {
    if (this.form.invalid || this.itens.length === 0) {
      this.form.markAllAsTouched();
      this.erro.set(this.i18n.translate(this.itens.length === 0 ? 'modelos.semItens' : 'modelos.revise'));
      return;
    }
    const value = this.form.getRawValue();
    const body: ModeloEntrada = {
      nome: value.nome,
      descricao: value.descricao.trim() || null,
      categoria: value.categoria,
      prazoPadraoDias: value.prazoPadraoDias,
      revisadoPorContador: value.revisadoPorContador,
      sequenciaLembretes: value.lembretes.map((l) => ({ ref: l.ref, dias: Number(l.dias), alertaContador: l.alertaContador })),
      itens: value.itens.map((i) => ({
        titulo: i.titulo,
        instrucao: i.instrucao.trim() || null,
        porQue: i.porQue.trim() || null,
        exemplo: i.exemplo.trim() || null,
        opcoesNaoSeAplica: i.opcoesNaoSeAplica,
        tipo: i.tipo,
        obrigatorio: i.obrigatorio,
        sensivel: i.sensivel,
        pedeArquivoSeSim: i.tipo === 'SIM_NAO' && i.pedeArquivoSeSim,
      })),
    };
    await this.executar(async () => {
      const atual = this.modelo();
      if (atual) {
        this.adotar(await this.api.update(atual.id, body));
        this.aviso.set(this.i18n.translate('modelos.salvo'));
      } else {
        const criado = await this.api.create(body);
        await this.router.navigate(['/modelos', criado.id], { state: { criado: true } });
      }
    });
  }

  protected async usar(): Promise<void> {
    const atual = this.modelo();
    if (atual) {
      await this.executar(async () => {
        const copia = await this.api.duplicate(atual.id);
        await this.router.navigate(['/modelos', copia.id], { state: { copiado: true } });
      });
    }
  }

  protected async arquivar(): Promise<void> {
    const atual = this.modelo();
    if (atual) {
      await this.executar(async () => this.adotar(await this.api.archive(atual.id)));
    }
  }

  protected async restaurar(): Promise<void> {
    const atual = this.modelo();
    if (atual) {
      await this.executar(async () => this.adotar(await this.api.restore(atual.id)));
    }
  }

  private adotar(modelo: Modelo): void {
    this.modelo.set(modelo);
    this.form.patchValue({
      nome: modelo.nome,
      descricao: modelo.descricao ?? '',
      categoria: modelo.categoria,
      prazoPadraoDias: modelo.prazoPadraoDias,
      revisadoPorContador: modelo.revisadoPorContador,
    });
    this.lembretes.clear();
    modelo.sequenciaLembretes.forEach((passo) => this.adicionarLembrete(passo));
    this.itens.clear();
    modelo.itens.forEach((item) => this.adicionarItem(item));
  }

  private adicionarPadraoDeLembretes(): void {
    [
      { ref: 'INICIO', dias: 0, alertaContador: false },
      { ref: 'INICIO', dias: 2, alertaContador: false },
      { ref: 'PRAZO', dias: -1, alertaContador: false },
      { ref: 'PRAZO', dias: 0, alertaContador: false },
      { ref: 'PRAZO', dias: 1, alertaContador: false },
      { ref: 'PRAZO', dias: 3, alertaContador: true },
    ].forEach((passo) => this.adicionarLembrete(passo as PassoLembrete));
  }

  private async executar(action: () => Promise<void>): Promise<void> {
    this.erro.set('');
    this.aviso.set('');
    this.enviando.set(true);
    try {
      await action();
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.enviando.set(false);
    }
  }
}
