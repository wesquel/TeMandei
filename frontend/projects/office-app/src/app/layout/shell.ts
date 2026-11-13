import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Icon } from '@design/icon';
import { ThemeService } from '@design/theme';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AuthService } from '../core/auth.service';
import { contatoLink } from '../core/contato';
import { iniciais } from '../shared/formato';

/** Largura até a qual o menu vira gaveta (o mesmo ponto de quebra do CSS do painel). */
const CELULAR = '(max-width: 860px)';

/**
 * Estrutura do painel. No computador, barra lateral de 240 px em `surface-brand` com o menu (NavItem do Anil) e a área de conteúdo.
 * No celular, uma barra no topo (menu, marca e as iniciais) e o menu numa gaveta que desliza da esquerda: abre pelo botão, fecha
 * pelo X, pelo fundo, por Esc ou ao escolher uma tela, e fechada fica fora do foco do teclado (`inert`).
 */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslocoPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'fecharMenu(true)' },
  template: `
    <div class="app-shell" [class.app-shell--menu]="menuAberto()">
      <header class="topbar-m">
        <button class="icon-btn" type="button" id="abrir-menu" aria-controls="menu-principal" [attr.aria-expanded]="menuAberto()"
                [attr.aria-label]="'nav.abrirMenu' | transloco" (click)="abrirMenu()">
          <app-icon name="menu" [size]="24" />
        </button>
        <a class="brand" routerLink="/hoje" aria-label="TeMandei"><span class="logo"><span class="logo__mark" aria-hidden="true"></span><span class="logo__name"><span class="logo__te">Te</span>Mandei</span></span></a>
        <span class="avatar avatar--sm" aria-hidden="true">{{ iniciais(auth.usuario()?.nome) }}</span>
      </header>
      @if (menuAberto()) {
        <div class="menu-backdrop" (click)="fecharMenu(true)" aria-hidden="true"></div>
      }
      <aside class="an-sidebar" id="menu-principal" data-tour="menu" [attr.inert]="gavetaFechada() ? '' : null">
        <button class="icon-btn drawer-close" type="button" id="fechar-menu" [attr.aria-label]="'nav.fecharMenu' | transloco" (click)="fecharMenu(true)">
          <app-icon name="close" />
        </button>
        <a class="brand" routerLink="/hoje" aria-label="TeMandei"><span class="logo"><span class="logo__mark" aria-hidden="true"></span><span class="logo__name"><span class="logo__te">Te</span>Mandei</span></span></a>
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
          <span class="an-sidebar-group">{{ 'nav.grupoEscritorio' | transloco }}</span>
          @if (admin()) {
            <a class="an-nav" routerLink="/equipe" routerLinkActive ariaCurrentWhenActive="page" #ativo_equipe="routerLinkActive">
              <app-icon name="group" [fill]="ativo_equipe.isActive" /><span>{{ 'nav.equipe' | transloco }}</span></a>
          }
          <a class="an-nav" routerLink="/assinatura" routerLinkActive ariaCurrentWhenActive="page" #ativo_assinatura="routerLinkActive">
            <app-icon name="credit_card" [fill]="ativo_assinatura.isActive" /><span>{{ 'nav.assinatura' | transloco }}</span></a>
          <a class="an-nav" routerLink="/configuracoes" routerLinkActive ariaCurrentWhenActive="page" #ativo_configuracoes="routerLinkActive">
            <app-icon name="settings" [fill]="ativo_configuracoes.isActive" /><span>{{ 'nav.configuracoes' | transloco }}</span></a>
          <span class="an-sidebar-group">{{ 'nav.grupoMinhaConta' | transloco }}</span>
          <a class="an-nav" routerLink="/minha-conta" routerLinkActive ariaCurrentWhenActive="page" #ativo_conta="routerLinkActive">
            <app-icon name="account_circle" [fill]="ativo_conta.isActive" /><span>{{ 'nav.minhaConta' | transloco }}</span></a>
          <a class="an-nav" routerLink="/tutoriais" routerLinkActive ariaCurrentWhenActive="page" #ativo_tutoriais="routerLinkActive">
            <app-icon name="play_circle" [fill]="ativo_tutoriais.isActive" /><span>{{ 'nav.tutoriais' | transloco }}</span></a>
          <a class="an-nav" routerLink="/legal/termos" target="_blank" rel="noopener">
            <app-icon name="gavel" /><span>{{ 'nav.legal' | transloco }}</span></a>
          <a class="an-nav" [href]="contatoHref()" data-contato>
            <app-icon name="mail" /><span>{{ 'nav.contato' | transloco }}</span></a>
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
        @if (semEmailConfirmado()) {
          <div class="verify-wrap">
            <div class="an-alert an-alert-warning verify-banner" role="status" data-email-pendente>
              <span>{{ 'conta.banner.texto' | transloco: { email: auth.usuario()?.email } }}</span>
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="reenviando()" (click)="reenviar()">
                {{ 'conta.banner.reenviar' | transloco }}
              </button>
              @if (reenviado()) {
                <span class="text-sm" data-email-reenviado>{{ 'conta.banner.reenviado' | transloco }}</span>
              }
            </div>
          </div>
        }
        <router-outlet />
      </main>
    </div>
  `,
})
export class Shell {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  private readonly i18n = inject(TranslocoService);
  private readonly router = inject(Router);
  protected readonly admin = computed(() => this.auth.usuario()?.papel === 'ADMIN');
  protected readonly semEmailConfirmado = computed(() => this.auth.usuario()?.emailVerificado === false);
  protected readonly reenviando = signal(false);
  protected readonly reenviado = signal(false);

