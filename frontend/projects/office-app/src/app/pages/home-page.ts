import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ClientsApi, Hoje, ItemHoje, NoticePreferencesApi, Onboarding, OnboardingApi, PreferenciasAvisos, RequestsApi } from '../core/api';
import { AuthService } from '../core/auth.service';
import { iniciais } from '../shared/formato';
import { OnboardingSteps } from '../shared/onboarding-steps';
import { PassoDoTour } from '../shared/tour';
import { TourAjuda } from '../shared/tour-ajuda';

/** Largura até a qual o menu vira gaveta (a mesma do painel): fechada, ela não tem o que destacar. */
const CELULAR = '(max-width: 860px)';

const PASSO_NOVA: PassoDoTour = { alvo: '[data-tour="hoje-nova"]', titulo: 'tour.hoje.nova.titulo', texto: 'tour.hoje.nova.texto' };
const PASSO_MENU: PassoDoTour = { alvo: '[data-tour="menu"]', titulo: 'tour.hoje.menu.titulo', texto: 'tour.hoje.menu.texto' };
const PASSO_COMECE: PassoDoTour = { alvo: '[data-tour="hoje-comece"]', titulo: 'tour.hoje.comece.titulo', texto: 'tour.hoje.comece.texto' };
const PASSO_CHECKLIST: PassoDoTour = { alvo: '[data-onboarding]', titulo: 'tour.hoje.checklist.titulo', texto: 'tour.hoje.checklist.texto' };
const PASSO_NUMEROS: PassoDoTour = { alvo: '[data-tour="hoje-numeros"]', titulo: 'tour.hoje.numeros.titulo', texto: 'tour.hoje.numeros.texto' };
const PASSO_PENDENCIAS: PassoDoTour = { alvo: '[data-tour="hoje-pendencias"]', titulo: 'tour.hoje.pendencias.titulo', texto: 'tour.hoje.pendencias.texto' };
const PASSO_AJUDA: PassoDoTour = { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' };

/** Painel "Hoje": o que vence, o que atrasou e o que está pronto para revisar. */
@Component({
  selector: 'app-home-page',
  imports: [RouterLink, TranslocoPipe, Icon, OnboardingSteps, TourAjuda],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="hero">
        <div class="page-header__text">
          <span class="eyebrow">{{ dataExtenso }}</span>
          <h1>{{ saudacao() | transloco: { nome: primeiroNome() } }}</h1>
        </div>
        <div class="actions">
          <a class="an-btn an-btn-lg an-btn-primary" routerLink="/solicitacoes/nova" data-tour="hoje-nova">
            <app-icon name="add" [size]="20" />{{ 'hoje.nova' | transloco }}
          </a>
          <app-tour-ajuda tourId="hoje" [passos]="passosTour()" [pronto]="carregado()" />
        </div>
      </header>

      @if (semDoisFatores()) {
        <p class="an-alert an-alert-warning">
          {{ 'inicio.protejaConta' | transloco }}
          <a routerLink="/minha-conta">{{ 'inicio.ativarAgora' | transloco }}</a>
        </p>
      }

      @if (carregado()) {
        @if (vazio()) {
          <div class="an-card stack" data-tour="hoje-comece">
            <div class="empty-state">
              <span class="empty-state__icon"><app-icon name="stars" [size]="28" /></span>
              <h3>{{ 'hoje.boasVindasTitulo' | transloco }}</h3>
              <p>{{ 'hoje.boasVindasTexto' | transloco }}</p>
            </div>
            @if (onboarding(); as o) {
              <app-onboarding-steps [passos]="o.passos" />
            }
          </div>
        } @else {
          @if (mostrarChecklist(); as o) {
            <div class="an-card stack" data-onboarding>
              <div class="an-card-head">
                <h2>{{ 'onboarding.titulo' | transloco }}
                  <span class="text-sm text-muted">· {{ 'onboarding.progresso' | transloco: { feitos: feitos() } }}</span></h2>
                <button type="button" class="an-btn an-btn-sm an-btn-ghost" (click)="dispensar()">{{ 'onboarding.dispensar' | transloco }}</button>
              </div>
              <app-onboarding-steps [passos]="o.passos" />
            </div>
          }
          <div class="stat-grid" data-tour="hoje-numeros">
            <a class="an-card an-stat an-stat-warning" routerLink="/solicitacoes">
              <span class="an-stat-top">
                <span class="an-stat-label">{{ 'hoje.venceHoje' | transloco }}</span>
                <span class="an-stat-icon"><app-icon name="schedule" [size]="18" /></span>
              </span>
              <span class="an-stat-value">{{ contagem().venceHoje }}</span>
            </a>
            <a class="an-card an-stat " [class.an-stat-danger]="contagem().atrasadas > 0" routerLink="/solicitacoes">
              <span class="an-stat-top">
                <span class="an-stat-label">{{ 'hoje.atrasadas' | transloco }}</span>
                <span class="an-stat-icon"><app-icon name="warning" [size]="18" /></span>
              </span>
              <span class="an-stat-value">{{ contagem().atrasadas }}</span>
            </a>
            <a class="an-card an-stat an-stat-info" routerLink="/solicitacoes">
              <span class="an-stat-top">
                <span class="an-stat-label">{{ 'hoje.paraRevisar' | transloco }}</span>
                <span class="an-stat-icon"><app-icon name="check_circle" [size]="18" /></span>
              </span>
              <span class="an-stat-value">{{ contagem().paraRevisar }}</span>
            </a>
            <a class="an-card an-stat " routerLink="/solicitacoes">
              <span class="an-stat-top">
                <span class="an-stat-label">{{ 'hoje.emAndamento' | transloco }}</span>
                <span class="an-stat-icon"><app-icon name="send" [size]="18" /></span>
              </span>
              <span class="an-stat-value">{{ contagem().emAndamento }}</span>
            </a>
            @if (contagem().paradas > 0) {
              <a class="an-card an-stat " routerLink="/solicitacoes" [queryParams]="{ situacao: 'PARADAS' }" data-paradas>
                <span class="an-stat-top">
                  <span class="an-stat-label">{{ 'hoje.paradas' | transloco }}</span>
                  <span class="an-stat-icon"><app-icon name="schedule" [size]="18" /></span>
                </span>
                <span class="an-stat-value">{{ contagem().paradas }}</span>
                <span class="text-sm text-muted">{{ 'hoje.paradasDica' | transloco }}</span>
              </a>
            }
          </div>

          <div class="an-card an-card-flush" data-tour="hoje-pendencias">
            <div class="an-card-head">
              <h2>{{ 'hoje.precisaDeVoce' | transloco }}</h2>
              <a routerLink="/solicitacoes" class="row__action">{{ 'hoje.verTodas' | transloco }}
                <app-icon name="chevron_right" [size]="16" /></a>
            </div>
            @if (pendencias().length === 0) {
              <div class="empty-state">
                <span class="empty-state__icon"><app-icon name="check_circle" [size]="28" /></span>
                <h3>{{ 'hoje.tudoEmDia' | transloco }}</h3>
                <p>{{ 'hoje.tudoEmDiaTexto' | transloco }}</p>
              </div>
            } @else {
              <ul class="rows">
                @for (p of pendencias(); track p.id) {
                  <li>
                    <a class="row" [routerLink]="['/solicitacoes', p.id]">
                      <span class="avatar" aria-hidden="true">{{ iniciais(p.clienteNome) }}</span>
                      <span class="row__main">
                        <span class="row__title">{{ p.clienteNome }}</span>
                        <span class="row__sub">{{ p.titulo }}</span>
                      </span>
                      <span [class]="'an-badge an-badge-dotted ' + classe(p)">{{ rotulo(p) }}</span>
                      <span class="row__action">
                        {{ (p.urgencia === 'REVISAR' ? 'hoje.revisar' : 'hoje.abrir') | transloco }}
                        <app-icon name="chevron_right" [size]="16" />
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
  private readonly onboardingApi = inject(OnboardingApi);
  private readonly noticesApi = inject(NoticePreferencesApi);
  private readonly i18n = inject(TranslocoService);

  protected readonly semDoisFatores = signal(false);
  /** Os passos dependem do que a tela mostra: conta nova (boas-vindas) ou com movimento (números e pendências), com ou sem checklist. */
  protected readonly passosTour = computed<PassoDoTour[]>(() => {
    const celular = typeof matchMedia === 'function' && matchMedia(CELULAR).matches;
    const conteudo = this.vazio() ? [PASSO_COMECE] : [...(this.mostrarChecklist() ? [PASSO_CHECKLIST] : []), PASSO_NUMEROS, PASSO_PENDENCIAS];
    return [PASSO_NOVA, ...(celular ? [] : [PASSO_MENU]), ...conteudo, PASSO_AJUDA];
  });
  protected readonly carregado = signal(false);
  protected readonly hoje = signal<Hoje | null>(null);
  protected readonly totalClientes = signal(0);
  protected readonly onboarding = signal<Onboarding | null>(null);
  private readonly dispensado = signal(HomePage.lerDispensado());
  private readonly avisos = signal<PreferenciasAvisos | null>(null);
  protected readonly feitos = computed(() => this.onboarding()?.passos.filter((p) => p.feito).length ?? 0);
  /** O checklist aparece enquanto faltar passo e a pessoa não o dispensou (a preferência fica na conta, não no navegador). */
  protected readonly mostrarChecklist = computed(() => {
    const o = this.onboarding();
    return o && !o.completo && !this.dispensado() ? o : null;
  });
  protected readonly dataExtenso = HomePage.extenso(new Date());

  protected readonly primeiroNome = computed(() => (this.auth.usuario()?.nome ?? '').split(' ')[0]);
  protected readonly vazio = computed(() => this.totalClientes() === 0 && (this.hoje()?.totalSolicitacoes ?? 0) === 0);
  protected readonly contagem = computed(
    () => this.hoje()?.contagem ?? { venceHoje: 0, atrasadas: 0, paraRevisar: 0, emAndamento: 0, paradas: 0 },
  );
  protected readonly pendencias = computed(() => this.hoje()?.precisaDeVoce ?? []);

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
      const [hoje, clientes, onboarding, avisos] = await Promise.all([
        this.requests.today(),
        this.clients.list({ tamanho: 1 }),
        // O checklist é só um guia: se a consulta falhar, o painel segue sem ele.
        this.onboardingApi.get().catch(() => null),
        this.noticesApi.get().catch(() => null),
      ]);
      this.hoje.set(hoje);
      this.totalClientes.set(clientes.total);
      this.onboarding.set(onboarding);
      this.avisos.set(avisos);
      if (avisos?.checklistDispensado) {
        this.dispensado.set(true);
      } else if (avisos && this.dispensado()) {
        void this.guardarDispensado(avisos); // quem dispensou antes, só neste navegador, passa a valer na conta
      }
    } catch {
      // Sem dados o painel mostra o estado inicial; as outras telas mostram o erro de verdade.
    } finally {
      this.carregado.set(true);
    }
  }

  private static lerDispensado(): boolean {
    try {
      return localStorage.getItem('temandei.onboarding.dispensado') === '1';
    } catch {
      return false;
    }
  }

  protected dispensar(): void {
    this.dispensado.set(true);
    try {
      localStorage.setItem('temandei.onboarding.dispensado', '1');
    } catch {
      // Sem armazenamento, o checklist só volta na próxima visita.
    }
    const avisos = this.avisos();
    if (avisos) {
      void this.guardarDispensado(avisos);
    }
  }

  /** Grava na conta (sem mexer nas outras preferências: elas vão como estão). Se falhar, vale ao menos neste navegador. */
  private async guardarDispensado(avisos: PreferenciasAvisos): Promise<void> {
    try {
      this.avisos.set(await this.noticesApi.save({ ...avisos, checklistDispensado: true }));
    } catch {
      // o checklist já sumiu da tela; só não ficou gravado na conta
    }
  }

  protected iniciais(nome: string): string {
    return iniciais(nome);
  }

  protected classe(p: ItemHoje): string {
    switch (p.urgencia) {
      case 'ATRASADA':
        return 'an-badge-danger';
      case 'REVISAR':
        return 'an-badge-info';
      default:
        return 'an-badge-warning';
    }
  }

  protected rotulo(p: ItemHoje): string {
    const t = (chave: string, params?: Record<string, unknown>) => this.i18n.translate(chave, params);
    const params = { feitos: p.obrigatoriosConcluidos, total: p.obrigatoriosTotal };
    switch (p.urgencia) {
      case 'ATRASADA':
        return t(-p.dias === 1 ? 'hoje.atrasada1' : 'hoje.atrasadaN', { dias: -p.dias });
      case 'REVISAR':
        return t('hoje.completaRevisar');
      case 'HOJE':
        return t('hoje.venceHojeRotulo', params);
      default:
        return t(p.dias === 1 ? 'hoje.venceEm1' : 'hoje.venceEmN', { ...params, dias: p.dias });
    }
  }
}
