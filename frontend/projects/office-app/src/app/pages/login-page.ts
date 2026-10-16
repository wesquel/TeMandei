import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiError } from '../core/api-error';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <span class="auth-page__brand">Coleta</span>
      <form class="card auth-card" [formGroup]="form" (ngSubmit)="entrar()" novalidate>
        <header class="auth-card__header">
          <h1>Entrar</h1>
          <p class="text-muted">Acesse o painel do seu escritório.</p>
        </header>

        @if (erro()) {
          <p class="alert alert--erro" role="alert">{{ erro() }}</p>
        }

        <div class="field" [class.field--error]="invalido('email')">
          <label class="field__label" for="email">E-mail</label>
          <input id="email" class="field__input" type="email" formControlName="email"
                 autocomplete="username" inputmode="email" autofocus />
          @if (invalido('email')) {
            <span class="field__error">Informe um e-mail válido.</span>
          }
        </div>

        <div class="field" [class.field--error]="invalido('senha')">
          <label class="field__label" for="senha">Senha</label>
          <input id="senha" class="field__input" type="password" formControlName="senha"
                 autocomplete="current-password" />
          @if (invalido('senha')) {
            <span class="field__error">Informe a senha.</span>
          }
        </div>

        <button class="btn btn--primary btn--block" type="submit" [disabled]="enviando()">
          {{ enviando() ? 'Entrando…' : 'Entrar' }}
        </button>

        <p class="text-sm text-muted">Ainda não tem conta? <a routerLink="/cadastrar">Criar conta</a></p>
      </form>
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
