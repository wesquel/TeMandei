import { ChangeDetectionStrategy, Component, inject, OnInit } from '@angular/core';
import { Icon } from '@design/icon';
import { ThemeService } from '@design/theme';
import { Actions } from './actions';
import { Indicator } from './indicator';
import { avatarTone, initials } from './format';
import { Session } from './session';
import { Sheet } from './sheet';
import { Track } from './track';

/**
 * Página do cliente final (link sem login). Em vez de um formulário com tudo de uma vez, é uma fita de etapas em tela cheia:
 * boas-vindas, um item por etapa (obrigatórios primeiro, opcionais depois) e o resumo do envio. A etapa seguinte entra deslizando
 * para o lado quando a pessoa termina a anterior; a página em si nunca rola. As explicações só aparecem para etapas ainda não
 * tocadas. Sem Router nem HttpClient, para manter o pacote pequeno em celulares com conexão fraca.
 */
@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, Track, Indicator, Actions, Sheet],
  template: `
    <main class="client-page" [class.client-page--steps]="session.state() === 'ok'">
      @switch (session.state()) {
        @case ('carregando') {
          <div class="topbar"><span class="topbar__brand topbar__brand--solo"><span class="logo"><span class="logo__mark" aria-hidden="true"></span><span class="logo__name"><span class="logo__te">Te</span>Mandei</span></span></span></div>
          <div class="skeleton skeleton--hero" role="status" aria-label="Carregando"></div>
          <div class="skeleton skeleton--list"></div>
        }
        @case ('invalido') {
          <div class="topbar"><span class="topbar__brand topbar__brand--solo"><span class="logo"><span class="logo__mark" aria-hidden="true"></span><span class="logo__name"><span class="logo__te">Te</span>Mandei</span></span></span></div>
          <section class="an-card empty-state">
            <span class="empty-state__icon"><app-icon name="link" [size]="26" /></span>
            <h1>Este link não funciona</h1>
            <p>O link pode ter expirado ou sido trocado. Peça um novo ao seu escritório de contabilidade.</p>
          </section>
        }
        @case ('erro') {
          <div class="topbar"><span class="topbar__brand topbar__brand--solo"><span class="logo"><span class="logo__mark" aria-hidden="true"></span><span class="logo__name"><span class="logo__te">Te</span>Mandei</span></span></span></div>
          <section class="an-card empty-state">
            <span class="empty-state__icon"><app-icon name="error" [size]="26" /></span>
            <h1>Não conseguimos abrir sua página</h1>
            <p role="alert">{{ session.notice() }}</p>
            <button type="button" class="an-btn an-btn-md an-btn-primary" (click)="session.load()"><app-icon name="refresh" />Tentar de novo</button>
          </section>
        }
        @case ('ok') {
          @if (session.view(); as view) {
            <header class="topbar" [attr.inert]="session.sheetOpen() ? '' : null">
              @if (view.escritorioTemLogo) {
                <img class="topbar__logo" [src]="'/api/public/r/' + session.token + '/logo'" alt="" width="36" height="36" loading="lazy" decoding="async" />
              } @else {
                <span [class]="'avatar avatar--sm avatar--t' + tone(view.escritorioNome)" aria-hidden="true">{{ initials(view.escritorioNome) }}</span>
              }
              <div class="topbar__text">
                <span class="topbar__name">{{ view.escritorioNome }}</span>
                <span class="topbar__sub"><app-icon name="lock" [size]="13" />Link seguro para envio</span>
              </div>
              <span class="topbar__brand"><span class="logo"><span class="logo__mark" aria-hidden="true"></span><span class="logo__name"><span class="logo__te">Te</span>Mandei</span></span></span>
              <button type="button" class="icon-btn" (click)="theme.toggle()" [attr.aria-label]="theme.theme() === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'">
                <app-icon [name]="theme.theme() === 'dark' ? 'light_mode' : 'dark_mode'" />
              </button>
            </header>
            <app-indicator [attr.inert]="session.sheetOpen() ? '' : null" />
            <app-track [attr.inert]="session.sheetOpen() ? '' : null" />
            <app-actions [attr.inert]="session.sheetOpen() ? '' : null" />
            <app-sheet />
          }
        }
      }
    </main>
  `,
})
export class App implements OnInit {
  protected readonly session = inject(Session);
  protected readonly theme = inject(ThemeService);

  ngOnInit(): void {
    void this.session.load();
  }

  protected initials(name: string): string {
    return initials(name);
  }

  protected tone(name: string): number {
    return avatarTone(name);
  }
}
