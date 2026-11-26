import { CurrencyPipe, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { Assinatura, BillingApi, Medidor, Plano } from '../core/api';
import { AuthService } from '../core/auth.service';
import { CONTATO_EMAIL, contatoLink } from '../core/contato';
import { Dialog } from '../shared/dialog';
import { PassoDoTour } from '../shared/tour';
import { TourAjuda } from '../shared/tour-ajuda';

/**
 * Passo a passo da Assinatura (abre sozinho no primeiro acesso e pelo botão de ajuda). O cartão de pagamento só existe para
 * administradores e só quando o pagamento está disponível no ambiente: sem ele, o passo sai da lista.
 */
const PASSOS_TOUR: PassoDoTour[] = [
  { alvo: '[data-tour="assinatura-uso"]', titulo: 'tour.assinatura.uso.titulo', texto: 'tour.assinatura.uso.texto' },
  { alvo: '[data-tour="assinatura-situacao"]', titulo: 'tour.assinatura.situacao.titulo', texto: 'tour.assinatura.situacao.texto' },
  { alvo: '[data-tour="assinatura-pagamento"]', titulo: 'tour.assinatura.pagamento.titulo', texto: 'tour.assinatura.pagamento.texto' },
  { alvo: '[data-tour="assinatura-planos"]', titulo: 'tour.assinatura.planos.titulo', texto: 'tour.assinatura.planos.texto' },
  { alvo: '[data-tour="assinatura-historico"]', titulo: 'tour.assinatura.historico.titulo', texto: 'tour.assinatura.historico.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

/** Qual medidor, para escolher o texto e a cor. */
type Recurso = 'clientes' | 'usuarios' | 'armazenamento';

/**
 * Assinatura do escritório: situação (teste grátis, ativa, atrasada, cancelada), uso do plano ("112 de 150"), pagamento pelo Asaas
 * (CPF/CNPJ, assinar, abrir a fatura, "já paguei"), troca de plano e histórico. O uso vem primeiro, em três blocos lado a lado. Todos consultam; só administradores cuidam do pagamento.
 */
@Component({
  selector: 'app-subscription-page',
  imports: [RouterLink, ReactiveFormsModule, TranslocoPipe, DatePipe, CurrencyPipe, TourAjuda, Dialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header page-header--split">
        <div class="page-header__text">
          <h1>{{ 'assinatura.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'assinatura.subtitulo' | transloco }}</p>
        </div>
        <app-tour-ajuda tourId="assinatura" [passos]="passosTour()" [pronto]="a() !== null" />
      </header>

      <div id="assinatura-mensagem" class="stack">
        @if (erro()) {
          <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
        }
        @if (sucesso()) {
          <p class="an-alert an-alert-success" role="status">{{ sucesso() }}</p>
        }
      </div>

      @if (a(); as s) {
        @if (s.desconto; as d) {
          <div class="an-alert" [class.an-alert-info]="d.vigente" [class.an-alert-warning]="!d.vigente" role="status" data-desconto>
            <span>
              <strong>{{ 'assinatura.desconto.titulo' | transloco: { percentual: d.percentual } }}</strong>
              @if (!d.vigente && d.ate) {
                {{ 'assinatura.desconto.acabou' | transloco: { data: (d.ate | date: 'dd/MM/yyyy') } }}
              } @else if (d.ate) {
                {{ 'assinatura.desconto.vigenteAte' | transloco: { percentual: d.percentual, data: (d.ate | date: 'dd/MM/yyyy') } }}
              } @else {
                {{ 'assinatura.desconto.aindaNaoComecou' | transloco: { percentual: d.percentual, meses: d.meses } }}
              }
            </span>
          </div>
        }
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
              @if (s.temGateway) {
                <span><strong>{{ 'assinatura.atrasadaTitulo' | transloco }}</strong> {{ 'assinatura.atrasadaTexto' | transloco }}</span>
              } @else {
                <span><strong>{{ 'assinatura.atrasadaSemAssinaturaTitulo' | transloco }}</strong> {{ 'assinatura.atrasadaSemAssinaturaTexto' | transloco }}</span>
              }
            </div>
          }
          @case ('CANCELADA') {
            <div class="an-alert an-alert-danger" role="alert">
              <span><strong>{{ 'assinatura.canceladaTitulo' | transloco }}</strong> {{ 'assinatura.canceladaTexto' | transloco }}</span>
            </div>
          }
        }

        <div class="an-card stack usage-card" data-uso data-tour="assinatura-uso">
          <div class="card-title">
            <h2>{{ 'assinatura.uso' | transloco }}</h2>
            <span class="text-muted">{{ 'assinatura.usoMes' | transloco: { mes: mes(s.uso.competencia) } }}</span>
          </div>
          <div class="usage-grid">
            @for (r of recursosComLimite(); track r) {
              <div class="usage usage--tile" [class.usage--warn]="medidor(r).nivel === 'AVISO'" [class.usage--limit]="medidor(r).nivel === 'NO_LIMITE' || medidor(r).nivel === 'ACIMA'">
                <div class="usage__head">
                  <span class="usage__label">{{ 'assinatura.recurso.' + r | transloco }}</span>
                  <span class="usage__value">{{ valor(r) }}</span>
                </div>
                <div class="an-progress-track" role="progressbar" [attr.aria-label]="'assinatura.recurso.' + r | transloco"
                     aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="min100(medidor(r).percentual)">
                  <div class="an-progress-fill" [style.width.%]="min100(medidor(r).percentual)"></div>
                </div>
                @if (medidor(r).nivel !== 'OK') {
                  <span class="text-sm usage__note">{{ (r === 'armazenamento' ? 'assinatura.nivelArmazenamento.' : 'assinatura.nivel.') + medidor(r).nivel | transloco }}</span>
                }
              </div>
            }
          </div>
          <p class="text-sm text-muted">{{ 'assinatura.usoDica' | transloco }}</p>
        </div>

        <div class="cards-grid">
          <div class="an-card stack" data-tour="assinatura-situacao">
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
              · {{ preco(s.plano) / 100 | currency: 'BRL' }}{{ 'assinatura.porMes' | transloco }}
              @if (s.plano.precoComDescontoCentavos !== null) {
                <span class="text-muted text-sm">({{ 'assinatura.desconto.tabela' | transloco: { preco: moeda(s.plano.precoCentavos) } }})</span>
              }
            </p>
            @if (s.status === 'ATIVA' && s.proximoVencimento) {
              <p class="text-muted">{{ 'assinatura.proximoVencimento' | transloco: { data: (s.proximoVencimento | date: 'dd/MM/yyyy') } }}</p>
            }
            @if (admin() && s.status !== 'CANCELADA') {
              <div class="card-note">
                <p class="text-sm text-muted">{{ 'assinatura.cancelarTexto' | transloco }}</p>
                <div class="actions">
                  <a class="an-btn an-btn-sm an-btn-secondary" routerLink="/configuracoes">{{ 'assinatura.cancelarTitulo' | transloco }}</a>
                </div>
              </div>
            }
          </div>

          @if (admin()) {
            @if (!s.pagamentoDisponivel) {
              <div class="an-card stack" data-pagamento="indisponivel">
                <div class="card-title"><h2>{{ 'assinatura.pagamento.titulo' | transloco }}</h2></div>
                <p class="an-alert an-alert-info">{{ 'assinatura.pagamento.indisponivel' | transloco }}</p>
              </div>
            } @else if (s.temGateway && s.status !== 'CANCELADA') {
              <div class="an-card stack" data-pagamento="fatura" data-tour="assinatura-pagamento">
                <div class="card-title"><h2>{{ 'assinatura.pagamento.titulo' | transloco }}</h2></div>
                <p class="text-muted">{{ 'assinatura.pagamento.faturaTexto' | transloco }}</p>
                <div class="actions">
                  <button class="an-btn an-btn-md" [class.an-btn-primary]="s.status === 'ATRASADA'" [class.an-btn-secondary]="s.status !== 'ATRASADA'"
                          type="button" id="abrir-fatura" [disabled]="ocupado()" (click)="abrirFatura()">{{ 'assinatura.pagamento.abrirFatura' | transloco }}</button>
                  <button class="an-btn an-btn-md an-btn-secondary" type="button" id="ja-paguei" [disabled]="ocupado()" (click)="atualizar()">{{ 'assinatura.pagamento.jaPaguei' | transloco }}</button>
                </div>
              </div>
            } @else {
              <div class="an-card stack" data-pagamento="dados" data-tour="assinatura-pagamento">
                <div class="card-title"><h2>{{ 'assinatura.pagamento.titulo' | transloco }}</h2></div>
                <form class="stack" [formGroup]="dadosForm" (ngSubmit)="salvarDocumento()" novalidate>
                  <div class="an-field">
                    <label class="an-field-label" for="documento">{{ 'assinatura.pagamento.documento' | transloco }}</label>
                    <span class="an-field-hint">{{ 'assinatura.pagamento.documentoDica' | transloco }}</span>
                    <input id="documento" class="an-input" type="text" formControlName="documento" autocomplete="off" autocapitalize="characters"
                           spellcheck="false" maxlength="30" />
                  </div>
                  <div class="actions">
                    <button class="an-btn an-btn-md an-btn-secondary" type="submit" [disabled]="ocupado() || !documento.value.trim()">{{ 'assinatura.pagamento.salvar' | transloco }}</button>
                  </div>
                </form>
                @if (s.status === 'CANCELADA') {
                  <p class="text-muted">{{ 'assinatura.pagamento.depoisEscolha' | transloco }}</p>
                } @else if (s.documentoCobranca) {
                  <p class="text-muted">
                    @if (s.status === 'TRIAL' && s.trialAte) {
                      {{ 'assinatura.pagamento.assinarTextoTeste' | transloco: { data: (s.trialAte | date: 'dd/MM/yyyy') } }}
                    } @else {
                      {{ 'assinatura.pagamento.assinarTextoAgora' | transloco }}
                    }
                  </p>
                  <div class="actions">
                    <button class="an-btn an-btn-md an-btn-primary" type="button" id="assinar" [disabled]="ocupado()" (click)="assinar(s)">
                      {{ 'assinatura.pagamento.assinarPlano' | transloco: { plano: s.plano.nome } }}
                    </button>
                  </div>
                }
              </div>
            }
          }
        </div>

        <div class="an-card stack" data-tour="assinatura-planos">
          <h2>{{ (s.status === 'CANCELADA' ? 'assinatura.assinarDeNovo' : 'assinatura.planos') | transloco }}</h2>
          <div class="plans">
            @for (p of s.planos; track p.codigo) {
              <div class="plan" [class.plan--current]="p.codigo === s.plano.codigo && s.status !== 'CANCELADA'">
                <h3>{{ p.nome }}</h3>
                <p class="plan__price">
                  @if (p.precoComDescontoCentavos !== null) {
                    <s class="plan__old text-muted" data-preco-tabela>{{ p.precoCentavos / 100 | currency: 'BRL' }}</s>
                    <span data-preco-final>{{ p.precoComDescontoCentavos / 100 | currency: 'BRL' }}</span>
                  } @else {
                    <span data-preco-final>{{ p.precoCentavos / 100 | currency: 'BRL' }}</span>
                  }<span class="text-muted">{{ 'assinatura.porMes' | transloco }}</span>
                </p>
                @if (p.precoComDescontoCentavos !== null) {
                  <p class="plan__tag text-muted">{{ 'assinatura.desconto.rotuloPlano' | transloco }}</p>
                }
                <ul class="plan__list">
                  <li>{{ 'assinatura.limiteClientes' | transloco: { n: p.clientesAtivos } }}</li>
                  @if (p.usuarios != null && p.armazenamentoMb != null) {
                    <li>{{ 'assinatura.limiteUsuarios' | transloco: { n: p.usuarios } }}</li>
                    <li>{{ 'assinatura.limiteArmazenamento' | transloco: { n: gb(p) } }}</li>
                  }
                </ul>
                @if (admin()) {
                  @if (s.status === 'CANCELADA') {
                    <button class="an-btn an-btn-md an-btn-primary" type="button" [disabled]="ocupado()" (click)="assinarDeNovo(p)">{{ 'assinatura.assinar' | transloco }}</button>
                  } @else if (p.codigo === s.plano.codigo) {
                    <span class="an-badge an-badge-dotted an-badge-success">{{ 'assinatura.atual' | transloco }}</span>
                  } @else {
                    <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="ocupado()" (click)="pedirTroca(p)">{{ 'assinatura.escolher' | transloco }}</button>
                  }
                }
              </div>
            }
          </div>
          @if (!admin()) {
            <p class="text-sm text-muted">{{ 'assinatura.soAdmin' | transloco }}</p>
          }
          <p class="text-sm text-muted" data-contato>{{ 'assinatura.duvidas' | transloco }} <a [href]="contatoHref()">{{ contatoEmail }}</a>.</p>
        </div>

        @if (pendente(); as alvo) {
          <app-dialog [title]="'assinatura.troca.titulo' | transloco: { plano: alvo.nome }" (closed)="pendente.set(null)">
            <p data-troca-texto>
              {{ (s.temGateway ? 'assinatura.troca.comAssinatura' : 'assinatura.troca.semAssinatura') | transloco: { preco: moeda(preco(alvo)) } }}
            </p>
            @if (alvo.precoComDescontoCentavos !== null && s.desconto) {
              <p class="text-sm text-muted" data-troca-desconto>
                {{ 'assinatura.troca.comDesconto' | transloco: { percentual: s.desconto.percentual, tabela: moeda(alvo.precoCentavos) } }}
              </p>
            }
            <div dialogActions>
              <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="pendente.set(null)">{{ 'comum.cancelar' | transloco }}</button>
              <span class="dlg__spacer"></span>
              <button class="an-btn an-btn-md an-btn-primary" type="button" id="confirmar-troca" (click)="confirmarTroca(alvo)">
                {{ 'assinatura.troca.confirmar' | transloco: { plano: alvo.nome } }}
              </button>
            </div>
          </app-dialog>
        }

        <div class="an-card stack" data-tour="assinatura-historico">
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
      } @else if (!erro()) {
        <div class="skeleton" style="height: 220px"></div>
      }
    </section>
  `,
})
export class SubscriptionPage implements OnInit {
  private readonly api = inject(BillingApi);
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(TranslocoService);
  protected readonly contatoEmail = CONTATO_EMAIL;

  protected contatoHref(): string {
    return contatoLink(this.i18n.translate('contato.assunto'));
  }

  /** Os medidores que existem: usuários e armazenamento só aparecem quando os planos limitam isso (ADR 0040). */
  protected recursosComLimite(): Recurso[] {
    const uso = this.a()?.uso;
    return (['clientes', 'usuarios', 'armazenamento'] as Recurso[]).filter((r) => uso?.[r] != null);
  }
  protected readonly a = signal<Assinatura | null>(null);
  protected readonly erro = signal('');
  protected readonly sucesso = signal('');
  protected readonly ocupado = signal(false);
  /** O plano que a pessoa clicou e ainda não confirmou. */
  protected readonly pendente = signal<Plano | null>(null);
  protected readonly documento = new FormControl('', { nonNullable: true });
  protected readonly dadosForm = new FormGroup({ documento: this.documento });
  protected readonly admin = computed(() => this.auth.usuario()?.papel === 'ADMIN');
  protected readonly passosTour = computed(() =>
    PASSOS_TOUR.filter((p) => !p.alvo?.includes('assinatura-pagamento') || (this.admin() && !!this.a()?.pagamentoDisponivel)),
  );

  async ngOnInit(): Promise<void> {
    try {
      this.mostrar(await this.api.get());
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }

  /** Guarda a assinatura recebida e deixa o campo do CPF/CNPJ igual ao que está salvo. */
  private mostrar(a: Assinatura): void {
    this.a.set(a);
    this.documento.setValue(a.documentoCobranca ?? '');
  }

  protected medidor(r: Recurso): Medidor {
    return this.a()!.uso[r]!;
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
    return Math.round(((plano.armazenamentoMb ?? 0) / 1024) * 10) / 10;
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

  protected async salvarDocumento(): Promise<void> {
    await this.executar(async () => {
      this.mostrar(await this.api.saveBillingData(this.documento.value.trim()));
      this.sucesso.set(this.i18n.translate('assinatura.pagamento.salvo'));
    });
  }

  protected async assinar(s: Assinatura): Promise<void> {
    await this.executar(async () => {
      this.mostrar(await this.api.subscribe(s.plano.codigo));
      this.sucesso.set(this.i18n.translate('assinatura.pagamento.assinaturaCriada'));
    });
  }

  /** Abre a fatura em outra aba. A aba abre já no clique (senão o navegador bloqueia) e recebe o endereço quando o Asaas responde. */
  protected async abrirFatura(): Promise<void> {
    const aba = window.open('', '_blank');
    if (aba) {
      aba.opener = null;
    }
    await this.executar(async () => {
      try {
        const { url } = await this.api.invoiceUrl();
        if (aba) {
          aba.location.href = url;
        } else {
          window.location.href = url;
        }
      } catch (error) {
        aba?.close();
        throw error;
      }
    });
  }

  protected async atualizar(): Promise<void> {
    await this.executar(async () => {
      this.mostrar(await this.api.refresh());
      this.sucesso.set(this.i18n.translate('assinatura.pagamento.atualizado'));
    });
  }

  /** O que o escritório paga por este plano: o preço com desconto de fundador, se houver, senão o da tabela. */
  protected preco(plano: Plano): number {
    return plano.precoComDescontoCentavos ?? plano.precoCentavos;
  }

  protected moeda(centavos: number): string {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(centavos / 100);
  }

  /** "Escolher" não troca na hora: abre a confirmação com o valor que passa a valer. */
  protected pedirTroca(plano: Plano): void {
    this.pendente.set(plano);
  }

  protected async confirmarTroca(plano: Plano): Promise<void> {
    this.pendente.set(null);
    await this.trocar(plano);
  }

  protected async trocar(plano: Plano): Promise<void> {
    await this.executar(async () => {
      this.mostrar(await this.api.changePlan(plano.codigo));
      this.sucesso.set(this.i18n.translate('assinatura.planoTrocado', { plano: plano.nome }));
    });
    this.irParaMensagem();
  }

  /** Os cartões de plano ficam no fim da página e o aviso no topo: depois de trocar, leva o aviso para a vista. */
  private irParaMensagem(): void {
    setTimeout(() => document.getElementById('assinatura-mensagem')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
  }

  protected async assinarDeNovo(plano: Plano): Promise<void> {
    await this.executar(async () => {
      this.mostrar(await this.api.resubscribe(plano.codigo));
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
