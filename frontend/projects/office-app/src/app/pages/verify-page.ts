import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { AuthService } from '../core/auth.service';
import { AuthBrand, AuthPoints } from '../shared/auth-layout';

@Component({
  selector: 'app-verify-page',
  imports: [ReactiveFormsModule, TranslocoPipe, AuthBrand, AuthPoints],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <app-auth-brand />
      <form class="an-card auth-card" [formGroup]="form" (ngSubmit)="verificar()" novalidate>
        <header class="auth-card__header">
          <h1>{{ 'auth.verificacao.titulo' | transloco }}</h1>
          <p class="text-muted">
            {{ (usandoRecuperacao() ? 'auth.verificacao.dicaRecuperacao' : 'auth.verificacao.dicaApp') | transloco }}
          </p>
        </header>

        @if (erro()) {
          <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
        }

        <div class="an-field" [class.an-field-error]="!!erro()">
          <label class="an-field-label" for="codigo">
            {{ (usandoRecuperacao() ? 'auth.verificacao.rotuloRecuperacao' : 'auth.verificacao.rotuloApp') | transloco }}
          </label>
          @if (usandoRecuperacao()) {
            <input id="codigo" class="an-input" type="text" formControlName="codigo"
                   autocomplete="off" autocapitalize="characters" placeholder="XXXXX-XXXXX" autofocus />
          } @else {
            <input id="codigo" class="an-input an-input-code" type="text" formControlName="codigo"
                   inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" autofocus />
          }
        </div>

        <button class="an-btn an-btn-md an-btn-primary an-btn-block" type="submit" [disabled]="enviando()">
          {{ (enviando() ? 'auth.verificacao.verificando' : 'auth.verificacao.confirmar') | transloco }}
        </button>

        <div class="stack">
          <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="alternar()">
            {{ (usandoRecuperacao() ? 'auth.verificacao.usarApp' : 'auth.verificacao.usarRecuperacao') | transloco }}
          </button>
          <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="sair()">{{ 'comum.sair' | transloco }}</button>
        </div>
      </form>
      <app-auth-points />
    </main>
  `,
})
export class VerifyPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);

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
      this.erro.set(this.i18n.translate('auth.verificacao.informeCodigo'));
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
