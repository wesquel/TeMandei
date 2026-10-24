import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';

/**
 * Onde fica a landing. Em produção (e no gateway local, http://localhost:8000) o site e o painel dividem a mesma origem: a landing é a raiz `/`.
 * No desenvolvimento com o painel em `ng serve` (porta 4200), a landing roda à parte na 4300.
 */
function landingUrl(): string {
  return window.location.port === '4200' ? 'http://localhost:4300/' : '/';
}

/** Marca e frase-guia no alto das telas de entrada. A marca leva de volta à landing (é outro site, então link comum, não rota do Angular). */
@Component({
  selector: 'app-auth-brand',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="auth-brand">
      <a class="auth-page__brand" [href]="landing" [attr.aria-label]="'auth.marca.voltarAoSite' | transloco" data-voltar-ao-site>
        <span class="logo"><span class="logo__mark" aria-hidden="true"></span><span class="logo__name"><span class="logo__te">Te</span>Mandei</span></span>
      </a>
      <p class="auth-brand__tag">{{ 'auth.marca.frase' | transloco }}</p>
    </div>
  `,
})
export class AuthBrand {
  protected readonly landing = landingUrl();
}

/** Três promessas do produto, embaixo do cartão de entrada. */
@Component({
  selector: 'app-auth-points',
  imports: [Icon, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="auth-points">
      <div>
        <span class="icon-circle"><app-icon name="link" /></span>
        <span>{{ 'auth.marca.pedir' | transloco }}</span>
      </div>
      <div>
        <span class="icon-circle"><app-icon name="folder_open" /></span>
        <span>{{ 'auth.marca.receber' | transloco }}</span>
      </div>
      <div>
        <span class="icon-circle"><app-icon name="send" /></span>
        <span>{{ 'auth.marca.cobrar' | transloco }}</span>
      </div>
    </div>
    <p class="auth-legal">
      <a routerLink="/legal/termos">{{ 'legal.termos.titulo' | transloco }}</a>
      <a routerLink="/legal/privacidade">{{ 'legal.privacidade.titulo' | transloco }}</a>
    </p>
  `,
})
export class AuthPoints {}
