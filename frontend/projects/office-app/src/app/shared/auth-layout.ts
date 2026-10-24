import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';

/** Marca e frase-guia no alto das telas de entrada. */
@Component({
  selector: 'app-auth-brand',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="auth-brand">
      <span class="auth-page__brand"><span class="logo"><span class="logo__mark" aria-hidden="true"></span><span class="logo__name"><span class="logo__te">Te</span>Mandei</span></span></span>
      <p class="auth-brand__tag">{{ 'auth.marca.frase' | transloco }}</p>
    </div>
  `,
})
export class AuthBrand {}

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
