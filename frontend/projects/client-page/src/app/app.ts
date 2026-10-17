import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { formatDate } from './format';
import { ItemCard } from './item-card';
import { Session } from './session';

/**
 * Página do cliente final (link sem login): lista o que o escritório pediu e recebe respostas e arquivos.
 * Sem Router nem HttpClient, para manter o pacote pequeno em celulares com conexão fraca.
 */
@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ItemCard],
  template: `
    <main class="client-page">
      <span class="auth-page__brand">Coleta</span>

      @switch (session.state()) {
        @case ('carregando') {
          <p class="text-muted" role="status">Carregando…</p>
        }
        @case ('invalido') {
          <section class="card stack">
            <h1>Este link não funciona</h1>
            <p class="text-muted">
              O link pode ter expirado ou sido trocado. Peça um novo ao seu escritório de contabilidade.
            </p>
          </section>
        }
        @case ('erro') {
          <section class="card stack">
            <h1>Não conseguimos abrir sua página</h1>
            <p class="alert alert--erro" role="alert">{{ session.notice() }}</p>
            <div class="actions">
              <button type="button" class="btn btn--primary" (click)="session.load()">Tentar de novo</button>
            </div>
          </section>
        }
        @case ('ok') {
          @if (session.view(); as view) {
            <header class="stack">
              <p class="text-muted">{{ view.escritorioNome }}</p>
              <h1>{{ view.titulo }}</h1>
              <p>
                Olá, {{ view.contatoNome }}! Envie os itens abaixo
                @if (view.prazo) {
                  até <strong>{{ date(view.prazo) }}</strong>
                }.
              </p>
            </header>

            <section class="card stack" aria-label="Seu progresso">
              <p>
                <strong>{{ view.progresso.obrigatoriosConcluidos }} de {{ view.progresso.obrigatoriosTotal }}</strong>
                itens obrigatórios prontos
              </p>
              <div
                class="progress"
                role="progressbar"
                aria-label="Itens obrigatórios prontos"
                [attr.aria-valuenow]="view.progresso.obrigatoriosConcluidos"
                aria-valuemin="0"
                [attr.aria-valuemax]="view.progresso.obrigatoriosTotal"
              >
                <span [style.width.%]="percent()"></span>
              </div>
            </section>

            @if (view.status === 'CONCLUIDA') {
              <p class="alert alert--info" role="status">
                O escritório já concluiu este pedido. Não precisa fazer mais nada. Obrigado!
              </p>
            } @else if (view.status === 'COMPLETA') {
              <p class="alert alert--ok" role="status">
                Tudo enviado! O escritório vai conferir. Se lembrar de algo, ainda dá para alterar abaixo.
              </p>
            }
            @if (session.notice()) {
              <p class="alert alert--erro" role="alert">{{ session.notice() }}</p>
            }

            <div class="stack">
              @for (item of view.itens; track item.id) {
                <app-item [item]="item" [readonly]="view.status === 'CONCLUIDA'" />
              }
            </div>

            <p class="text-sm text-muted">
              Seus arquivos são enviados com segurança e só o escritório tem acesso a eles.
            </p>
          }
        }
      }
    </main>
  `,
})
export class App implements OnInit {
  protected readonly session = inject(Session);

  protected readonly percent = computed(() => {
    const progress = this.session.view()?.progresso;
    return progress && progress.obrigatoriosTotal > 0
      ? Math.round((progress.obrigatoriosConcluidos / progress.obrigatoriosTotal) * 100)
      : 0;
  });

  ngOnInit(): void {
    void this.session.load();
  }

  protected date(iso: string): string {
    return formatDate(iso);
  }
}
