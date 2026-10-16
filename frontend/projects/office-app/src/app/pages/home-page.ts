import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';

/** Marcador de lugar do painel "Hoje" (semana 4). Por enquanto confirma que o login completo funciona. */
@Component({
  selector: 'app-home-page',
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
        <p class="alert alert--info">
          O painel “Hoje” chega na semana 4. Por enquanto, esta tela confirma que o login com
          verificação em duas etapas está funcionando.
        </p>
        <button class="btn btn--secondary btn--block" type="button" (click)="sair()">Sair</button>
      </section>
    </main>
  `,
})
export class HomePage {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected async sair(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
