import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ConfiguracoesEscritorio, OfficeApi } from '../core/api';
import { AuthService } from '../core/auth.service';
import { TemAlteracoes } from '../core/unsaved.guard';
import { Dialog } from '../shared/dialog';
import { PasswordInput } from '../shared/password-input';
import { SectionCard } from '../shared/section-card';
import { PassoDoTour } from '../shared/tour';
import { TourAjuda } from '../shared/tour-ajuda';

/** Passo a passo de Configurações, na ordem em que os cartões aparecem (abre sozinho no primeiro acesso e pelo botão de ajuda). */
const PASSOS_TOUR: PassoDoTour[] = [
  { alvo: '[data-cartao="escritorio"]', titulo: 'tour.config.escritorio.titulo', texto: 'tour.config.escritorio.texto' },
  { alvo: '[data-cartao="arquivos"]', titulo: 'tour.config.arquivos.titulo', texto: 'tour.config.arquivos.texto' },
  { alvo: '[data-cartao="atrasos"]', titulo: 'tour.config.atrasos.titulo', texto: 'tour.config.atrasos.texto' },
  { alvo: '[data-cartao="emails"]', titulo: 'tour.config.emails.titulo', texto: 'tour.config.emails.texto' },
  { alvo: '[data-cartao="logo"]', titulo: 'tour.config.logo.titulo', texto: 'tour.config.logo.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

/** Fusos do Brasil com o nome que a pessoa reconhece; um fuso fora da lista aparece como veio. */
const FUSOS: Record<string, string> = {
  'America/Sao_Paulo': 'Brasília e São Paulo (UTC−3)',
  'America/Bahia': 'Salvador (UTC−3)',
  'America/Fortaleza': 'Fortaleza (UTC−3)',
  'America/Recife': 'Recife (UTC−3)',
  'America/Belem': 'Belém (UTC−3)',
  'America/Manaus': 'Manaus (UTC−4)',
  'America/Cuiaba': 'Cuiabá (UTC−4)',
  'America/Campo_Grande': 'Campo Grande (UTC−4)',
  'America/Porto_Velho': 'Porto Velho (UTC−4)',
  'America/Rio_Branco': 'Rio Branco (UTC−5)',
  'America/Noronha': 'Fernando de Noronha (UTC−2)',
};

/** Prazos de guarda que cobrem quase todo escritório; qualquer outro valor (7 a 365) vai em "Outro". */
const RETENCOES = [30, 60, 90, 180, 365];
const OUTRO = 'outro';

interface Formulario {
  nome: string;
  fuso: string;
  diasRetencao: number;
  lembreteInicio: number;
  lembreteFim: number;
  remetenteNome: string;
  responderPara: string;
  diasParada: number;
}

type Cartao = 'escritorio' | 'emails' | 'arquivos' | 'atrasos';

/**
 * Configurações do escritório, em cartões: cada tema tem o próprio Salvar (só ativo quando algo mudou). O logo grava na hora
 * de enviar, e o cancelamento (30 dias para exportar e depois exclusão total) fica recolhido no fim. Todos consultam; só
 * administradores alteram.
 */
@Component({
  selector: 'app-settings-page',
  imports: [ReactiveFormsModule, TranslocoPipe, DatePipe, Icon, Dialog, PasswordInput, SectionCard, TourAjuda],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <h1>{{ 'config.titulo' | transloco }}</h1>
          <p class="text-muted">{{ (admin() ? 'config.subtitulo' : 'config.subtituloLeitura') | transloco }}</p>
        </div>
        <app-tour-ajuda tourId="configuracoes" [passos]="passosTour" [pronto]="config() !== null" />
      </header>

      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }
      @if (sucesso()) {
        <p class="an-alert an-alert-success" role="status">{{ sucesso() }}</p>
      }

      @if (config(); as c) {
        @if (c.canceladoEm && c.exclusaoEm) {
          <div class="an-alert an-alert-warning stack-sm" role="status">
            <p><strong>{{ 'config.canceladoTitulo' | transloco }}</strong></p>
            <p>{{ 'config.canceladoTexto' | transloco: { data: (c.exclusaoEm | date: 'dd/MM/yyyy') } }}</p>
            @if (admin()) {
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="reativar()">
                <app-icon name="undo" [size]="15" />{{ 'config.reativar' | transloco }}
              </button>
            }
          </div>
        }

        <div class="cards-grid">
          <div class="cards-col">
            <app-section-card cartao="escritorio" [title]="'config.escritorio' | transloco" [description]="'config.escritorioDica' | transloco"
                              [editavel]="admin()" [dirty]="sujo('escritorio')" [saving]="ocupado()" (save)="salvar('escritorio')">
              <div class="an-field">
                <label class="an-field-label" for="cfg-nome">{{ 'config.nome' | transloco }}</label>
                <input id="cfg-nome" class="an-input" maxlength="120" [disabled]="!admin()" [value]="form().nome" (input)="mudar('nome', $any($event.target).value)" />
              </div>
              <div class="an-field">
                <label class="an-field-label" for="cfg-fuso">{{ 'config.fuso' | transloco }}</label>
                <select id="cfg-fuso" class="an-input" [disabled]="!admin()" (change)="mudar('fuso', $any($event.target).value)">
                  @for (z of fusos(); track z.id) {
                    <option [value]="z.id" [selected]="z.id === form().fuso">{{ z.nome }}</option>
                  }
                </select>
                <span class="an-field-hint">{{ 'config.fusoDica' | transloco }}</span>
              </div>
            </app-section-card>

            <app-section-card cartao="arquivos" [title]="'config.arquivos' | transloco" [description]="'config.arquivosDica' | transloco"
                              [editavel]="admin()" [dirty]="sujo('arquivos')" [saving]="ocupado()" (save)="salvar('arquivos')">
              <div class="an-field">
                <label class="an-field-label" for="cfg-retencao">{{ 'config.retencao' | transloco }}</label>
                <select id="cfg-retencao" class="an-input" [disabled]="!admin()" (change)="escolherRetencao($any($event.target).value)">
                  @for (d of retencoes; track d) {
                    <option [value]="d" [selected]="!retencaoOutro() && d === form().diasRetencao">{{ 'config.retencaoDias' | transloco: { n: d } }}</option>
                  }
                  <option [value]="outro" [selected]="retencaoOutro()">{{ 'config.retencaoOutro' | transloco }}</option>
                </select>
                @if (retencaoOutro()) {
                  <input id="cfg-retencao-outro" class="an-input" type="number" min="7" max="365" [disabled]="!admin()" [value]="form().diasRetencao"
                         [attr.aria-label]="'config.retencao' | transloco" (input)="mudar('diasRetencao', +$any($event.target).value)" />
                }
                <span class="an-field-hint">{{ 'config.retencaoDicaCurta' | transloco }}</span>
              </div>
              <details class="hint-more">
                <summary>{{ 'comum.saibaMais' | transloco }}</summary>
                <p class="text-sm text-muted">{{ 'config.retencaoDica' | transloco }}</p>
              </details>
            </app-section-card>

            <app-section-card cartao="atrasos" [title]="'config.atrasos' | transloco" [description]="'config.atrasosDica' | transloco"
                              [editavel]="admin()" [dirty]="sujo('atrasos')" [saving]="ocupado()" (save)="salvar('atrasos')">
              <div class="an-field">
                <label class="an-field-label" for="cfg-parada">{{ 'config.diasParada' | transloco }}</label>
                <input id="cfg-parada" class="an-input" type="number" min="7" max="365" [disabled]="!admin()" [value]="form().diasParada"
                       (input)="mudar('diasParada', +$any($event.target).value)" />
                <span class="an-field-hint">{{ 'config.diasParadaDica' | transloco }}</span>
              </div>
            </app-section-card>
          </div>
          <div class="cards-col">
            <app-section-card cartao="emails" [title]="'config.emails' | transloco" [description]="'config.emailsDica' | transloco"
                              [editavel]="admin()" [dirty]="sujo('emails')" [saving]="ocupado()" (save)="salvar('emails')">
              <div class="grid-2">
                <div class="an-field">
                  <label class="an-field-label" for="cfg-inicio">{{ 'config.lembreteInicio' | transloco }}</label>
                  <select id="cfg-inicio" class="an-input" [disabled]="!admin()" (change)="mudar('lembreteInicio', +$any($event.target).value)">
                    @for (h of horas; track h) {
                      <option [value]="h" [selected]="h === form().lembreteInicio">{{ h }}h</option>
                    }
                  </select>
                </div>
                <div class="an-field">
                  <label class="an-field-label" for="cfg-fim">{{ 'config.lembreteFim' | transloco }}</label>
                  <select id="cfg-fim" class="an-input" [disabled]="!admin()" (change)="mudar('lembreteFim', +$any($event.target).value)">
                    @for (h of horas; track h) {
                      <option [value]="h" [selected]="h === form().lembreteFim">{{ h }}h</option>
                    }
                  </select>
                </div>
              </div>
              <details class="hint-more">
                <summary>{{ 'comum.saibaMais' | transloco }}</summary>
                <p class="text-sm text-muted">{{ 'config.lembreteDica' | transloco }}</p>
              </details>
              <div class="an-field">
                <label class="an-field-label" for="cfg-remetente">{{ 'config.remetente' | transloco }}</label>
                <input id="cfg-remetente" class="an-input" maxlength="80" [disabled]="!admin()" [value]="form().remetenteNome"
                       [placeholder]="c.nome" (input)="mudar('remetenteNome', $any($event.target).value)" />
                <span class="an-field-hint">{{ 'config.remetenteDica' | transloco }}</span>
              </div>
              <div class="an-field">
                <label class="an-field-label" for="cfg-responder">{{ 'config.responderPara' | transloco }}</label>
                <input id="cfg-responder" class="an-input" type="email" maxlength="200" [disabled]="!admin()" [value]="form().responderPara"
                       (input)="mudar('responderPara', $any($event.target).value)" />
                <span class="an-field-hint">{{ 'config.responderParaDica' | transloco }}</span>
              </div>
            </app-section-card>

            <app-section-card cartao="logo" [title]="'config.logo' | transloco" [description]="'config.logoDica' | transloco" [editavel]="false">
              @if (c.temLogo) {
                <img class="logo-preview" [src]="logoUrl()" [alt]="'config.logoAlt' | transloco" width="120" height="80" />
              }
              @if (admin()) {
                <div class="actions">
                  <label class="an-btn an-btn-sm an-btn-secondary" for="cfg-logo">
                    <app-icon name="upload" [size]="15" />{{ (c.temLogo ? 'config.trocarLogo' : 'config.enviarLogo') | transloco }}
                  </label>
                  <input id="cfg-logo" class="sr-only" type="file" accept=".png,.jpg,.jpeg,image/png,image/jpeg" (change)="enviarLogo($event)" />
                  @if (c.temLogo) {
                    <button class="an-btn an-btn-sm an-btn-ghost" type="button" [disabled]="ocupado()" (click)="removerLogo()">
                      <app-icon name="delete" [size]="15" />{{ 'config.removerLogo' | transloco }}
                    </button>
                  }
                </div>
              }
            </app-section-card>
          </div>
        </div>

        @if (admin() && !c.canceladoEm) {
          <details class="danger-details">
            <summary>{{ 'config.zonaDePerigo' | transloco }}</summary>
            <div class="an-card stack danger-zone">
              <h2>{{ 'config.cancelarTitulo' | transloco }}</h2>
              <p class="text-muted">{{ 'config.cancelarTexto' | transloco }}</p>
              <div class="actions">
                <button class="an-btn an-btn-sm an-btn-danger" type="button" [disabled]="ocupado()" (click)="abrirCancelamento()">
                  <app-icon name="block" [size]="15" />{{ 'config.cancelar' | transloco }}
                </button>
              </div>
            </div>
          </details>
        }

        @if (cancelando()) {
          <app-dialog [title]="'config.cancelarTitulo' | transloco" (closed)="cancelando.set(false)">
            <p>{{ 'config.cancelarConfirmacao' | transloco }}</p>
            @if (erroCancelar()) {
              <p class="an-alert an-alert-danger" role="alert">{{ erroCancelar() }}</p>
            }
            <div class="an-field">
              <label class="an-field-label" for="cfg-senha">{{ 'config.senha' | transloco }}</label>
              <app-password-input inputId="cfg-senha" [formControl]="senha" autocomplete="current-password" />
            </div>
            <div dialogActions>
              <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="cancelando.set(false)">{{ 'comum.cancelar' | transloco }}</button>
              <span class="dlg__spacer"></span>
              <button class="an-btn an-btn-md an-btn-danger" type="button" [disabled]="ocupado() || !senha.value" (click)="cancelar()">
                {{ 'config.confirmarCancelamento' | transloco }}
              </button>
            </div>
          </app-dialog>
        }
      } @else if (!erro()) {
        <div class="skeleton" style="height: 220px"></div>
      }
    </section>
  `,
})
export class SettingsPage implements OnInit, TemAlteracoes {
  private readonly api = inject(OfficeApi);
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(TranslocoService);

  protected readonly passosTour = PASSOS_TOUR;
  protected readonly horas = Array.from({ length: 24 }, (_, h) => h);
  protected readonly retencoes = RETENCOES;
  protected readonly outro = OUTRO;
  protected readonly config = signal<ConfiguracoesEscritorio | null>(null);
  protected readonly form = signal<Formulario>({
    nome: '',
    fuso: 'America/Sao_Paulo',
    diasRetencao: 90,
    lembreteInicio: 8,
    lembreteFim: 20,
    remetenteNome: '',
    responderPara: '',
    diasParada: 30,
  });
  /** O usuário escolheu "Outro" na retenção (ou o valor gravado não é um dos prontos). */
  private readonly outroEscolhido = signal(false);
  protected readonly erro = signal('');
  protected readonly sucesso = signal('');
  protected readonly ocupado = signal(false);
  protected readonly cancelando = signal(false);
  protected readonly erroCancelar = signal('');
  protected readonly senha = new FormControl('', { nonNullable: true });
  protected readonly versaoLogo = signal(0);
  protected readonly admin = computed(() => this.auth.usuario()?.papel === 'ADMIN');
  protected readonly fusos = computed(() => {
    const atual = this.form().fuso;
    const lista = Object.entries(FUSOS).map(([id, nome]) => ({ id, nome }));
    return atual in FUSOS ? lista : [{ id: atual, nome: atual }, ...lista];
  });
  protected readonly retencaoOutro = computed(() => this.outroEscolhido() || !RETENCOES.includes(this.form().diasRetencao));
  protected readonly logoUrl = computed(() => `/api/escritorio/logo?v=${this.versaoLogo()}`);

  async ngOnInit(): Promise<void> {
    try {
      this.aplicar(await this.api.get());
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }

  temAlteracoes(): boolean {
    return this.sujo('escritorio') || this.sujo('emails') || this.sujo('arquivos') || this.sujo('atrasos');
  }

  protected mudar<K extends keyof Formulario>(campo: K, valor: Formulario[K]): void {
    this.sucesso.set('');
    this.form.update((f) => ({ ...f, [campo]: valor }));
  }

  protected escolherRetencao(valor: string): void {
    if (valor === OUTRO) {
      this.outroEscolhido.set(true);
      return;
    }
    this.outroEscolhido.set(false);
    this.mudar('diasRetencao', Number(valor));
  }

  /** Algo deste cartão mudou em relação ao que está gravado? */
  protected sujo(cartao: Cartao): boolean {
    const c = this.config();
    if (!c) {
      return false;
    }
    const f = this.form();
    switch (cartao) {
      case 'escritorio':
        return f.nome !== c.nome || f.fuso !== c.fuso;
      case 'emails':
        return f.lembreteInicio !== c.lembreteInicio || f.lembreteFim !== c.lembreteFim || f.remetenteNome !== (c.remetenteNome ?? '')
          || f.responderPara !== (c.responderPara ?? '');
      case 'arquivos':
        return f.diasRetencao !== c.diasRetencao;
      case 'atrasos':
        return f.diasParada !== c.diasParada;
    }
  }

  /** Grava só os campos do cartão; o resto vai com o que já estava gravado (alterações pendentes de outro cartão não vão junto). */
  protected async salvar(cartao: Cartao): Promise<void> {
    const c = this.config();
    if (!c) {
      return;
    }
    const f = this.form();
    if (cartao === 'emails' && f.lembreteInicio >= f.lembreteFim) {
      this.erro.set(this.i18n.translate('config.erroJanela'));
      return;
    }
    if (cartao === 'atrasos' && !(Number.isInteger(f.diasParada) && f.diasParada >= 7 && f.diasParada <= 365)) {
      this.erro.set(this.i18n.translate('config.erroParada'));
      return;
    }
    const base = {
      nome: c.nome,
      fuso: c.fuso,
      diasRetencao: c.diasRetencao,
      lembreteInicio: c.lembreteInicio,
      lembreteFim: c.lembreteFim,
      remetenteNome: c.remetenteNome,
      responderPara: c.responderPara,
      diasParada: c.diasParada,
    };
    if (cartao === 'escritorio') {
      Object.assign(base, { nome: f.nome.trim(), fuso: f.fuso });
    } else if (cartao === 'emails') {
      Object.assign(base, {
        lembreteInicio: f.lembreteInicio,
        lembreteFim: f.lembreteFim,
        remetenteNome: f.remetenteNome.trim() || null,
        responderPara: f.responderPara.trim() || null,
      });
    } else if (cartao === 'atrasos') {
      Object.assign(base, { diasParada: f.diasParada });
    } else {
      Object.assign(base, { diasRetencao: f.diasRetencao });
    }
    const pendente = this.form();
    await this.executar(async () => {
      const gravada = await this.api.update(base);
      this.config.set(gravada);
      // o que ainda estava digitado nos outros cartões continua lá, sem ser perdido
      this.form.set({
        ...pendente,
        ...(cartao === 'escritorio' ? { nome: gravada.nome, fuso: gravada.fuso } : {}),
        ...(cartao === 'emails'
          ? {
              lembreteInicio: gravada.lembreteInicio,
              lembreteFim: gravada.lembreteFim,
              remetenteNome: gravada.remetenteNome ?? '',
              responderPara: gravada.responderPara ?? '',
            }
          : {}),
        ...(cartao === 'arquivos' ? { diasRetencao: gravada.diasRetencao } : {}),
        ...(cartao === 'atrasos' ? { diasParada: gravada.diasParada } : {}),
      });
      this.outroEscolhido.set(false);
      this.sucesso.set(this.i18n.translate('config.salvo'));
    });
  }

  protected async enviarLogo(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const arquivo = input.files?.[0];
    input.value = '';
    if (!arquivo) {
      return;
    }
    await this.executar(async () => {
      this.config.set(await this.api.uploadLogo(arquivo));
      this.versaoLogo.update((v) => v + 1);
      this.sucesso.set(this.i18n.translate('config.logoSalvo'));
    });
  }

  protected removerLogo(): Promise<void> {
    return this.executar(async () => {
      this.config.set(await this.api.removeLogo());
      this.sucesso.set(this.i18n.translate('config.logoRemovido'));
    });
  }

  protected abrirCancelamento(): void {
    this.senha.reset('');
    this.erroCancelar.set('');
    this.cancelando.set(true);
  }

  protected async cancelar(): Promise<void> {
    this.ocupado.set(true);
    this.erroCancelar.set('');
    try {
      this.aplicar(await this.api.cancel(this.senha.value));
      this.cancelando.set(false);
    } catch (error) {
      this.erroCancelar.set((error as ApiError).detail);
    } finally {
      this.ocupado.set(false);
    }
  }

  protected reativar(): Promise<void> {
    return this.executar(async () => {
      this.aplicar(await this.api.reactivate());
      this.sucesso.set(this.i18n.translate('config.reativado'));
    });
  }

  private aplicar(config: ConfiguracoesEscritorio): void {
    this.config.set(config);
    this.form.set({
      nome: config.nome,
      fuso: config.fuso,
      diasRetencao: config.diasRetencao,
      lembreteInicio: config.lembreteInicio,
      lembreteFim: config.lembreteFim,
      remetenteNome: config.remetenteNome ?? '',
      responderPara: config.responderPara ?? '',
      diasParada: config.diasParada,
    });
    this.outroEscolhido.set(false);
  }

  private async executar(acao: () => Promise<void>): Promise<void> {
    this.erro.set('');
    this.sucesso.set('');
    this.ocupado.set(true);
    try {
      await acao();
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.ocupado.set(false);
    }
  }
}
