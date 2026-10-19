import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '@design/icon';

/** "← Voltar para ...": o mesmo link com seta em todas as telas que têm página-mãe. O texto já vem traduzido. */
@Component({
  selector: 'app-back-link',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<a [routerLink]="to()" class="back-link"><app-icon name="arrow_back" [size]="16" />{{ label() }}</a>`,
})
export class BackLink {
  readonly to = input.required<string | unknown[]>();
  readonly label = input.required<string>();
}
