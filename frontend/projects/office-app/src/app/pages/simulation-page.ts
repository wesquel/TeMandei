import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { EstadoDoSimulador, SimulationApi } from '../core/api';

/** Os botões que geram eventos do gateway: nome do evento (igual ao do Asaas) e o texto do botão. */
const EVENTOS = [
  { tipo: 'PAYMENT_CONFIRMED', chave: 'pagar' },
  { tipo: 'PAYMENT_REFUSED', chave: 'recusar' },
  { tipo: 'PAYMENT_OVERDUE', chave: 'atrasar' },
  { tipo: 'SUBSCRIPTION_DELETED', chave: 'cancelar' },
  { tipo: 'INVOICE_AUTHORIZED', chave: 'notaOk' },
  { tipo: 'INVOICE_ERROR', chave: 'notaErro' },
];

/**
 * Simulador do gateway de pagamento (só aparece em desenvolvimento): gera os eventos da assinatura do escritório, entrega os
 * webhooks assinados na aplicação e deixa ligar os defeitos do gateway real (evento repetido, fora de ordem, falha de entrega e fila
 * pausada). É a forma de ver, sem pagar nada, o acesso mudar com assinar, falhar, atrasar, pagar e cancelar.
 */
@Component({
  selector: 'app-simulation-page',
  imports: [RouterLink, TranslocoPipe, DatePipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <a routerLink="/assinatura" class="back-link"><app-icon name="arrow_back" [size]="16" />{{ 'simulacao.voltar' | transloco }}</a>
          <h1>{{ 'simulacao.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'simulacao.subtitulo' | transloco }}</p>
        </div>
      </header>

      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }

      @if (s(); as st) {
        <div class="an-card stack">
          <h2>{{ 'simulacao.estado' | transloco }}</h2>
          <dl class="summary-list">
            <div><dt>{{ 'simulacao.assinaturaNoGateway' | transloco }}</dt><dd><code>{{ st.assinaturaGateway }}</code></dd></div>
            <div><dt>{{ 'simulacao.estadoNoGateway' | transloco }}</dt><dd data-testid="estado-gateway">{{ st.estadoNoGateway }}</dd></div>
            <div>
              <dt>{{ 'simulacao.estadoNaAplicacao' | transloco }}</dt>
              <dd><span class="an-badge an-badge-dotted an-badge-info" data-testid="estado-app">{{ 'assinatura.status.' + st.estadoNaAplicacao | transloco }}</span></dd>
            </div>
            <div><dt>{{ 'simulacao.fila' | transloco }}</dt><dd data-testid="fila">{{ st.fila }}</dd></div>
          </dl>
          @if (st.comportamento.paused) {
            <p class="an-alert an-alert-warning" role="status">{{ 'simulacao.filaPausada' | transloco }}</p>
          }
        </div>

        <div class="an-card stack">
          <h2>{{ 'simulacao.eventos' | transloco }}</h2>
          <p class="text-muted">{{ 'simulacao.eventosDica' | transloco }}</p>
          <div class="actions">
            @for (e of eventos; track e.tipo) {
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ocupado()" (click)="gerar(e.tipo)">{{ 'simulacao.evento.' + e.chave | transloco }}</button>
            }
          </div>
        </div>

        <div class="an-card stack">
          <h2>{{ 'simulacao.entrega' | transloco }}</h2>
          <label class="check--inline"><input type="checkbox" [checked]="duplicar()" (change)="duplicar.set($any($event.target).checked)" /> {{ 'simulacao.duplicar' | transloco }}</label>
          <label class="check--inline"><input type="checkbox" [checked]="embaralhar()" (change)="embaralhar.set($any($event.target).checked)" /> {{ 'simulacao.embaralhar' | transloco }}</label>
          <div class="an-field">
            <label class="an-field-label" for="sim-falhas">{{ 'simulacao.falhar' | transloco }}</label>
            <input id="sim-falhas" class="an-input" type="number" min="0" max="50" [value]="falhar()" (input)="falhar.set(+$any($event.target).value)" />
            <span class="an-field-hint">{{ 'simulacao.falharDica' | transloco }}</span>
          </div>
          <div class="actions">
            <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="ocupado()" (click)="aplicar()">{{ 'simulacao.aplicar' | transloco }}</button>
            <button class="an-btn an-btn-md an-btn-primary" type="button" [disabled]="ocupado()" (click)="entregar()">
              <app-icon name="send" [size]="16" />{{ 'simulacao.entregar' | transloco }}
            </button>
            @if (st.comportamento.paused) {
              <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="ocupado()" (click)="retomar()">{{ 'simulacao.retomar' | transloco }}</button>
            }
            <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="ocupado()" (click)="reconciliar()">
              <app-icon name="refresh" [size]="16" />{{ 'simulacao.reconciliar' | transloco }}
            </button>
          </div>
        </div>

        <div class="an-card an-card-flush an-table-wrap">
          <table class="an-table">
            <thead>
              <tr>
                <th>{{ 'simulacao.colEvento' | transloco }}</th>
                <th>{{ 'simulacao.colOcorreu' | transloco }}</th>
                <th>{{ 'simulacao.colEntregas' | transloco }}</th>
                <th>{{ 'simulacao.colSituacao' | transloco }}</th>
              </tr>
            </thead>
            <tbody>
              @for (e of st.eventos; track e.eventId) {
                <tr>
                  <td><code>{{ e.type }}</code></td>
                  <td>{{ e.occurredAt | date: 'dd/MM HH:mm:ss' }}</td>
                  <td>{{ e.deliveries }}</td>
                  <td>{{ (e.status === 'ENTREGUE' ? 'simulacao.entregue' : 'simulacao.pendente') | transloco }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else if (!erro()) {
        <div class="skeleton" style="height: 220px"></div>
      }
    </section>
  `,
})
export class SimulationPage implements OnInit {
  private readonly api = inject(SimulationApi);
  private readonly i18n = inject(TranslocoService);

  protected readonly eventos = EVENTOS;
  protected readonly s = signal<EstadoDoSimulador | null>(null);
  protected readonly erro = signal('');
  protected readonly ocupado = signal(false);
  protected readonly duplicar = signal(false);
  protected readonly embaralhar = signal(false);
  protected readonly falhar = signal(0);

  async ngOnInit(): Promise<void> {
    await this.executar(async () => this.aplicarEstado(await this.api.state()));
  }

  protected gerar(tipo: string): Promise<void> {
    return this.executar(async () => this.aplicarEstado(await this.api.emit(tipo)));
  }

  protected aplicar(): Promise<void> {
    return this.executar(async () => this.aplicarEstado(await this.api.behavior(this.duplicar(), this.embaralhar(), this.falhar())));
  }

  protected entregar(): Promise<void> {
    return this.executar(async () => this.aplicarEstado(await this.api.deliver()));
  }

  protected retomar(): Promise<void> {
    return this.executar(async () => this.aplicarEstado(await this.api.resume()));
  }

  protected reconciliar(): Promise<void> {
    return this.executar(async () => this.aplicarEstado(await this.api.reconcile()));
  }

  private aplicarEstado(estado: EstadoDoSimulador): void {
    this.s.set(estado);
    this.duplicar.set(estado.comportamento.duplicateNext);
    this.embaralhar.set(estado.comportamento.shuffle);
    this.falhar.set(estado.comportamento.failNext);
  }

  private async executar(acao: () => Promise<void>): Promise<void> {
    this.ocupado.set(true);
    this.erro.set('');
    try {
      await acao();
    } catch (error) {
      const e = error as ApiError;
      this.erro.set(e.status === 404 ? this.i18n.translate('simulacao.desligado') : e.detail);
    } finally {
      this.ocupado.set(false);
    }
  }
}
