import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Página do cliente final (link sem login). Neste momento é só um marcador: a tela de itens e envio de
 * arquivos é da semana 3. Mantém o bundle mínimo (orçamento de ~120 KB gzip), sem Router nem HttpClient.
 */
@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="auth-page">
      <span class="auth-page__brand">Coleta</span>
      <section class="card auth-card">
        <header class="auth-card__header">
          <h1>Abra o link que o escritório enviou</h1>
          <p class="text-muted">
            Cada pedido de documentos tem um link próprio. Se este endereço não funciona, peça um novo ao seu escritório.
          </p>
        </header>
      </section>
    </main>
  `,
})
export class App {}
