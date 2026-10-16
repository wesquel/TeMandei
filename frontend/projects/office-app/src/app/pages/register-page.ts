import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiError } from '../core/api-error';
import { AuthService } from '../core/auth.service';

type Campo = 'nomeEscritorio' | 'nome' | 'email' | 'senha';

@Component({
  selector: 'app-register-page',
  imports: [ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <span class="auth-page__brand">Coleta</span>
      <form class="card auth-card" [formGroup]="form" (ngSubmit)="criar()" novalidate>
        <header class="auth-card__header">
          <h1>Criar conta</h1>
          <p class="text-muted">Comece a pedir documentos aos seus clientes por um link.</p>
        </header>

        @if (erro()) {
          <p class="alert alert--erro" role="alert">{{ erro() }}</p>
        }

        <div class="field" [class.field--error]="invalido('nomeEscritorio')">
          <label class="field__label" for="nomeEscritorio">Nome do escritório</label>
          <input id="nomeEscritorio" class="field__input" type="text" formControlName="nomeEscritorio"
                 autocomplete="organization" autofocus />
          @if (invalido('nomeEscritorio')) {
            <span class="field__error">{{ mensagem('nomeEscritorio', 'Informe o nome do escritório.') }}</span>
          }
        </div>

        <div class="field" [class.field--error]="invalido('nome')">
          <label class="field__label" for="nome">Seu nome</label>
          <input id="nome" class="field__input" type="text" formControlName="nome" autocomplete="name" />
          @if (invalido('nome')) {
            <span class="field__error">{{ mensagem('nome', 'Informe o seu nome.') }}</span>
          }
        </div>

        <div class="field" [class.field--error]="invalido('email')">
          <label class="field__label" for="email">E-mail</label>
          <input id="email" class="field__input" type="email" formControlName="email"
                 autocomplete="username" inputmode="email" />
          @if (invalido('email')) {
            <span class="field__error">{{ mensagem('email', 'Informe um e-mail válido.') }}</span>
          }
        </div>

        <div class="field" [class.field--error]="invalido('senha')">
          <label class="field__label" for="senha">Senha</label>
          <span class="field__hint">Pelo menos 10 caracteres.</span>
          <input id="senha" class="field__input" type="password" formControlName="senha"
                 autocomplete="new-password" />
          @if (invalido('senha')) {
            <span class="field__error">{{ mensagem('senha', 'A senha precisa ter pelo menos 10 caracteres.') }}</span>
          }
        </div>

        <button class="btn btn--primary btn--block" type="submit" [disabled]="enviando()">
          {{ enviando() ? 'Criando…' : 'Criar conta' }}
        </button>

        <p class="text-sm text-muted">Já tem conta? <a routerLink="/entrar">Entrar</a></p>
      </form>
    </main>
  `,
})
export class RegisterPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly form = inject(NonNullableFormBuilder).group({
    nomeEscritorio: ['', [Validators.required, Validators.maxLength(120)]],
    nome: ['', [Validators.required, Validators.maxLength(120)]],
    email: ['', [Validators.required, Validators.email]],
    senha: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(128)]],
  });
  protected readonly erro = signal('');
  protected readonly enviando = signal(false);
  /** Mensagens por campo devolvidas pelo servidor (ex.: senha comum demais). */
  private readonly errosDoServidor = signal<Partial<Record<Campo, string>>>({});

  protected invalido(campo: Campo): boolean {
    const control = this.form.controls[campo];
    return (control.invalid && control.touched) || !!this.errosDoServidor()[campo];
  }

  protected mensagem(campo: Campo, padrao: string): string {
    return this.errosDoServidor()[campo] ?? padrao;
  }

  protected async criar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.erro.set('');
    this.errosDoServidor.set({});
    this.enviando.set(true);
    try {
      await this.auth.register(this.form.getRawValue());
      await this.router.navigateByUrl(this.auth.homeUrl());
    } catch (error) {
      const apiError = error as ApiError;
      if (apiError.code === 'SENHA_FRACA') {
        this.errosDoServidor.set({ senha: apiError.detail });
      } else if (apiError.code === 'EMAIL_JA_CADASTRADO') {
        this.errosDoServidor.set({ email: apiError.detail });
      } else if (apiError.code === 'DADOS_INVALIDOS') {
        this.errosDoServidor.set(apiError.campos as Partial<Record<Campo, string>>);
      } else {
        this.erro.set(apiError.detail);
      }
    } finally {
      this.enviando.set(false);
    }
  }
}
