import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';

/** Marcador de lugar do painel "Hoje" (semana 4). Por enquanto confirma que o login funciona. */
@Component({
  selector: 'app-home-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <span class="auth-page__brand">Coleta</span>
      <section class="card auth-card">
        <header class="auth-card__header">
          <h1>Olá, {{ auth.usuario()?.nome }}</h1>
          <p class="text-muted">
            Você entrou como {{ auth.usuario()?.papel === 'ADMIN' ? 'administrador' : 'colaborador' }}
            ({{ auth.usuario()?.email }}).
          </p>
        </header>

        @if (semDoisFatores()) {
          <p class="alert alert--aviso">
            Proteja a sua conta: ative a verificação em duas etapas.
            <a routerLink="/seguranca">Ativar agora</a>
          </p>
        }

        <p class="alert alert--info">
          O painel “Hoje” chega na semana 4. Por enquanto, esta tela confirma que o login está funcionando.
        </p>

        <div class="stack">
          <a class="btn btn--secondary btn--block" routerLink="/seguranca">Segurança</a>
          <button class="btn btn--link" type="button" (click)="sair()">Sair</button>
        </div>
      </section>
    </main>
  `,
})
export class HomePage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly semDoisFatores = signal(false);

  async ngOnInit(): Promise<void> {
    try {
      this.semDoisFatores.set(!(await this.auth.twoFactorStatus()).ativo);
    } catch {
      // O lembrete é só uma gentileza: se a consulta falhar, a tela segue sem ele.
      this.semDoisFatores.set(false);
    }
  }

  protected async sair(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
