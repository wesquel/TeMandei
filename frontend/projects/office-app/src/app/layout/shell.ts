import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Icon } from '@design/icon';
import { ThemeService } from '@design/theme';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../core/auth.service';
import { iniciais } from '../shared/formato';

/** Estrutura do painel: barra lateral de 240 px em `surface-brand` com o menu (NavItem do Anil) e a área de conteúdo. */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslocoPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="app-shell">
      <aside class="an-sidebar">
        <a class="brand" routerLink="/hoje" aria-label="Coleta"><span class="brand__mark" aria-hidden="true"></span>Coleta</a>
        <nav class="stack-sm" [attr.aria-label]="'nav.principal' | transloco">
          <span class="an-sidebar-group">{{ 'nav.grupoOperacao' | transloco }}</span>
          <a class="an-nav" routerLink="/hoje" routerLinkActive ariaCurrentWhenActive="page" #ativo_inicio="routerLinkActive">
            <app-icon name="dashboard" [fill]="ativo_inicio.isActive" /><span>{{ 'nav.inicio' | transloco }}</span></a>
          <a class="an-nav" routerLink="/solicitacoes" routerLinkActive ariaCurrentWhenActive="page" #ativo_solicitacoes="routerLinkActive">
            <app-icon name="inbox" [fill]="ativo_solicitacoes.isActive" /><span>{{ 'nav.solicitacoes' | transloco }}</span></a>
          <a class="an-nav" routerLink="/clientes" routerLinkActive ariaCurrentWhenActive="page" #ativo_clientes="routerLinkActive">
            <app-icon name="work" [fill]="ativo_clientes.isActive" /><span>{{ 'nav.clientes' | transloco }}</span></a>
          <a class="an-nav" routerLink="/modelos" routerLinkActive ariaCurrentWhenActive="page" #ativo_modelos="routerLinkActive">
            <app-icon name="checklist" [fill]="ativo_modelos.isActive" /><span>{{ 'nav.modelos' | transloco }}</span></a>
          <a class="an-nav" routerLink="/recorrencias" routerLinkActive ariaCurrentWhenActive="page" #ativo_recorrencias="routerLinkActive">
            <app-icon name="event_repeat" [fill]="ativo_recorrencias.isActive" /><span>{{ 'nav.recorrencias' | transloco }}</span></a>
          <span class="an-sidebar-group">{{ 'nav.grupoConta' | transloco }}</span>
          @if (admin()) {
            <a class="an-nav" routerLink="/equipe" routerLinkActive ariaCurrentWhenActive="page" #ativo_equipe="routerLinkActive">
              <app-icon name="group" [fill]="ativo_equipe.isActive" /><span>{{ 'nav.equipe' | transloco }}</span></a>
          }
          <a class="an-nav" routerLink="/assinatura" routerLinkActive ariaCurrentWhenActive="page" #ativo_assinatura="routerLinkActive">
            <app-icon name="credit_card" [fill]="ativo_assinatura.isActive" /><span>{{ 'nav.assinatura' | transloco }}</span></a>
          <a class="an-nav" routerLink="/configuracoes" routerLinkActive ariaCurrentWhenActive="page" #ativo_configuracoes="routerLinkActive">
            <app-icon name="settings" [fill]="ativo_configuracoes.isActive" /><span>{{ 'nav.configuracoes' | transloco }}</span></a>
          <a class="an-nav" routerLink="/seguranca" routerLinkActive ariaCurrentWhenActive="page" #ativo_seguranca="routerLinkActive">
            <app-icon name="verified_user" [fill]="ativo_seguranca.isActive" /><span>{{ 'nav.seguranca' | transloco }}</span></a>
          <a class="an-nav" routerLink="/legal/termos" target="_blank" rel="noopener">
            <app-icon name="gavel" /><span>{{ 'nav.legal' | transloco }}</span></a>
        </nav>
        <div class="user-card">
          <span class="avatar avatar--sm" aria-hidden="true">{{ iniciais(auth.usuario()?.nome) }}</span>
          <span class="user-card__text">
            <span class="user-card__name">{{ auth.usuario()?.nome }}</span>
            <span class="user-card__role">{{ (admin() ? 'inicio.papelAdmin' : 'inicio.papelColab') | transloco }}</span>
          </span>
          <span class="user-card__actions">
            <button class="icon-btn" type="button" (click)="theme.toggle()"
                    [attr.aria-label]="(theme.theme() === 'dark' ? 'tema.claro' : 'tema.escuro') | transloco"
                    [attr.title]="(theme.theme() === 'dark' ? 'tema.claro' : 'tema.escuro') | transloco">
              <app-icon [name]="theme.theme() === 'dark' ? 'light_mode' : 'dark_mode'" />
            </button>
            <button class="icon-btn" type="button" (click)="sair()" [attr.aria-label]="'comum.sair' | transloco"
                    [attr.title]="'comum.sair' | transloco">
              <app-icon name="logout" />
            </button>
          </span>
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
  protected readonly theme = inject(ThemeService);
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
