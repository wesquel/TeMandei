import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ConfiguracoesEscritorio, OfficeApi } from '../core/api';
import { AuthService } from '../core/auth.service';
import { Dialog } from '../shared/dialog';
import { PasswordInput } from '../shared/password-input';

/** Fusos do Brasil mais usados; o fuso atual do escritório entra na lista mesmo que não seja um destes. */
const FUSOS = [
  'America/Sao_Paulo',
  'America/Bahia',
  'America/Fortaleza',
  'America/Recife',
  'America/Belem',
  'America/Manaus',
  'America/Cuiaba',
  'America/Campo_Grande',
  'America/Porto_Velho',
  'America/Rio_Branco',
  'America/Noronha',
];

interface Formulario {
  nome: string;
  fuso: string;
  diasRetencao: number;
  lembreteInicio: number;
  lembreteFim: number;
  remetenteNome: string;
  responderPara: string;
}

/**
 * Configurações do escritório: nome, fuso, retenção dos arquivos, horário dos lembretes, remetente dos e-mails, logo e
 * cancelamento (30 dias para exportar e depois exclusão total). Todos consultam; só administradores alteram.
 */
@Component({
  selector: 'app-settings-page',
  imports: [ReactiveFormsModule, RouterLink, TranslocoPipe, DatePipe, Icon, Dialog, PasswordInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page page--narrow">
      <header class="page-header">
        <div class="page-header__text">
          <h1>{{ 'config.titulo' | transloco }}</h1>
          <p class="text-muted">{{ (admin() ? 'config.subtitulo' : 'config.subtituloLeitura') | transloco }}</p>
        </div>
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

        <form class="an-card stack" (submit)="$event.preventDefault(); salvar()">
          <h2>{{ 'config.escritorio' | transloco }}</h2>
          <div class="an-field">
            <label class="an-field-label" for="cfg-nome">{{ 'config.nome' | transloco }}</label>
            <input id="cfg-nome" class="an-input" maxlength="120" [disabled]="!admin()" [value]="form().nome" (input)="mudar('nome', $any($event.target).value)" />
          </div>
          <div class="an-field">
            <label class="an-field-label" for="cfg-fuso">{{ 'config.fuso' | transloco }}</label>
            <select id="cfg-fuso" class="an-input" [disabled]="!admin()" (change)="mudar('fuso', $any($event.target).value)">
              @for (z of fusos(); track z) {
                <option [value]="z" [selected]="z === form().fuso">{{ z }}</option>
              }
            </select>
            <span class="an-field-hint">{{ 'config.fusoDica' | transloco }}</span>
          </div>

          <h2>{{ 'config.emails' | transloco }}</h2>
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
          <span class="an-field-hint">{{ 'config.lembreteDica' | transloco }}</span>
          <div class="grid-2">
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
          </div>

          <h2>{{ 'config.arquivos' | transloco }}</h2>
          <div class="an-field">
            <label class="an-field-label" for="cfg-retencao">{{ 'config.retencao' | transloco }}</label>
            <input id="cfg-retencao" class="an-input" type="number" min="7" max="3650" [disabled]="!admin()" [value]="form().diasRetencao"
                   (input)="mudar('diasRetencao', +$any($event.target).value)" />
            <span class="an-field-hint">{{ 'config.retencaoDica' | transloco }}</span>
          </div>

          @if (admin()) {
            <div class="actions">
              <button class="an-btn an-btn-md an-btn-primary" type="submit" [disabled]="ocupado()">
                {{ (ocupado() ? 'comum.salvando' : 'comum.salvar') | transloco }}
              </button>
            </div>
          }
        </form>

        <div class="an-card stack">
          <h2>{{ 'config.logo' | transloco }}</h2>
          <p class="text-muted">{{ 'config.logoDica' | transloco }}</p>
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
        </div>

        @if (admin()) {
          <div class="an-card stack">
            <h2>{{ 'config.equipe' | transloco }}</h2>
            <p class="text-muted">{{ 'config.equipeDica' | transloco }}</p>
            <div class="actions">
              <a class="an-btn an-btn-sm an-btn-secondary" routerLink="/equipe"><app-icon name="group" [size]="15" />{{ 'config.gerenciarEquipe' | transloco }}</a>
            </div>
          </div>

          @if (!c.canceladoEm) {
            <div class="an-card stack danger-zone">
              <h2>{{ 'config.cancelarTitulo' | transloco }}</h2>
              <p class="text-muted">{{ 'config.cancelarTexto' | transloco }}</p>
              <div class="actions">
                <button class="an-btn an-btn-sm an-btn-danger" type="button" [disabled]="ocupado()" (click)="abrirCancelamento()">
                  <app-icon name="block" [size]="15" />{{ 'config.cancelar' | transloco }}
                </button>
              </div>
            </div>
          }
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
export class SettingsPage implements OnInit {
  private readonly api = inject(OfficeApi);
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(TranslocoService);

  protected readonly horas = Array.from({ length: 24 }, (_, h) => h);
  protected readonly config = signal<ConfiguracoesEscritorio | null>(null);
  protected readonly form = signal<Formulario>({
    nome: '',
    fuso: 'America/Sao_Paulo',
    diasRetencao: 90,
    lembreteInicio: 8,
    lembreteFim: 20,
    remetenteNome: '',
    responderPara: '',
  });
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
    return FUSOS.includes(atual) ? FUSOS : [atual, ...FUSOS];
  });
  protected readonly logoUrl = computed(() => `/api/escritorio/logo?v=${this.versaoLogo()}`);

  async ngOnInit(): Promise<void> {
    try {
      this.aplicar(await this.api.get());
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }

  protected mudar<K extends keyof Formulario>(campo: K, valor: Formulario[K]): void {
    this.form.update((f) => ({ ...f, [campo]: valor }));
  }

  protected async salvar(): Promise<void> {
    const f = this.form();
    if (f.lembreteInicio >= f.lembreteFim) {
      this.erro.set(this.i18n.translate('config.erroJanela'));
      return;
    }
    await this.executar(async () => {
      this.aplicar(
        await this.api.update({
          nome: f.nome.trim(),
          fuso: f.fuso,
          diasRetencao: f.diasRetencao,
          lembreteInicio: f.lembreteInicio,
          lembreteFim: f.lembreteFim,
          remetenteNome: f.remetenteNome.trim() || null,
          responderPara: f.responderPara.trim() || null,
        }),
      );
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
      this.aplicar(await this.api.uploadLogo(arquivo));
      this.versaoLogo.update((v) => v + 1);
      this.sucesso.set(this.i18n.translate('config.logoSalvo'));
    });
  }

  protected removerLogo(): Promise<void> {
    return this.executar(async () => {
      this.aplicar(await this.api.removeLogo());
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
    });
  }

  private async executar(acao: () => Promise<void>): Promise<void> {
    this.ocupado.set(true);
    this.erro.set('');
    this.sucesso.set('');
    try {
      await acao();
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.ocupado.set(false);
    }
  }
}
