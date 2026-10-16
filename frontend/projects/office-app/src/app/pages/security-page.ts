import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiError } from '../core/api-error';
import { AuthService, TwoFactorStatus } from '../core/auth.service';

/**
 * Segurança do perfil: ativar ou desativar a verificação em duas etapas (opcional, ADR 0012).
 * Por enquanto é a única configuração de segurança; sessões ativas e troca de senha entram depois.
 */
@Component({
  selector: 'app-security-page',
  imports: [ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <span class="auth-page__brand">Coleta</span>
      <section class="card auth-card">
        <header class="auth-card__header">
          <h1>Segurança</h1>
          <p class="text-muted">Proteja o acesso ao painel e aos documentos dos seus clientes.</p>
        </header>

        @if (aviso()) {
          <p class="alert alert--ok" role="status">{{ aviso() }}</p>
        }

        @if (carregando()) {
          <p class="text-muted">Carregando…</p>
        } @else if (status()?.ativo) {
          <p class="alert alert--ok">
            Verificação em duas etapas <strong>ativada</strong>. Códigos de recuperação restantes:
            <strong>{{ status()?.codigosRecuperacaoRestantes }}</strong>.
          </p>

          <form class="stack" [formGroup]="form" (ngSubmit)="desativar()" novalidate>
            <h2>Desativar</h2>
            <p class="text-muted">
              Para desativar, confirme a sua senha e digite um código do aplicativo ou um código de recuperação.
            </p>

            @if (erro()) {
              <p class="alert alert--erro" role="alert">{{ erro() }}</p>
            }

            <div class="field">
              <label class="field__label" for="senha">Senha</label>
              <input id="senha" class="field__input" type="password" formControlName="senha"
                     autocomplete="current-password" />
            </div>
            <div class="field">
              <label class="field__label" for="codigo">Código</label>
              <input id="codigo" class="field__input" type="text" formControlName="codigo"
                     autocomplete="off" placeholder="000000 ou XXXXX-XXXXX" />
            </div>

            <button class="btn btn--secondary btn--block" type="submit" [disabled]="enviando()">
              {{ enviando() ? 'Desativando…' : 'Desativar verificação' }}
            </button>
          </form>
        } @else if (status()) {
          <p class="alert alert--aviso">
            A verificação em duas etapas está <strong>desativada</strong>. Ao ativá-la, mesmo que alguém descubra
            a sua senha, não consegue entrar sem o seu celular.
          </p>
          <button class="btn btn--primary btn--block" type="button" (click)="ativar()">
            Ativar verificação em duas etapas
          </button>
        } @else if (erro()) {
          <p class="alert alert--erro" role="alert">{{ erro() }}</p>
        }

        <a routerLink="/" class="text-sm">Voltar para o início</a>
      </section>
    </main>
  `,
})
export class SecurityPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly form = inject(NonNullableFormBuilder).group({
    senha: ['', Validators.required],
    codigo: ['', [Validators.required, Validators.maxLength(32)]],
  });
  protected readonly status = signal<TwoFactorStatus | null>(null);
  protected readonly carregando = signal(true);
  protected readonly erro = signal('');
  protected readonly aviso = signal('');
  protected readonly enviando = signal(false);

  async ngOnInit(): Promise<void> {
    await this.carregar();
  }

  protected async ativar(): Promise<void> {
    await this.router.navigateByUrl('/seguranca/ativar-2fa');
  }

  protected async desativar(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.erro.set('Informe a senha e o código.');
      return;
    }
    this.erro.set('');
    this.enviando.set(true);
    try {
      const { senha, codigo } = this.form.getRawValue();
      this.status.set(await this.auth.disableTwoFactor(senha, codigo));
      this.form.reset();
      this.aviso.set('Verificação em duas etapas desativada.');
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.enviando.set(false);
    }
  }

  private async carregar(): Promise<void> {
    try {
      this.status.set(await this.auth.twoFactorStatus());
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.carregando.set(false);
    }
  }
}
