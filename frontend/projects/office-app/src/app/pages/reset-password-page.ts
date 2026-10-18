import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { AuthService } from '../core/auth.service';
import { AuthBrand, AuthPoints } from '../shared/auth-layout';
import { PasswordInput } from '../shared/password-input';

/** Tela do link do e-mail: confere se o link ainda vale e pede a senha nova (duas vezes). */
@Component({
  selector: 'app-reset-password-page',
  imports: [ReactiveFormsModule, RouterLink, TranslocoPipe, AuthBrand, AuthPoints, PasswordInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <app-auth-brand />
      <form class="an-card auth-card" [formGroup]="form" (ngSubmit)="salvar()" novalidate>
        <header class="auth-card__header">
          <h1>{{ 'conta.redefinir.titulo' | transloco }}</h1>
        </header>

        @if (estado() === 'verificando') {
          <p class="text-muted">{{ 'comum.carregando' | transloco }}</p>
        } @else if (estado() === 'invalido') {
          <p class="an-alert an-alert-danger" role="alert" data-link-invalido>{{ 'conta.redefinir.invalido' | transloco }}</p>
          <a class="an-btn an-btn-md an-btn-primary an-btn-block" routerLink="/esqueci-senha">{{ 'conta.redefinir.pedirOutro' | transloco }}</a>
        } @else if (estado() === 'pronto') {
          <p class="an-alert an-alert-success" role="status" data-redefinida>{{ 'conta.redefinir.pronto' | transloco }}</p>
          <a class="an-btn an-btn-md an-btn-primary an-btn-block" routerLink="/entrar">{{ 'conta.redefinir.entrar' | transloco }}</a>
        } @else {
          <p class="text-muted">{{ 'conta.redefinir.subtitulo' | transloco }}</p>
          @if (erro()) {
            <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
          }
          <div class="an-field" [class.an-field-error]="form.controls.senha.invalid && form.controls.senha.touched">
            <label class="an-field-label" for="senha">{{ 'conta.senhaNova' | transloco }}</label>
            <app-password-input inputId="senha" formControlName="senha" autocomplete="new-password" [icon]="true" />
            <span class="an-field-hint">{{ 'conta.dicaSenha' | transloco }}</span>
          </div>
          <div class="an-field" [class.an-field-error]="repetidaDiferente()">
            <label class="an-field-label" for="repetir">{{ 'conta.senhaRepetir' | transloco }}</label>
            <app-password-input inputId="repetir" formControlName="repetir" autocomplete="new-password" [icon]="true" />
            @if (repetidaDiferente()) {
              <span class="an-field-hint an-field-hint-error">{{ 'conta.senhasDiferentes' | transloco }}</span>
            }
          </div>
          <button class="an-btn an-btn-md an-btn-primary an-btn-block" type="submit" [disabled]="enviando()">
            {{ (enviando() ? 'conta.redefinir.salvando' : 'conta.redefinir.salvar') | transloco }}
          </button>
        }
      </form>
      <app-auth-points />
    </main>
  `,
})
export class ResetPasswordPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly i18n = inject(TranslocoService);

  protected readonly form = inject(NonNullableFormBuilder).group({
    senha: ['', [Validators.required, Validators.minLength(10)]],
    repetir: ['', Validators.required],
  });
  protected readonly estado = signal<'verificando' | 'invalido' | 'formulario' | 'pronto'>('verificando');
  protected readonly enviando = signal(false);
  protected readonly erro = signal('');
  private token = '';

  async ngOnInit(): Promise<void> {
    this.token = this.route.snapshot.paramMap.get('token') ?? '';
    try {
      await this.auth.checkResetToken(this.token);
      this.estado.set('formulario');
    } catch {
      this.estado.set('invalido');
    }
  }

  protected repetidaDiferente(): boolean {
    const { senha, repetir } = this.form.getRawValue();
    return this.form.controls.repetir.touched && repetir !== senha;
  }

  protected async salvar(): Promise<void> {
    const { senha, repetir } = this.form.getRawValue();
    if (this.form.invalid || senha !== repetir) {
      this.form.markAllAsTouched();
      this.erro.set(senha !== repetir ? this.i18n.translate('conta.senhasDiferentes') : this.i18n.translate('conta.dicaSenha'));
      return;
    }
    this.erro.set('');
    this.enviando.set(true);
    try {
      await this.auth.resetPassword(this.token, senha);
      this.estado.set('pronto');
    } catch (error) {
      const api = error as ApiError;
      if (api.code === 'LINK_INVALIDO') {
        this.estado.set('invalido');
      } else {
        this.erro.set(api.detail);
      }
    } finally {
      this.enviando.set(false);
    }
  }
}
