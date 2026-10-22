import { CurrencyPipe, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { Assinatura, BillingApi, Medidor, Plano, SimulationApi } from '../core/api';
import { AuthService } from '../core/auth.service';

/** Qual medidor, para escolher o texto e a cor. */
type Recurso = 'clientes' | 'usuarios' | 'armazenamento';

/**
 * Assinatura do escritório: situação (teste grátis, ativa, atrasada, cancelada), uso do plano ("112 de 150"), troca de plano,
 * histórico e, em desenvolvimento, o atalho para o simulador do gateway. Todos consultam; só administradores mudam o plano.
 */
@Component({
  selector: 'app-subscription-page',
  imports: [RouterLink, TranslocoPipe, DatePipe, CurrencyPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header page-header--split">
        <div class="page-header__text">
          <h1>{{ 'assinatura.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'assinatura.subtitulo' | transloco }}</p>
        </div>
        @if (simulador()) {
          <a class="an-btn an-btn-md an-btn-secondary" routerLink="/simulacao"><app-icon name="science" [size]="18" />{{ 'assinatura.simulador' | transloco }}</a>
        }
      </header>

      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }
      @if (sucesso()) {
        <p class="an-alert an-alert-success" role="status">{{ sucesso() }}</p>
      }

      @if (a(); as s) {
        @switch (s.status) {
          @case ('TRIAL') {
            <div class="an-alert an-alert-info" role="status">
              <span>
                <strong>{{ 'assinatura.trialTitulo' | transloco: { n: s.diasDeTrial } }}</strong>
                {{ 'assinatura.trialTexto' | transloco: { data: (s.trialAte | date: 'dd/MM/yyyy') } }}
              </span>
            </div>
          }
          @case ('ATRASADA') {
            <div class="an-alert an-alert-warning" role="alert">
              <span><strong>{{ 'assinatura.atrasadaTitulo' | transloco }}</strong> {{ 'assinatura.atrasadaTexto' | transloco }}</span>
            </div>
          }
          @case ('CANCELADA') {
            <div class="an-alert an-alert-danger" role="alert">
              <span><strong>{{ 'assinatura.canceladaTitulo' | transloco }}</strong> {{ 'assinatura.canceladaTexto' | transloco }}</span>
            </div>
          }
        }

        <div class="an-card stack">
          <div class="card-title">
            <h2>{{ 'assinatura.situacao' | transloco }}</h2>
            <span class="badge-list">
              @if (s.fundador) {
                <span class="an-badge an-badge-info" data-fundador>{{ 'assinatura.fundador' | transloco }}</span>
              }
              <span [class]="'an-badge an-badge-dotted ' + classeStatus(s.status)">{{ 'assinatura.status.' + s.status | transloco }}</span>
            </span>
          </div>
          <p>
            {{ 'assinatura.planoAtual' | transloco: { plano: s.plano.nome } }}
            · {{ s.plano.precoCentavos / 100 | currency: 'BRL' }}{{ 'assinatura.porMes' | transloco }}
          </p>
          @if (s.status === 'ATIVA' && s.proximoVencimento) {
            <p class="text-muted">{{ 'assinatura.proximoVencimento' | transloco: { data: (s.proximoVencimento | date: 'dd/MM/yyyy') } }}</p>
          }
        </div>

        <div class="an-card stack">
          <div class="card-title">
            <h2>{{ 'assinatura.uso' | transloco }}</h2>
            <span class="text-muted">{{ 'assinatura.usoMes' | transloco: { mes: mes(s.uso.competencia) } }}</span>
          </div>
          @for (r of recursos; track r) {
            <div class="usage" [class.usage--warn]="medidor(r).nivel === 'AVISO'" [class.usage--limit]="medidor(r).nivel === 'NO_LIMITE' || medidor(r).nivel === 'ACIMA'">
              <div class="usage__head">
                <span class="usage__label">{{ 'assinatura.recurso.' + r | transloco }}</span>
                <span class="usage__value">{{ valor(r) }}</span>
              </div>
              <div class="an-progress-track" role="progressbar" [attr.aria-label]="'assinatura.recurso.' + r | transloco"
                   aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="min100(medidor(r).percentual)">
                <div class="an-progress-fill" [style.width.%]="min100(medidor(r).percentual)"></div>
              </div>
              @if (medidor(r).nivel !== 'OK') {
                <span class="text-sm usage__note">{{ 'assinatura.nivel.' + medidor(r).nivel | transloco }}</span>
              }
            </div>
          }
          <p class="text-sm text-muted">{{ 'assinatura.usoDica' | transloco }}</p>
        </div>

        <div class="an-card stack">
          <h2>{{ (s.status === 'CANCELADA' ? 'assinatura.assinarDeNovo' : 'assinatura.planos') | transloco }}</h2>
          <div class="plans">
            @for (p of s.planos; track p.codigo) {
              <div class="plan" [class.plan--current]="p.codigo === s.plano.codigo && s.status !== 'CANCELADA'">
                <h3>{{ p.nome }}</h3>
                <p class="plan__price">{{ p.precoCentavos / 100 | currency: 'BRL' }}<span class="text-muted">{{ 'assinatura.porMes' | transloco }}</span></p>
                <ul class="plan__list">
                  <li>{{ 'assinatura.limiteClientes' | transloco: { n: p.clientesAtivos } }}</li>
                  <li>{{ 'assinatura.limiteUsuarios' | transloco: { n: p.usuarios } }}</li>
                  <li>{{ 'assinatura.limiteArmazenamento' | transloco: { n: gb(p) } }}</li>
                </ul>
                @if (admin()) {
                  @if (s.status === 'CANCELADA') {
                    <button class="an-btn an-btn-md an-btn-primary" type="button" [disabled]="ocupado()" (click)="assinarDeNovo(p)">{{ 'assinatura.assinar' | transloco }}</button>
                  } @else if (p.codigo === s.plano.codigo) {
                    <span class="an-badge an-badge-dotted an-badge-success">{{ 'assinatura.atual' | transloco }}</span>
                  } @else {
                    <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="ocupado()" (click)="trocar(p)">{{ 'assinatura.escolher' | transloco }}</button>
                  }
                }
              </div>
            }
          </div>
          @if (!admin()) {
            <p class="text-sm text-muted">{{ 'assinatura.soAdmin' | transloco }}</p>
          }
        </div>

        <div class="an-card stack">
          <h2>{{ 'assinatura.historico' | transloco }}</h2>
          @if (s.eventos.length === 0) {
            <p class="text-muted">{{ 'assinatura.historicoVazio' | transloco }}</p>
          } @else {
            <ul class="plain-list">
              @for (e of s.eventos; track $index) {
                <li class="plain-list__row">
                  <span class="text-muted mono">{{ e.ocorridoEm | date: 'dd/MM/yyyy HH:mm' }}</span>
                  <span>{{ rotuloEvento(e.tipo) }}</span>
                  <span class="text-muted">{{ rotuloResultado(e.resultado) }}</span>
                </li>
              }
            </ul>
          }
        </div>

        @if (admin() && s.status !== 'CANCELADA') {
          <div class="an-card stack">
            <h2>{{ 'assinatura.cancelarTitulo' | transloco }}</h2>
            <p class="text-muted">{{ 'assinatura.cancelarTexto' | transloco }}</p>
            <div class="actions">
              <a class="an-btn an-btn-sm an-btn-secondary" routerLink="/configuracoes">{{ 'assinatura.irParaConfiguracoes' | transloco }}</a>
            </div>
          </div>
        }
      } @else if (!erro()) {
        <div class="skeleton" style="height: 220px"></div>
      }
    </section>
  `,
})
export class SubscriptionPage implements OnInit {
  private readonly api = inject(BillingApi);
  private readonly simulation = inject(SimulationApi);
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(TranslocoService);

  protected readonly recursos: Recurso[] = ['clientes', 'usuarios', 'armazenamento'];
  protected readonly a = signal<Assinatura | null>(null);
  protected readonly erro = signal('');
  protected readonly sucesso = signal('');
  protected readonly ocupado = signal(false);
  protected readonly simulador = signal(false);
  protected readonly admin = computed(() => this.auth.usuario()?.papel === 'ADMIN');

  async ngOnInit(): Promise<void> {
    try {
      this.a.set(await this.api.get());
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
    // o simulador só existe em desenvolvimento: se a rota responde, o atalho aparece
    if (this.admin()) {
      try {
        await this.simulation.state();
        this.simulador.set(true);
      } catch {
        this.simulador.set(false);
      }
    }
  }

  protected medidor(r: Recurso): Medidor {
    return this.a()!.uso[r];
  }

  protected valor(r: Recurso): string {
    const m = this.medidor(r);
    if (r === 'armazenamento') {
      return this.i18n.translate('assinatura.valorArmazenamento', { usado: this.tamanho(m.usado), limite: this.tamanho(m.limite) });
    }
    return this.i18n.translate('assinatura.valorUso', { usado: m.usado, limite: m.limite });
  }

  protected min100(percentual: number): number {
    return Math.min(100, percentual);
  }

  protected gb(plano: Plano): number {
    return Math.round((plano.armazenamentoMb / 1024) * 10) / 10;
  }

  /** "2026-10" vira "10/2026". */
  protected mes(competencia: string): string {
    const [ano, mes] = competencia.split('-');
    return `${mes}/${ano}`;
  }

  protected classeStatus(status: string): string {
    return status === 'ATIVA' ? 'an-badge-success' : status === 'TRIAL' ? 'an-badge-info' : status === 'ATRASADA' ? 'an-badge-warning' : 'an-badge-danger';
  }

  protected rotuloEvento(tipo: string): string {
    const chave = 'assinatura.evento.' + tipo;
    const texto = this.i18n.translate(chave);
    return texto === chave ? tipo : texto;
  }

  protected rotuloResultado(resultado: string): string {
    const conferido = resultado.startsWith('RECONCILIADO_');
    const base = conferido ? resultado.slice('RECONCILIADO_'.length) : resultado;
    const chave = 'assinatura.resultado.' + base;
    const texto = this.i18n.translate(chave);
    const rotulo = texto === chave ? base : texto;
    return conferido ? `${rotulo} (${this.i18n.translate('assinatura.conferidoComGateway')})` : rotulo;
  }

  protected async trocar(plano: Plano): Promise<void> {
    await this.executar(async () => {
      this.a.set(await this.api.changePlan(plano.codigo));
      this.sucesso.set(this.i18n.translate('assinatura.planoTrocado', { plano: plano.nome }));
    });
  }

  protected async assinarDeNovo(plano: Plano): Promise<void> {
    await this.executar(async () => {
      this.a.set(await this.api.resubscribe(plano.codigo));
      this.sucesso.set(this.i18n.translate('assinatura.assinadoDeNovo'));
    });
  }

  private tamanho(bytes: number): string {
    const mb = bytes / (1024 * 1024);
    return mb >= 1024 ? `${(mb / 1024).toFixed(1).replace('.', ',')} GB` : `${Math.round(mb)} MB`;
  }

  private async executar(acao: () => Promise<void>): Promise<void> {
    this.ocupado.set(true);
    this.erro.set('');
    this.sucesso.set('');
    try {
      await acao();
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.ocupado.set(false);
    }
  }
}