  private readonly destroyRef = inject(DestroyRef);
  private readonly consulta = typeof matchMedia === 'function' ? matchMedia(CELULAR) : null;
  private readonly celular = signal(this.consulta?.matches ?? false);
  protected readonly menuAberto = signal(false);
  /** No celular a gaveta fechada sai da ordem do teclado e do leitor de tela; no computador o menu está sempre à vista. */
  protected readonly gavetaFechada = computed(() => this.celular() && !this.menuAberto());

  constructor() {
    const aoMudarLargura = () => {
      this.celular.set(this.consulta?.matches ?? false);
      if (!this.celular()) {
        this.menuAberto.set(false);
      }
    };
    this.consulta?.addEventListener('change', aoMudarLargura);
    const navegacao = this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd) {
        this.menuAberto.set(false);
      }
    });
    this.destroyRef.onDestroy(() => {
      this.consulta?.removeEventListener('change', aoMudarLargura);
      navegacao.unsubscribe();
      document.body.style.overflow = '';
    });
    // Com a gaveta aberta a página de trás não rola.
    effect(() => {
      document.body.style.overflow = this.menuAberto() ? 'hidden' : '';
    });
  }

  protected abrirMenu(): void {
    this.menuAberto.set(true);
    setTimeout(() => document.getElementById('fechar-menu')?.focus());
  }

  /** `devolverFoco`: ao fechar sem trocar de tela, o foco volta para o botão que abriu. */
  protected fecharMenu(devolverFoco: boolean): void {
    if (this.menuAberto()) {
      this.menuAberto.set(false);
      if (devolverFoco) {
        setTimeout(() => document.getElementById('abrir-menu')?.focus());
      }
    }
  }

  protected async reenviar(): Promise<void> {
    this.reenviando.set(true);
    try {
      await this.auth.resendVerification();
      this.reenviado.set(true);
    } catch {
      // limite de um por minuto: a mensagem fica a mesma, a pessoa tenta de novo depois
      this.reenviado.set(false);
    } finally {
      this.reenviando.set(false);
    }
  }

  /** "Fale com a gente": abre o e-mail para a caixa de contato, com o assunto já escrito. */
  protected contatoHref(): string {
    return contatoLink(this.i18n.translate('contato.assunto'));
  }

  protected iniciais(nome: string | undefined): string {
    return iniciais(nome ?? '');
  }

  protected async sair(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/entrar');
  }
}
