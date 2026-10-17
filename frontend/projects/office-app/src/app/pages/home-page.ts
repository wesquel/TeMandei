import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ClientsApi, RequestsApi, ResumoSolicitacao } from '../core/api';
import { AuthService } from '../core/auth.service';
import { diasEntre, hojeIso, iniciais } from '../shared/formato';

type Urgencia = 'ATRASADA' | 'REVISAR' | 'HOJE' | 'PRAZO' | 'AGUARDANDO';

interface Pendencia {
  pedido: ResumoSolicitacao;
  urgencia: Urgencia;
  dias: number;
}

const ORDEM: Record<Urgencia, number> = { ATRASADA: 0, REVISAR: 1, HOJE: 2, PRAZO: 3, AGUARDANDO: 4 };

/** Painel "Hoje": o que vence, o que atrasou e o que está pronto para revisar. */
@Component({
  selector: 'app-home-page',
  imports: [RouterLink, TranslocoPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="hero">
        <div class="page-header__text">
          <span class="eyebrow">{{ dataExtenso }}</span>
          <h1>{{ saudacao() | transloco: { nome: primeiroNome() } }}</h1>
        </div>
        <a class="btn btn--primary btn--lg" routerLink="/solicitacoes/nova">
          <app-icon name="plus" [size]="20" />{{ 'hoje.nova' | transloco }}
        </a>
      </header>

      @if (semDoisFatores()) {
        <p class="alert alert--aviso">
          {{ 'inicio.protejaConta' | transloco }}
          <a routerLink="/seguranca">{{ 'inicio.ativarAgora' | transloco }}</a>
        </p>
      }

      @if (carregado()) {
        @if (vazio()) {
          <div class="card stack">
            <div class="empty-state">
              <span class="empty-state__icon"><app-icon name="sparkles" [size]="28" /></span>
              <h3>{{ 'hoje.boasVindasTitulo' | transloco }}</h3>
              <p>{{ 'hoje.boasVindasTexto' | transloco }}</p>
            </div>
            <ol class="steps">
              <li>
                <strong>{{ 'hoje.passo1' | transloco }}</strong>
                <span class="text-sm text-muted">{{ 'hoje.passo1Texto' | transloco }}</span>
                <a routerLink="/clientes/novo" class="row__action">{{ 'hoje.passo1Acao' | transloco }}
                  <app-icon name="chevron-right" [size]="16" /></a>
              </li>
              <li>
                <strong>{{ 'hoje.passo2' | transloco }}</strong>
                <span class="text-sm text-muted">{{ 'hoje.passo2Texto' | transloco }}</span>
                <a routerLink="/modelos" class="row__action">{{ 'hoje.passo2Acao' | transloco }}
                  <app-icon name="chevron-right" [size]="16" /></a>
              </li>
              <li>
                <strong>{{ 'hoje.passo3' | transloco }}</strong>
                <span class="text-sm text-muted">{{ 'hoje.passo3Texto' | transloco }}</span>
                <a routerLink="/solicitacoes/nova" class="row__action">{{ 'hoje.passo3Acao' | transloco }}
                  <app-icon name="chevron-right" [size]="16" /></a>
              </li>
            </ol>
          </div>
        } @else {
          <div class="stat-grid">
            <a class="stat stat--pendente" routerLink="/solicitacoes">
              <span class="stat__top">{{ 'hoje.venceHoje' | transloco }}
                <span class="stat__icon"><app-icon name="clock" /></span></span>
              <span class="stat__value">{{ contagem().hoje }}</span>
            </a>
            <a class="stat" [class.stat--alerta]="contagem().atrasadas > 0" routerLink="/solicitacoes">
              <span class="stat__top">{{ 'hoje.atrasadas' | transloco }}
                <span class="stat__icon"><app-icon name="triangle-alert" /></span></span>
              <span class="stat__value">{{ contagem().atrasadas }}</span>
            </a>
            <a class="stat stat--enviado" routerLink="/solicitacoes">
              <span class="stat__top">{{ 'hoje.paraRevisar' | transloco }}
                <span class="stat__icon"><app-icon name="circle-check" /></span></span>
              <span class="stat__value">{{ contagem().revisar }}</span>
            </a>
            <a class="stat" routerLink="/solicitacoes">
              <span class="stat__top">{{ 'hoje.emAndamento' | transloco }}
                <span class="stat__icon"><app-icon name="send" /></span></span>
              <span class="stat__value">{{ contagem().andamento }}</span>
            </a>
          </div>

          <div class="card card--flush">
            <div class="card__head">
              <h2>{{ 'hoje.precisaDeVoce' | transloco }}</h2>
              <a routerLink="/solicitacoes" class="row__action">{{ 'hoje.verTodas' | transloco }}
                <app-icon name="chevron-right" [size]="16" /></a>
            </div>
            @if (pendencias().length === 0) {
              <div class="empty-state">
                <span class="empty-state__icon"><app-icon name="circle-check" [size]="28" /></span>
                <h3>{{ 'hoje.tudoEmDia' | transloco }}</h3>
                <p>{{ 'hoje.tudoEmDiaTexto' | transloco }}</p>
              </div>
            } @else {
              <ul class="rows">
                @for (p of pendencias(); track p.pedido.id) {
                  <li>
                    <a class="row" [routerLink]="['/solicitacoes', p.pedido.id]">
                      <span class="avatar" aria-hidden="true">{{ iniciais(p.pedido.clienteNome) }}</span>
                      <span class="row__main">
                        <span class="row__title">{{ p.pedido.clienteNome }}</span>
                        <span class="row__sub">{{ p.pedido.titulo }}</span>
                      </span>
                      <span [class]="'pill ' + classe(p)">{{ rotulo(p) }}</span>
                      <span class="row__action">
                        {{ (p.urgencia === 'REVISAR' ? 'hoje.revisar' : 'hoje.abrir') | transloco }}
                        <app-icon name="chevron-right" [size]="16" />
                      </span>
                    </a>
                  </li>
                }
              </ul>
            }
          </div>
        }
      }
    </section>
  `,
})
export class HomePage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly requests = inject(RequestsApi);
  private readonly clients = inject(ClientsApi);
  private readonly i18n = inject(TranslocoService);

  protected readonly semDoisFatores = signal(false);
  protected readonly carregado = signal(false);
  protected readonly pedidos = signal<ResumoSolicitacao[]>([]);
  protected readonly totalClientes = signal(0);
  protected readonly dataExtenso = HomePage.extenso(new Date());

  protected readonly primeiroNome = computed(() => (this.auth.usuario()?.nome ?? '').split(' ')[0]);
  protected readonly vazio = computed(() => this.totalClientes() === 0 && this.pedidos().length === 0);

  private readonly abertos = computed<Pendencia[]>(() => {
    const hoje = hojeIso();
    return this.pedidos()
      .filter((p) => p.status !== 'CONCLUIDA')
      .map((pedido) => {
        const dias = diasEntre(hoje, pedido.prazo);
        const emAberto = pedido.status === 'ABERTA' || pedido.status === 'PARCIAL';
        const urgencia: Urgencia =
          emAberto && dias < 0 ? 'ATRASADA'
          : pedido.status === 'COMPLETA' ? 'REVISAR'
          : emAberto && dias === 0 ? 'HOJE'
          : emAberto && dias <= 3 ? 'PRAZO'
          : 'AGUARDANDO';
        return { pedido, urgencia, dias };
      });
  });

  protected readonly contagem = computed(() => {
    const lista = this.abertos();
    return {
      hoje: lista.filter((p) => p.urgencia === 'HOJE').length,
      atrasadas: lista.filter((p) => p.urgencia === 'ATRASADA').length,
      revisar: lista.filter((p) => p.urgencia === 'REVISAR').length,
      andamento: lista.filter((p) => p.pedido.status === 'PARCIAL' || p.pedido.status === 'ABERTA').length,
    };
  });

  protected readonly pendencias = computed(() =>
    [...this.abertos()]
      .filter((p) => p.urgencia !== 'AGUARDANDO')
      .sort((a, b) => ORDEM[a.urgencia] - ORDEM[b.urgencia] || a.dias - b.dias)
      .slice(0, 7),
  );

  /** "sexta-feira, 16 de outubro" com a primeira letra maiúscula. */
  private static extenso(data: Date): string {
    const texto = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(data);
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  }

  protected saudacao(): string {
    const hora = new Date().getHours();
    return hora < 12 ? 'hoje.bomDia' : hora < 18 ? 'hoje.boaTarde' : 'hoje.boaNoite';
  }

  async ngOnInit(): Promise<void> {
    try {
      this.semDoisFatores.set(!(await this.auth.twoFactorStatus()).ativo);
    } catch {
      // O lembrete é só uma gentileza: se a consulta falhar, a tela segue sem ele.
      this.semDoisFatores.set(false);
    }
    try {
      const [pedidos, clientes] = await Promise.all([
        this.requests.list({ tamanho: 100 }),
        this.clients.list({ tamanho: 1 }),
      ]);
      this.pedidos.set(pedidos.itens);
      this.totalClientes.set(clientes.total);
    } catch {
      // Sem dados o painel mostra o estado inicial; as outras telas mostram o erro de verdade.
    } finally {
      this.carregado.set(true);
    }
  }

  protected iniciais(nome: string): string {
    return iniciais(nome);
  }

  protected classe(p: Pendencia): string {
    switch (p.urgencia) {
      case 'ATRASADA':
        return 'pill--correcao';
      case 'REVISAR':
        return 'pill--enviado';
      case 'HOJE':
      case 'PRAZO':
        return 'pill--pendente';
      default:
        return '';
    }
  }

  protected rotulo(p: Pendencia): string {
    const t = (chave: string, params?: Record<string, unknown>) => this.i18n.translate(chave, params);
    const params = { feitos: p.pedido.obrigatoriosConcluidos, total: p.pedido.obrigatoriosTotal };
    switch (p.urgencia) {
      case 'ATRASADA':
        return t(-p.dias === 1 ? 'hoje.atrasada1' : 'hoje.atrasadaN', { dias: -p.dias });
      case 'REVISAR':
        return t('hoje.completaRevisar');
      case 'HOJE':
        return t('hoje.venceHojeRotulo', params);
      case 'PRAZO':
        return t(p.dias === 1 ? 'hoje.venceEm1' : 'hoje.venceEmN', { ...params, dias: p.dias });
      default:
        return t('hoje.progresso', params);
    }
  }
}
