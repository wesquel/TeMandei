import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-setup-two-factor-page',
  imports: [ReactiveFormsModule, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page page--narrow">
      @if (codigosRecuperacao().length === 0) {
        <form class="an-card stack" [formGroup]="form" (ngSubmit)="confirmar()" novalidate>
          <header class="auth-card__header">
            <h1>{{ 'setup2fa.titulo' | transloco }}</h1>
            <p class="text-muted">{{ 'setup2fa.dica' | transloco }}</p>
          </header>

          <ol class="stack text-muted" style="padding-left: 20px; margin: 0">
            <li>{{ 'setup2fa.passo1' | transloco }}</li>
            <li>{{ 'setup2fa.passo2' | transloco }}</li>
            <li>{{ 'setup2fa.passo3' | transloco }}</li>
          </ol>

          @if (qrCode()) {
            <img [src]="qrCode()" [alt]="'setup2fa.qrAlt' | transloco" width="220" height="220"
                 style="align-self: center; border-radius: 12px; border: 1px solid var(--border)" />
          }
          @if (segredo()) {
            <div class="an-field">
              <span class="an-field-label">{{ 'setup2fa.chave' | transloco }}</span>
              <span class="mono" style="word-break: break-all">{{ segredo() }}</span>
            </div>
          }

          @if (erro()) {
            <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
          }

          <div class="an-field" [class.an-field-error]="!!erro()">
            <label class="an-field-label" for="codigo">{{ 'setup2fa.codigoRotulo' | transloco }}</label>
            <input id="codigo" class="an-input an-input-code" type="text" formControlName="codigo"
                   inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" />
          </div>

          <button class="an-btn an-btn-md an-btn-primary an-btn-block" type="submit" [disabled]="enviando() || !segredo()">
            {{ (enviando() ? 'setup2fa.confirmando' : 'setup2fa.ativar') | transloco }}
          </button>
          <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="cancelar()">{{ 'comum.cancelar' | transloco }}</button>
        </form>
      } @else {
        <div class="an-card stack">
          <header class="auth-card__header">
            <h1>{{ 'setup2fa.codigosTitulo' | transloco }}</h1>
            <p class="text-muted">{{ 'setup2fa.codigosDica' | transloco }}</p>
          </header>

          <div class="code-grid" [attr.aria-label]="'setup2fa.codigosAria' | transloco">
            @for (codigo of codigosRecuperacao(); track codigo) {
              <span>{{ codigo }}</span>
            }
          </div>

          <div class="stack">
            <button class="an-btn an-btn-md an-btn-secondary an-btn-block" type="button" (click)="copiar()">
              {{ (copiado() ? 'setup2fa.codigosCopiados' : 'setup2fa.copiarCodigos') | transloco }}
            </button>
            <button class="an-btn an-btn-md an-btn-secondary an-btn-block" type="button" (click)="baixar()">
              {{ 'setup2fa.baixar' | transloco }}
            </button>
          </div>

          <label class="check">
            <input type="checkbox" [checked]="guardei()" (change)="guardei.set(!guardei())" />
            <span>{{ 'setup2fa.guardei' | transloco }}</span>
          </label>

          <button class="an-btn an-btn-md an-btn-primary an-btn-block" type="button" [disabled]="!guardei()" (click)="continuar()">
            {{ 'setup2fa.continuar' | transloco }}
          </button>
        </div>
      }
    </section>
  `,
})
export class SetupTwoFactorPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);

  protected readonly form = inject(NonNullableFormBuilder).group({
    codigo: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
  });
  protected readonly segredo = signal('');
  protected readonly qrCode = signal('');
  protected readonly erro = signal('');
  protected readonly enviando = signal(false);
  protected readonly codigosRecuperacao = signal<string[]>([]);
  protected readonly guardei = signal(false);
  protected readonly copiado = signal(false);

  async ngOnInit(): Promise<void> {
    try {
      const setup = await this.auth.setupTwoFactor();
      this.segredo.set(setup.segredo);
      // A biblioteca de QR só é baixada nesta tela.
      const QRCode = await import('qrcode');
      this.qrCode.set(await QRCode.toDataURL(setup.otpauthUri, { margin: 1, width: 220 }));
    } catch (error) {
      this.erro.set((error as ApiError).detail ?? this.i18n.translate('setup2fa.qrErro'));
    }
  }

  protected async confirmar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.erro.set(this.i18n.translate('setup2fa.digiteSeis'));
      return;
    }
    this.erro.set('');
    this.enviando.set(true);
    try {
      this.codigosRecuperacao.set(await this.auth.confirmTwoFactor(this.form.getRawValue().codigo));
    } catch (error) {
      this.erro.set((error as ApiError).detail);
      this.form.reset();
    } finally {
      this.enviando.set(false);
    }
  }

  protected async copiar(): Promise<void> {
    await navigator.clipboard.writeText(this.codigosRecuperacao().join('\n'));
    this.copiado.set(true);
  }

  protected baixar(): void {
    const text = `${this.i18n.translate('setup2fa.arquivoCabecalho')}\n\n${this.codigosRecuperacao().join('\n')}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'codigos-de-recuperacao-temandei.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  protected async continuar(): Promise<void> {
    await this.router.navigateByUrl('/minha-conta');
  }

  protected async cancelar(): Promise<void> {
    await this.router.navigateByUrl('/minha-conta');
  }
}
