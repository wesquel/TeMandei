import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { InfoConvite, TeamApi } from '../core/api';
import { AuthService } from '../core/auth.service';
import { AuthBrand, AuthPoints } from '../shared/auth-layout';
import { PasswordInput } from '../shared/password-input';
import { senhasIguais } from '../shared/password-match';

/** Página aberta pelo link do convite: o convidado só define o nome e a senha. */
@Component({
  selector: 'app-accept-invite-page',
  imports: [ReactiveFormsModule, RouterLink, TranslocoPipe, AuthBrand, AuthPoints, PasswordInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <app-auth-brand />

      @if (carregando()) {
        <p class="text-muted">{{ 'comum.carregando' | transloco }}</p>
      } @else if (info(); as i) {
        <form class="an-card auth-card" [formGroup]="form" (ngSubmit)="aceitar()" novalidate>
          <header class="auth-card__header">
            <h1>{{ 'convite.titulo' | transloco }}</h1>
            <p class="text-muted">
              {{ 'convite.descricao' | transloco: { escritorio: i.escritorioNome, papel: (i.papel === 'ADMIN' ? 'equipe.papelAdmin' : 'equipe.papelColab') | transloco } }}
            </p>
            <p class="text-sm text-muted">{{ i.email }}</p>
          </header>

          @if (erro()) {
            <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
          }

          <div class="an-field" [class.an-field-error]="form.controls.nome.invalid && form.controls.nome.touched">
            <label class="an-field-label" for="nome">{{ 'convite.nome' | transloco }}</label>
            <input id="nome" class="an-input" type="text" formControlName="nome" autocomplete="name" autofocus />
          </div>
          <div class="an-field" [class.an-field-error]="form.controls.senha.invalid && form.controls.senha.touched">
            <label class="an-field-label" for="senha">{{ 'convite.senha' | transloco }}</label>
            <span class="an-field-hint">{{ 'auth.cadastro.dicaSenha' | transloco }}</span>
            <app-password-input inputId="senha" formControlName="senha" autocomplete="new-password" />
          </div>
          <div class="an-field" [class.an-field-error]="diferentes()">
            <label class="an-field-label" for="repetir">{{ 'convite.repetirSenha' | transloco }}</label>
            <app-password-input inputId="repetir" formControlName="repetir" autocomplete="new-password" />
            @if (diferentes()) {
              <span class="an-field-hint an-field-hint-error" role="alert">{{ 'conta.senhasDiferentes' | transloco }}</span>
            }
          </div>

          <button class="an-btn an-btn-md an-btn-primary an-btn-block" type="submit" [disabled]="enviando()">
            {{ (enviando() ? 'convite.entrando' : 'convite.aceitar') | transloco }}
          </button>
        </form>
      } @else {
        <section class="an-card auth-card">
          <header class="auth-card__header">
            <h1>{{ 'convite.invalidoTitulo' | transloco }}</h1>
            <p class="text-muted">{{ erro() || ('convite.invalido' | transloco) }}</p>
          </header>
          <a class="an-btn an-btn-md an-btn-secondary an-btn-block" routerLink="/entrar">{{ 'auth.login.entrar' | transloco }}</a>
        </section>
      }
      <app-auth-points />
    </main>
  `,
})
export class AcceptInvitePage implements OnInit {
  private readonly api = inject(TeamApi);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private token = '';
  protected readonly form = inject(NonNullableFormBuilder).group({
    nome: ['', [Validators.required, Validators.maxLength(120)]],
    senha: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(128)]],
    repetir: ['', Validators.required],
  }, { validators: senhasIguais });
  protected readonly info = signal<InfoConvite | null>(null);
  protected readonly carregando = signal(true);
  protected readonly enviando = signal(false);
  protected readonly erro = signal('');

  protected diferentes(): boolean {
    const repetir = this.form.controls.repetir;
    return repetir.touched && (repetir.invalid || this.form.hasError('senhasDiferentes'));
  }

  async ngOnInit(): Promise<void> {
    this.token = this.route.snapshot.paramMap.get('token') ?? '';
    try {
      this.info.set(await this.api.inviteInfo(this.token));
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.carregando.set(false);
    }
  }

  protected async aceitar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.erro.set('');
    this.enviando.set(true);
    try {
      const { nome, senha } = this.form.getRawValue();
      await this.auth.acceptInvite(this.token, nome, senha);
      await this.router.navigateByUrl(this.auth.homeUrl());
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.enviando.set(false);
    }
  }
}
