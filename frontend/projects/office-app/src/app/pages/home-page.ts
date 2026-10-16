import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../core/auth.service';

/** Marcador de lugar do painel "Hoje" (semana 4): atalhos para o que já existe. */
@Component({
  selector: 'app-home-page',
  imports: [RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <h1>{{ 'inicio.ola' | transloco: { nome: auth.usuario()?.nome } }}</h1>
          <p class="text-muted">
            {{ 'inicio.entrouComo' | transloco: { papel: (auth.usuario()?.papel === 'ADMIN' ? 'inicio.papelAdmin' : 'inicio.papelColab') | transloco, email: auth.usuario()?.email } }}
          </p>
        </div>
      </header>

      @if (semDoisFatores()) {
        <p class="alert alert--aviso">
          {{ 'inicio.protejaConta' | transloco }}
          <a routerLink="/seguranca">{{ 'inicio.ativarAgora' | transloco }}</a>
        </p>
      }

      <p class="alert alert--info">{{ 'inicio.avisoPainel' | transloco }}</p>

      <div class="grid-3">
        <a class="card stack-sm" routerLink="/solicitacoes/nova" style="text-decoration: none; color: inherit">
          <h3>{{ 'inicio.atalhoSolicitacao' | transloco }}</h3>
          <p class="text-muted text-sm">{{ 'inicio.atalhoSolicitacaoDica' | transloco }}</p>
        </a>
        <a class="card stack-sm" routerLink="/clientes" style="text-decoration: none; color: inherit">
          <h3>{{ 'inicio.atalhoClientes' | transloco }}</h3>
          <p class="text-muted text-sm">{{ 'inicio.atalhoClientesDica' | transloco }}</p>
        </a>
        <a class="card stack-sm" routerLink="/modelos" style="text-decoration: none; color: inherit">
          <h3>{{ 'inicio.atalhoModelos' | transloco }}</h3>
          <p class="text-muted text-sm">{{ 'inicio.atalhoModelosDica' | transloco }}</p>
        </a>
      </div>
    </section>
  `,
})
export class HomePage implements OnInit {
  protected readonly auth = inject(AuthService);
  protected readonly semDoisFatores = signal(false);

  async ngOnInit(): Promise<void> {
    try {
      this.semDoisFatores.set(!(await this.auth.twoFactorStatus()).ativo);
    } catch {
      // O lembrete é só uma gentileza: se a consulta falhar, a tela segue sem ele.
      this.semDoisFatores.set(false);
    }
  }
}
