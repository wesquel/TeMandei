import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiError } from '../core/api-error';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-verify-page',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <span class="auth-page__brand">Coleta</span>
      <form class="card auth-card" [formGroup]="form" (ngSubmit)="verificar()" novalidate>
        <header class="auth-card__header">
          <h1>Verificação em duas etapas</h1>
          @if (usandoRecuperacao()) {
            <p class="text-muted">Digite um dos códigos de recuperação que você guardou. Cada código vale uma vez.</p>
          } @else {
            <p class="text-muted">Digite o código de 6 dígitos do seu aplicativo autenticador.</p>
          }
        </header>

        @if (erro()) {
          <p class="alert alert--erro" role="alert">{{ erro() }}</p>
        }

        <div class="field" [class.field--error]="!!erro()">
          <label class="field__label" for="codigo">
            {{ usandoRecuperacao() ? 'Código de recuperação' : 'Código do aplicativo' }}
          </label>
          @if (usandoRecuperacao()) {
            <input id="codigo" class="field__input" type="text" formControlName="codigo"
                   autocomplete="off" autocapitalize="characters" placeholder="XXXXX-XXXXX" autofocus />
          } @else {
            <input id="codigo" class="field__input field__input--code" type="text" formControlName="codigo"
                   inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" autofocus />
          }
        </div>

        <button class="btn btn--primary btn--block" type="submit" [disabled]="enviando()">
          {{ enviando() ? 'Verificando…' : 'Confirmar código' }}
        </button>

        <div class="stack">
          <button class="btn btn--link" type="button" (click)="alternar()">
            {{ usandoRecuperacao() ? 'Usar o código do aplicativo' : 'Usar um código de recuperação' }}
          </button>
          <button class="btn btn--link" type="button" (click)="sair()">Sair</button>
        </div>
      </form>
    </main>
  `,
})
export class VerifyPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly form = inject(NonNullableFormBuilder).group({
    codigo: ['', [Validators.required, Validators.maxLength(32)]],
  });
  protected readonly erro = signal('');
  protected readonly enviando = signal(false);
  protected readonly usandoRecuperacao = signal(false);

  protected alternar(): void {
    this.usandoRecuperacao.update((value) => !value);
    this.form.reset();
    this.erro.set('');
  }

  protected async verificar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.erro.set('Informe o código.');
      return;
    }
    this.erro.set('');
    this.enviando.set(true);
    try {
      await this.auth.verify(this.form.getRawValue().codigo);
      await this.router.navigateByUrl(this.auth.homeUrl());
    } catch (error) {
      this.erro.set((error as ApiError).detail);
      this.form.reset();
    } finally {
      this.enviando.set(false);
    }
  }

  protected async sair(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
