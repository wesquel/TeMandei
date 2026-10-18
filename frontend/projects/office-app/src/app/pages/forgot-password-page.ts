import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { AuthService } from '../core/auth.service';
import { AuthBrand, AuthPoints } from '../shared/auth-layout';

/** "Esqueci a senha": pede o e-mail e sempre responde igual, tenha a conta existido ou não. */
@Component({
  selector: 'app-forgot-password-page',
  imports: [ReactiveFormsModule, RouterLink, TranslocoPipe, AuthBrand, AuthPoints, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <app-auth-brand />
      <form class="an-card auth-card" [formGroup]="form" (ngSubmit)="enviar()" novalidate>
        <header class="auth-card__header">
          <h1>{{ 'conta.esqueci.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'conta.esqueci.subtitulo' | transloco }}</p>
        </header>

        @if (enviado()) {
          <p class="an-alert an-alert-success" role="status" data-esqueci-ok>{{ 'conta.esqueci.enviado' | transloco }}</p>
        } @else {
          @if (erro()) {
            <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
          }
          <div class="an-field" [class.an-field-error]="form.controls.email.invalid && form.controls.email.touched">
            <label class="an-field-label" for="email">{{ 'auth.login.email' | transloco }}</label>
            <div class="an-input-wrap">
              <app-icon name="mail" />
              <input id="email" class="an-input" type="email" formControlName="email" autocomplete="username" inputmode="email" autofocus />
            </div>
            @if (form.controls.email.invalid && form.controls.email.touched) {
              <span class="an-field-hint an-field-hint-error">{{ 'auth.login.emailInvalido' | transloco }}</span>
            }
          </div>
          <button class="an-btn an-btn-md an-btn-primary an-btn-block" type="submit" [disabled]="enviando()">
            {{ (enviando() ? 'conta.esqueci.enviando' : 'conta.esqueci.enviar') | transloco }}
          </button>
        }

        <p class="text-sm text-muted"><a routerLink="/entrar">{{ 'conta.voltarEntrar' | transloco }}</a></p>
      </form>
      <app-auth-points />
    </main>
  `,
})
export class ForgotPasswordPage {
  private readonly auth = inject(AuthService);

  protected readonly form = inject(NonNullableFormBuilder).group({ email: ['', [Validators.required, Validators.email]] });
  protected readonly enviando = signal(false);
  protected readonly enviado = signal(false);
  protected readonly erro = signal('');

  protected async enviar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.erro.set('');
    this.enviando.set(true);
    try {
      await this.auth.forgotPassword(this.form.getRawValue().email);
      this.enviado.set(true);
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.enviando.set(false);
    }
  }
}
