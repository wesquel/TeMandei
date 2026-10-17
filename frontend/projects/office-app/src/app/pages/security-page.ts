import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { AuthService, TwoFactorStatus } from '../core/auth.service';
import { PasswordInput } from '../shared/password-input';

/**
 * Segurança do perfil: ativar ou desativar a verificação em duas etapas (opcional, ADR 0012).
 * Por enquanto é a única configuração de segurança; sessões ativas e troca de senha entram depois.
 */
@Component({
  selector: 'app-security-page',
  imports: [ReactiveFormsModule, TranslocoPipe, PasswordInput],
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
    </section>
  `,
})
export class SecurityPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);

  protected readonly form = inject(NonNullableFormBuilder).group({
    senha: ['', Validators.required],
    codigo: ['', [Validators.required, Validators.maxLength(32)]],
  });
  protected readonly status = signal<TwoFactorStatus | null>(null);
  protected readonly carregando = signal(true);
  protected readonly erro = signal('');
  protected readonly aviso = signal('');
  protected readonly enviando = signal(false);

  async ngOnInit(): Promise<void> {
    await this.carregar();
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
