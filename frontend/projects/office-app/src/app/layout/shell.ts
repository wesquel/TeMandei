import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../core/auth.service';
import { iniciais } from '../shared/formato';

/** Estrutura do painel: barra lateral fixa com a navegação e a área de conteúdo (design system). */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslocoPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="app-shell">
      <aside class="sidebar">
        <span class="sidebar__brand">Coleta</span>
        <nav class="nav" [attr.aria-label]="'nav.principal' | transloco">
          <a class="nav__link" routerLink="/" routerLinkActive="nav__link--active"
             [routerLinkActiveOptions]="{ exact: true }"><app-icon name="layout-dashboard" />
            <span>{{ 'nav.inicio' | transloco }}</span></a>
          <a class="nav__link" routerLink="/solicitacoes" routerLinkActive="nav__link--active">
            <app-icon name="inbox" /><span>{{ 'nav.solicitacoes' | transloco }}</span></a>
          <a class="nav__link" routerLink="/clientes" routerLinkActive="nav__link--active">
            <app-icon name="briefcase" /><span>{{ 'nav.clientes' | transloco }}</span></a>
          <a class="nav__link" routerLink="/modelos" routerLinkActive="nav__link--active">
            <app-icon name="list-checks" /><span>{{ 'nav.modelos' | transloco }}</span></a>
          @if (admin()) {
            <a class="nav__link" routerLink="/equipe" routerLinkActive="nav__link--active">
              <app-icon name="users" /><span>{{ 'nav.equipe' | transloco }}</span></a>
          }
          <a class="nav__link" routerLink="/seguranca" routerLinkActive="nav__link--active">
            <app-icon name="shield-check" /><span>{{ 'nav.seguranca' | transloco }}</span></a>
        </nav>
        <div class="user-card">
          <span class="avatar avatar--sm" aria-hidden="true">{{ iniciais(auth.usuario()?.nome) }}</span>
          <span class="user-card__text">
            <span class="user-card__name">{{ auth.usuario()?.nome }}</span>
            <span class="user-card__role">{{ (admin() ? 'inicio.papelAdmin' : 'inicio.papelColab') | transloco }}</span>
          </span>
          <button class="icon-btn" type="button" (click)="sair()" [attr.aria-label]="'comum.sair' | transloco"
                  [attr.title]="'comum.sair' | transloco">
            <app-icon name="log-out" />
          </button>
        </div>
      </aside>
      <main class="main">
        <router-outlet />
      </main>
    </div>
  `,
})
export class Shell {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly admin = computed(() => this.auth.usuario()?.papel === 'ADMIN');

  protected iniciais(nome: string | undefined): string {
    return iniciais(nome ?? '');
  }

  protected async sair(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
