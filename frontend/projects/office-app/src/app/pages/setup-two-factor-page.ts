import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiError } from '../core/api-error';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-setup-two-factor-page',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <span class="auth-page__brand">Coleta</span>

      @if (codigosRecuperacao().length === 0) {
        <form class="card auth-card" [formGroup]="form" (ngSubmit)="confirmar()" novalidate>
          <header class="auth-card__header">
            <h1>Ative a verificação em duas etapas</h1>
            <p class="text-muted">
              Administradores precisam dela para proteger os documentos dos seus clientes.
            </p>
          </header>

          <ol class="stack text-muted" style="padding-left: 20px; margin: 0">
            <li>Instale um aplicativo autenticador no celular (Google Authenticator, Microsoft Authenticator, Authy…).</li>
            <li>Leia o código QR abaixo, ou digite a chave manualmente.</li>
            <li>Digite o código de 6 dígitos que o aplicativo mostrar.</li>
          </ol>

          @if (qrCode()) {
            <img [src]="qrCode()" alt="Código QR para o aplicativo autenticador" width="220" height="220"
                 style="align-self: center; border-radius: 12px; border: 1px solid var(--line)" />
          }
          @if (segredo()) {
            <div class="field">
              <span class="field__label">Chave para digitar</span>
              <span class="mono" style="word-break: break-all">{{ segredo() }}</span>
            </div>
          }

          @if (erro()) {
            <p class="alert alert--erro" role="alert">{{ erro() }}</p>
          }

          <div class="field" [class.field--error]="!!erro()">
            <label class="field__label" for="codigo">Código do aplicativo</label>
            <input id="codigo" class="field__input field__input--code" type="text" formControlName="codigo"
                   inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" />
          </div>

          <button class="btn btn--primary btn--block" type="submit" [disabled]="enviando() || !segredo()">
            {{ enviando() ? 'Confirmando…' : 'Ativar verificação' }}
          </button>
          <button class="btn btn--link" type="button" (click)="sair()">Sair</button>
        </form>
      } @else {
        <section class="card auth-card">
          <header class="auth-card__header">
            <h1>Guarde seus códigos de recuperação</h1>
            <p class="text-muted">
              Se você perder o celular, cada código abaixo permite entrar uma vez. Eles não serão mostrados
              de novo.
            </p>
          </header>

          <div class="code-grid" aria-label="Códigos de recuperação">
            @for (codigo of codigosRecuperacao(); track codigo) {
              <span>{{ codigo }}</span>
            }
          </div>

          <div class="stack">
            <button class="btn btn--secondary btn--block" type="button" (click)="copiar()">
              {{ copiado() ? 'Códigos copiados' : 'Copiar códigos' }}
            </button>
            <button class="btn btn--secondary btn--block" type="button" (click)="baixar()">Baixar como arquivo</button>
          </div>

          <label class="check">
            <input type="checkbox" [checked]="guardei()" (change)="guardei.set(!guardei())" />
            <span>Guardei os códigos em um lugar seguro.</span>
          </label>

          <button class="btn btn--primary btn--block" type="button" [disabled]="!guardei()" (click)="continuar()">
            Continuar
          </button>
        </section>
      }
    </main>
  `,
})
export class SetupTwoFactorPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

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
      this.erro.set((error as ApiError).detail ?? 'Não foi possível gerar o código QR.');
    }
  }

  protected async confirmar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.erro.set('Digite os 6 números do aplicativo.');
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
    const text = `Códigos de recuperação do Coleta\n\n${this.codigosRecuperacao().join('\n')}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'codigos-de-recuperacao-coleta.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  protected async continuar(): Promise<void> {
    await this.router.navigateByUrl(this.auth.homeUrl());
  }

  protected async sair(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
