import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { ICONS, ICONS_FILL } from './icons';

/**
 * Ícone do Anil (Material Symbols Outlined, traço 400): 20 px em menus e texto, 18 px dentro de botões e campos, 24 px
 * em destaques; herda a cor do texto ao lado. `fill` usa o desenho preenchido (só para o item ativo do menu). O desenho
 * vem de `icons.ts`, gerado a partir do pacote oficial, nunca de entrada do usuário.
 */
@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'icon', '[style.width.px]': 'size()', '[style.height.px]': 'size()' },
  template: `<svg
    viewBox="0 -960 960 960"
    fill="currentColor"
    aria-hidden="true"
    focusable="false"
    [innerHTML]="body()"
  ></svg>`,
})
export class Icon {
  readonly name = input.required<string>();
  readonly size = input(20);
  readonly fill = input(false);

  private readonly sanitizer = inject(DomSanitizer);
  protected readonly body = computed(() => {
    const table = this.fill() ? ICONS_FILL : ICONS;
    return this.sanitizer.bypassSecurityTrustHtml(table[this.name()] ?? '');
  });
}
