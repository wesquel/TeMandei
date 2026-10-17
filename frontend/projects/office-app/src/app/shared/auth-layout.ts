import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';

/** Marca e frase-guia no alto das telas de entrada. */
@Component({
  selector: 'app-auth-brand',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="auth-brand">
      <span class="auth-page__brand">Coleta</span>
      <p class="auth-brand__tag">{{ 'auth.marca.frase' | transloco }}</p>
    </div>
  `,
})
export class AuthBrand {}

/** Três promessas do produto, embaixo do cartão de entrada. */
@Component({
  selector: 'app-auth-points',
  imports: [Icon, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="auth-points">
      <div>
        <span class="icon-circle"><app-icon name="link" /></span>
        <span>{{ 'auth.marca.pedir' | transloco }}</span>
      </div>
      <div>
        <span class="icon-circle"><app-icon name="folder-open" /></span>
        <span>{{ 'auth.marca.receber' | transloco }}</span>
      </div>
      <div>
        <span class="icon-circle"><app-icon name="send" /></span>
        <span>{{ 'auth.marca.cobrar' | transloco }}</span>
      </div>
    </div>
  `,
})
export class AuthPoints {}
