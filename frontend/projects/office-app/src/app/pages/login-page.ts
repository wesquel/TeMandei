import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { PasswordInput } from '../shared/password-input';
import { AuthService } from '../core/auth.service';
import { AuthBrand, AuthPoints } from '../shared/auth-layout';
import { Icon } from '@design/icon';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink, TranslocoPipe, AuthBrand, AuthPoints, Icon, PasswordInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <app-auth-brand />
      <form class="an-card auth-card" [formGroup]="form" (ngSubmit)="entrar()" novalidate>
        <header class="auth-card__header">
          <h1>{{ 'auth.login.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'auth.login.subtitulo' | transloco }}</p>
        </header>

        @if (erro()) {
          <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
        }

        <div class="an-field" [class.an-field-error]="invalido('email')">
          <label class="an-field-label" for="email">{{ 'auth.login.email' | transloco }}</label>
          <div class="an-input-wrap">
            <app-icon name="mail" />
            <input id="email" class="an-input" type="email" formControlName="email"
                 autocomplete="username" inputmode="email" autofocus />
          </div>
          @if (invalido('email')) {
            <span class="an-field-hint an-field-hint-error">{{ 'auth.login.emailInvalido' | transloco }}</span>
          }
        </div>

        <div class="an-field" [class.an-field-error]="invalido('senha')">
          <label class="an-field-label" for="senha">{{ 'auth.login.senha' | transloco }}</label>
          <app-password-input inputId="senha" formControlName="senha" autocomplete="current-password" [icon]="true" />
          @if (invalido('senha')) {
            <span class="an-field-hint an-field-hint-error">{{ 'auth.login.senhaObrigatoria' | transloco }}</span>
          }
        </div>

        <button class="an-btn an-btn-md an-btn-primary an-btn-block" type="submit" [disabled]="enviando()">
          {{ (enviando() ? 'auth.login.entrando' : 'auth.login.entrar') | transloco }}
        </button>

        <p class="text-sm text-muted"><a routerLink="/esqueci-senha" data-esqueci>{{ 'conta.esqueci.link' | transloco }}</a></p>

        <p class="text-sm text-muted">
          {{ 'auth.login.semConta' | transloco }}
          <a routerLink="/cadastrar">{{ 'auth.login.criarConta' | transloco }}</a>
        </p>
      </form>
      <app-auth-points />
    </main>
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email]],
    senha: ['', Validators.required],
  });
  protected readonly erro = signal('');
  protected readonly enviando = signal(false);

  protected invalido(campo: 'email' | 'senha'): boolean {
    const control = this.form.controls[campo];
    return control.invalid && control.touched;
  }

  protected async entrar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.erro.set('');
    this.enviando.set(true);
    try {
      const { email, senha } = this.form.getRawValue();
      await this.auth.login(email, senha);
      await this.router.navigateByUrl(this.auth.homeUrl());
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.enviando.set(false);
    }
  }
}
