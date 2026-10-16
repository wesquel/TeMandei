import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../core/auth.service';

/** Estrutura do painel: barra lateral fixa com a navegação e a área de conteúdo (design system). */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="app-shell">
      <aside class="sidebar">
        <span class="sidebar__brand">Coleta</span>
        <nav class="nav" [attr.aria-label]="'nav.principal' | transloco">
          <a class="nav__link" routerLink="/" routerLinkActive="nav__link--active"
             [routerLinkActiveOptions]="{ exact: true }">{{ 'nav.inicio' | transloco }}</a>
          <a class="nav__link" routerLink="/solicitacoes" routerLinkActive="nav__link--active">
            {{ 'nav.solicitacoes' | transloco }}</a>
          <a class="nav__link" routerLink="/clientes" routerLinkActive="nav__link--active">
            {{ 'nav.clientes' | transloco }}</a>
          <a class="nav__link" routerLink="/modelos" routerLinkActive="nav__link--active">
            {{ 'nav.modelos' | transloco }}</a>
          @if (admin()) {
            <a class="nav__link" routerLink="/equipe" routerLinkActive="nav__link--active">
              {{ 'nav.equipe' | transloco }}</a>
          }
          <a class="nav__link" routerLink="/seguranca" routerLinkActive="nav__link--active">
            {{ 'nav.seguranca' | transloco }}</a>
        </nav>
        <div class="sidebar__footer">
          <span class="text-sm text-muted">{{ auth.usuario()?.nome }}</span>
          <button class="btn btn--link" type="button" (click)="sair()">{{ 'comum.sair' | transloco }}</button>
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

  protected async sair(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
