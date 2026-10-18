import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { NoticePreferencesApi, PreferenciasAvisos, SessaoAtiva, SessionsApi } from '../core/api';
import { AuthService, TwoFactorStatus } from '../core/auth.service';
import { PasswordInput } from '../shared/password-input';

/**
 * Segurança do perfil: ativar ou desativar a verificação em duas etapas (opcional, ADR 0012).
 * Por enquanto é a única configuração de segurança; sessões ativas e troca de senha entram depois.
 */
@Component({
  selector: 'app-security-page',
  imports: [ReactiveFormsModule, TranslocoPipe, PasswordInput, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page page--narrow">
      <header class="page-header">
        <div class="page-header__text">
          <h1>{{ 'seguranca.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'seguranca.subtitulo' | transloco }}</p>
        </div>
      </header>

      <div class="an-card stack">
        @if (aviso()) {
          <p class="an-alert an-alert-success" role="status">{{ aviso() }}</p>
        }

        @if (carregando()) {
          <p class="text-muted">{{ 'comum.carregando' | transloco }}</p>
        } @else if (status()?.ativo) {
          <p class="an-alert an-alert-success">
            {{ 'seguranca.ativada' | transloco: { n: status()?.codigosRecuperacaoRestantes } }}
          </p>

          <form class="stack" [formGroup]="form" (ngSubmit)="desativar()" novalidate>
            <h2>{{ 'seguranca.desativarTitulo' | transloco }}</h2>
            <p class="text-muted">{{ 'seguranca.desativarDica' | transloco }}</p>

            @if (erro()) {
              <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
            }

            <div class="an-field">
              <label class="an-field-label" for="senha">{{ 'seguranca.senha' | transloco }}</label>
              <app-password-input inputId="senha" formControlName="senha" autocomplete="current-password" />
            </div>
            <div class="an-field">
              <label class="an-field-label" for="codigo">{{ 'seguranca.codigo' | transloco }}</label>
              <input id="codigo" class="an-input" type="text" formControlName="codigo"
                     autocomplete="off" [placeholder]="'seguranca.placeholderCodigo' | transloco" />
            </div>

            <button class="an-btn an-btn-md an-btn-secondary an-btn-block" type="submit" [disabled]="enviando()">
              {{ (enviando() ? 'seguranca.desativando' : 'seguranca.desativar') | transloco }}
            </button>
          </form>
        } @else if (status()) {
          <p class="an-alert an-alert-warning">{{ 'seguranca.desativada' | transloco }}</p>
          <button class="an-btn an-btn-md an-btn-primary an-btn-block" type="button" (click)="ativar()">
            {{ 'seguranca.ativar' | transloco }}
          </button>
        } @else if (erro()) {
          <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
        }
      </div>

      <form class="an-card stack" [formGroup]="senhaForm" (ngSubmit)="trocarSenha()" novalidate data-trocar-senha>
        <h2>{{ 'conta.trocar.titulo' | transloco }}</h2>
        <p class="text-muted">{{ 'conta.trocar.dica' | transloco }}</p>
        @if (senhaAviso()) {
          <p class="an-alert an-alert-success" role="status">{{ senhaAviso() }}</p>
        }
        @if (senhaErro()) {
          <p class="an-alert an-alert-danger" role="alert">{{ senhaErro() }}</p>
        }
        <div class="an-field">
          <label class="an-field-label" for="senha-atual">{{ 'conta.senhaAtual' | transloco }}</label>
          <app-password-input inputId="senha-atual" formControlName="atual" autocomplete="current-password" />
        </div>
        <div class="an-field">
          <label class="an-field-label" for="senha-nova">{{ 'conta.senhaNova' | transloco }}</label>
          <app-password-input inputId="senha-nova" formControlName="nova" autocomplete="new-password" />
          <span class="an-field-hint">{{ 'conta.dicaSenha' | transloco }}</span>
        </div>
        <div class="an-field" [class.an-field-error]="repetidaDiferente()">
          <label class="an-field-label" for="senha-repetir">{{ 'conta.senhaRepetir' | transloco }}</label>
          <app-password-input inputId="senha-repetir" formControlName="repetir" autocomplete="new-password" />
          @if (repetidaDiferente()) {
            <span class="an-field-hint an-field-hint-error">{{ 'conta.senhasDiferentes' | transloco }}</span>
          }
        </div>
        <button class="an-btn an-btn-md an-btn-secondary an-btn-block" type="submit" [disabled]="trocandoSenha()">
          {{ (trocandoSenha() ? 'conta.trocar.trocando' : 'conta.trocar.trocar') | transloco }}
        </button>
      </form>

      <div class="an-card stack" data-sessoes>
        <h2>{{ 'conta.sessoes.titulo' | transloco }}</h2>
        <p class="text-muted">{{ 'conta.sessoes.dica' | transloco }}</p>
        @if (sessoesErro()) {
          <p class="an-alert an-alert-danger" role="alert">{{ sessoesErro() }}</p>
        }
        <ul class="rows">
          @for (s of sessoes(); track s.id) {
            <li class="row" [attr.data-sessao]="s.atual ? 'atual' : 'outra'">
              <span class="row__main">
                <span class="row__title">
                  {{ s.dispositivo }}
                  @if (s.atual) {
                    <span class="an-badge an-badge-success">{{ 'conta.sessoes.esta' | transloco }}</span>
                  }
                </span>
                <span class="row__sub">
                  {{ 'conta.sessoes.detalhe' | transloco: { ip: s.ip || '—' } }} · {{ s.ultimoAcesso | date: 'dd/MM/yyyy HH:mm' }}
                </span>
              </span>
              @if (!s.atual) {
                <button class="an-btn an-btn-sm an-btn-secondary" type="button" (click)="encerrar(s)">{{ 'conta.sessoes.encerrar' | transloco }}</button>
              }
            </li>
          }
        </ul>
        @if (sessoes().length > 1) {
          <button class="an-btn an-btn-md an-btn-secondary" type="button" (click)="encerrarOutras()">{{ 'conta.sessoes.encerrarOutras' | transloco }}</button>
        }
      </div>

      @if (preferencias(); as p) {
        <div class="an-card stack">
          <h2>{{ 'seguranca.avisosTitulo' | transloco }}</h2>
          <p class="text-muted">{{ 'seguranca.avisosDica' | transloco }}</p>
          <label class="check--inline">
            <input type="checkbox" [checked]="p.avisarConclusao" [disabled]="salvandoAvisos()"
                   (change)="alterarAviso('avisarConclusao', $any($event.target).checked)" />
            {{ 'seguranca.avisarConclusao' | transloco }}
          </label>
          <label class="check--inline">
            <input type="checkbox" [checked]="p.resumoDiario" [disabled]="salvandoAvisos()"
                   (change)="alterarAviso('resumoDiario', $any($event.target).checked)" />
            {{ 'seguranca.resumoDiario' | transloco }}
          </label>
          <label class="check--inline">
            <input type="checkbox" [checked]="p.dicasInicio" [disabled]="salvandoAvisos()"
                   (change)="alterarAviso('dicasInicio', $any($event.target).checked)" />
            {{ 'seguranca.dicasInicio' | transloco }}
          </label>
          @if (avisosSalvos()) {
            <p class="an-alert an-alert-success" role="status">{{ 'seguranca.avisosSalvos' | transloco }}</p>
          }
        </div>
      }
    </section>
  `,
})
export class SecurityPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  private readonly noticesApi = inject(NoticePreferencesApi);

  protected readonly form = inject(NonNullableFormBuilder).group({
    senha: ['', Validators.required],
    codigo: ['', [Validators.required, Validators.maxLength(32)]],
  });
  protected readonly status = signal<TwoFactorStatus | null>(null);
  protected readonly carregando = signal(true);
  protected readonly erro = signal('');
  protected readonly aviso = signal('');
  protected readonly enviando = signal(false);
  private readonly sessionsApi = inject(SessionsApi);
  protected readonly senhaForm = inject(NonNullableFormBuilder).group({
    atual: ['', Validators.required],
    nova: ['', [Validators.required, Validators.minLength(10)]],
    repetir: ['', Validators.required],
  });
  protected readonly trocandoSenha = signal(false);
  protected readonly senhaErro = signal('');
  protected readonly senhaAviso = signal('');
  protected readonly sessoes = signal<SessaoAtiva[]>([]);
  protected readonly sessoesErro = signal('');
  protected readonly preferencias = signal<PreferenciasAvisos | null>(null);
  protected readonly salvandoAvisos = signal(false);
  protected readonly avisosSalvos = signal(false);

  async ngOnInit(): Promise<void> {
    await Promise.all([this.carregar(), this.carregarAvisos(), this.carregarSessoes()]);
  }

  protected repetidaDiferente(): boolean {
    const { nova, repetir } = this.senhaForm.getRawValue();
    return this.senhaForm.controls.repetir.touched && repetir !== nova;
  }

  protected async trocarSenha(): Promise<void> {
    const { atual, nova, repetir } = this.senhaForm.getRawValue();
    this.senhaAviso.set('');
    if (this.senhaForm.invalid || nova !== repetir) {
      this.senhaForm.markAllAsTouched();
      this.senhaErro.set(this.i18n.translate(nova !== repetir ? 'conta.senhasDiferentes' : 'conta.dicaSenha'));
      return;
    }
    this.senhaErro.set('');
    this.trocandoSenha.set(true);
    try {
      await this.auth.changePassword(atual, nova);
      this.senhaForm.reset();
      this.senhaAviso.set(this.i18n.translate('conta.trocar.pronta'));
      await this.carregarSessoes();
    } catch (error) {
      this.senhaErro.set((error as ApiError).detail);
    } finally {
      this.trocandoSenha.set(false);
    }
  }

  private async carregarSessoes(): Promise<void> {
    try {
      this.sessoes.set(await this.sessionsApi.list());
    } catch (error) {
      this.sessoesErro.set((error as ApiError).detail);
    }
  }

  protected async encerrar(sessao: SessaoAtiva): Promise<void> {
    this.sessoesErro.set('');
    try {
      await this.sessionsApi.end(sessao.id);
      await this.carregarSessoes();
    } catch (error) {
      this.sessoesErro.set((error as ApiError).detail);
    }
  }

  protected async encerrarOutras(): Promise<void> {
    this.sessoesErro.set('');
    try {
      await this.sessionsApi.endOthers();
      await this.carregarSessoes();
    } catch (error) {
      this.sessoesErro.set((error as ApiError).detail);
    }
  }

  private async carregarAvisos(): Promise<void> {
    try {
      this.preferencias.set(await this.noticesApi.get());
    } catch {
      // sem as preferências a tela segue só com a segurança
    }
  }

  protected async alterarAviso(campo: keyof PreferenciasAvisos, valor: boolean): Promise<void> {
    const atual = this.preferencias();
    if (!atual) {
      return;
    }
    this.avisosSalvos.set(false);
    this.salvandoAvisos.set(true);
    try {
      this.preferencias.set(await this.noticesApi.save({ ...atual, [campo]: valor }));
      this.avisosSalvos.set(true);
    } catch (error) {
      this.erro.set((error as ApiError).detail);
      this.preferencias.set({ ...atual });
    } finally {
      this.salvandoAvisos.set(false);
    }
  }

  protected async ativar(): Promise<void> {
    await this.router.navigateByUrl('/seguranca/ativar-2fa');
  }

  protected async desativar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.erro.set(this.i18n.translate('seguranca.informe'));
      return;
    }
    this.erro.set('');
    this.enviando.set(true);
    try {
      const { senha, codigo } = this.form.getRawValue();
      this.status.set(await this.auth.disableTwoFactor(senha, codigo));
      this.form.reset();
      this.aviso.set(this.i18n.translate('seguranca.desativadaAviso'));
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.enviando.set(false);
    }
  }

  private async carregar(): Promise<void> {
    try {
      this.status.set(await this.auth.twoFactorStatus());
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.carregando.set(false);
    }
  }
}
