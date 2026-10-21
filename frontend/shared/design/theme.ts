import { Injectable, signal } from '@angular/core';

export type Theme = 'dark' | 'light';

const KEY = 'temandei-tema';

/**
 * Tema do Anil: escuro por padrão (é a identidade do sistema); o claro existe para ambientes claros, impressão e
 * preferência de quem usa. A escolha fica no navegador. O `theme-init.js`, carregado no <head>, aplica o tema antes de
 * a página aparecer (sem piscar); este serviço só troca e guarda.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly theme = signal<Theme>(read());

  toggle(): void {
    this.set(this.theme() === 'dark' ? 'light' : 'dark');
  }

  set(theme: Theme): void {
    this.theme.set(theme);
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // navegador sem armazenamento (aba privada): vale só nesta visita
    }
  }
}

function read(): Theme {
  const applied = document.documentElement.getAttribute('data-theme');
  return applied === 'light' ? 'light' : 'dark';
}
