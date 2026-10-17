import { ChangeDetectionStrategy, Component, computed, inject, OnInit } from '@angular/core';
import { Icon } from '@design/icon';
import { ThemeService } from '@design/theme';
import { formatDate, initials, isPast } from './format';
import { ItemCard } from './item-card';
import { Session } from './session';

/**
 * Página do cliente final (link sem login): lista o que o escritório pediu e recebe respostas e arquivos.
 * Sem Router nem HttpClient, para manter o pacote pequeno em celulares com conexão fraca.
 */
@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ItemCard, Icon],
  template: `
    <main class="client-page">
      @switch (session.state()) {
        @case ('carregando') {
          <div class="topbar"><span class="topbar__brand" style="margin-left: 0">Coleta</span></div>
          <div class="skeleton" style="height: 168px" role="status" aria-label="Carregando"></div>
          <div class="skeleton" style="height: 220px"></div>
          <div class="skeleton" style="height: 220px"></div>
        }
        @case ('invalido') {
          <div class="topbar"><span class="topbar__brand" style="margin-left: 0">Coleta</span></div>
          <section class="an-card empty-state">
            <span class="empty-state__icon"><app-icon name="link" [size]="26" /></span>
            <h1>Este link não funciona</h1>
            <p>O link pode ter expirado ou sido trocado. Peça um novo ao seu escritório de contabilidade.</p>
          </section>
        }
        @case ('erro') {
          <div class="topbar"><span class="topbar__brand" style="margin-left: 0">Coleta</span></div>
          <section class="an-card empty-state">
            <span class="empty-state__icon"><app-icon name="error" [size]="26" /></span>
            <h1>Não conseguimos abrir sua página</h1>
            <p role="alert">{{ session.notice() }}</p>
            <button type="button" class="an-btn an-btn-md an-btn-primary" (click)="session.load()"><app-icon name="refresh" />Tentar de novo</button>
          </section>
        }
        @case ('ok') {
          @if (session.view(); as view) {
            <header class="topbar">
              <span class="avatar" aria-hidden="true">{{ initials(view.escritorioNome) }}</span>
              <div class="topbar__text">
                <span class="topbar__name">{{ view.escritorioNome }}</span>
                <span class="topbar__sub"><app-icon name="lock" [size]="13" />Link seguro para envio</span>
              </div>
              <span class="topbar__brand">Coleta</span>
              <button type="button" class="icon-btn" (click)="theme.toggle()" [attr.aria-label]="theme.theme() === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'">
                <app-icon [name]="theme.theme() === 'dark' ? 'light_mode' : 'dark_mode'" />
              </button>
            </header>

            <section class="an-card summary" aria-label="Seu pedido">
              <div class="stack-sm">
                <p class="text-muted">Olá, {{ view.contatoNome }}!</p>
                <h1>{{ view.titulo }}</h1>
                <p class="text-muted">{{ view.clienteNome }}</p>
              </div>
              <div class="summary__line">
                <span>
                  <strong>{{ view.progresso.obrigatoriosConcluidos }} de {{ view.progresso.obrigatoriosTotal }}</strong>
                  itens obrigatórios prontos
                </span>
                @if (view.prazo) {
                  <span class="summary__due" [class.summary__due--late]="late()">
                    <app-icon name="calendar_month" [size]="16" />Prazo: {{ date(view.prazo) }}
                  </span>
                }
              </div>
              <div class="an-progress" [class.an-progress-success]="remaining() === 0 && view.progresso.obrigatoriosTotal > 0">
                <div
                  class="an-progress-track"
                  role="progressbar"
                  aria-label="Itens obrigatórios prontos"
                  [attr.aria-valuenow]="view.progresso.obrigatoriosConcluidos"
                  aria-valuemin="0"
                  [attr.aria-valuemax]="view.progresso.obrigatoriosTotal"
                >
                  <div class="an-progress-fill" [style.width.%]="percent()"></div>
                </div>
              </div>
              @if (remaining() > 0 && view.status !== 'CONCLUIDA') {
                <p class="text-sm text-muted">
                  {{ remaining() === 1 ? 'Falta 1 item obrigatório.' : 'Faltam ' + remaining() + ' itens obrigatórios.' }}
                </p>
              }
            </section>

            @if (view.status === 'CONCLUIDA') {
              <div class="done-banner done-banner--info" role="status">
                <app-icon name="verified_user" [size]="24" />
                <div>
                  <strong>Pedido concluído</strong>
                  O escritório já concluiu este pedido. Não precisa fazer mais nada. Obrigado!
                </div>
              </div>
            } @else if (view.status === 'COMPLETA') {
              <div class="done-banner" role="status">
                <app-icon name="check_circle" [size]="24" />
                <div>
                  <strong>Tudo enviado!</strong>
                  O escritório vai conferir. Se lembrar de algo, ainda dá para alterar abaixo.
                </div>
              </div>
            }
            @if (session.notice()) {
              <p class="note note--fix" role="alert"><app-icon name="error" [size]="18" /><span>{{ session.notice() }}</span></p>
            }

            <div class="stack">
              @for (item of view.itens; track item.id) {
                <app-item [item]="item" [readonly]="view.status === 'CONCLUIDA'" />
              }
            </div>

            <p class="client-footer">
              <app-icon name="lock" [size]="15" />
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
  protected readonly theme = inject(ThemeService);

  protected readonly remaining = computed(() => {
    const progress = this.session.view()?.progresso;
    return progress ? progress.obrigatoriosTotal - progress.obrigatoriosConcluidos : 0;
  });
  protected readonly percent = computed(() => {
    const progress = this.session.view()?.progresso;
    return progress && progress.obrigatoriosTotal > 0
      ? Math.round((progress.obrigatoriosConcluidos / progress.obrigatoriosTotal) * 100)
      : 0;
  });
  protected readonly late = computed(() => {
    const view = this.session.view();
    return !!view && view.status !== 'COMPLETA' && view.status !== 'CONCLUIDA' && isPast(view.prazo);
  });

  ngOnInit(): void {
    void this.session.load();
  }

  protected date(iso: string): string {
    return formatDate(iso);
  }

  protected initials(name: string): string {
    return initials(name);
  }
}
