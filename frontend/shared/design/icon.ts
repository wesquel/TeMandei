import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { ICONS } from './icons';

/**
 * Ícone Lucide (design system): traço fino, 18 px por padrão, sempre ao lado de um texto (por isso `aria-hidden`).
 * O conteúdo vem de `icons.ts`, gerado a partir do pacote oficial, nunca de entrada do usuário.
 */
@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'icon', '[style.width.px]': 'size()', '[style.height.px]': 'size()' },
  template: `<svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.85"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
    [innerHTML]="body()"
  ></svg>`,
})
export class Icon {
  readonly name = input.required<string>();
  readonly size = input(18);

  private readonly sanitizer = inject(DomSanitizer);
  protected readonly body = computed(() => this.sanitizer.bypassSecurityTrustHtml(ICONS[this.name()] ?? ''));
}
