import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { Cliente, ClienteResumo, ClientsApi, ItemModelo, Modelo, ModeloResumo, RequestsApi, SolicitacaoComLink, TemplatesApi } from '../core/api';
import { Combobox, OpcaoCombo } from '../shared/combobox';
import { ModelCombobox } from '../shared/model-combobox';
import { formatarTelefone } from '../shared/phone';
import { PassoDoTour } from '../shared/tour';
import { TourAjuda } from '../shared/tour-ajuda';

/** Passo a passo da nova solicitação (abre sozinho no primeiro acesso e pelo botão de ajuda). */
const PASSOS_TOUR: PassoDoTour[] = [
  { alvo: '[data-tour="solic-cliente"]', titulo: 'tour.solicitacaoNova.cliente.titulo', texto: 'tour.solicitacaoNova.cliente.texto' },
  { alvo: '[data-tour="solic-modelo"]', titulo: 'tour.solicitacaoNova.modelo.titulo', texto: 'tour.solicitacaoNova.modelo.texto' },
  { alvo: '[data-tour="solic-titulo-prazo"]', titulo: 'tour.solicitacaoNova.tituloPrazo.titulo', texto: 'tour.solicitacaoNova.tituloPrazo.texto' },
  { alvo: '[data-tour="solic-lembretes"]', titulo: 'tour.solicitacaoNova.lembretes.titulo', texto: 'tour.solicitacaoNova.lembretes.texto' },
  { alvo: '[data-tour="solic-resumo"]', titulo: 'tour.solicitacaoNova.resumo.titulo', texto: 'tour.solicitacaoNova.resumo.texto' },
  { alvo: '[data-tour="solic-criar"]', titulo: 'tour.solicitacaoNova.criar.titulo', texto: 'tour.solicitacaoNova.criar.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

type EnvioDoLink = 'agora' | 'agendado' | 'semEmail' | 'pausado' | 'manual';

/** Nova solicitação: cliente, contato, modelo e prazo. Ao criar, mostra o link para copiar ou mandar pelo WhatsApp. */
@Component({
  selector: 'app-request-new-page',
  imports: [RouterLink, TranslocoPipe, Icon, Combobox, ModelCombobox, TourAjuda],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <h1>{{ 'solicitacaoNova.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'solicitacaoNova.subtitulo' | transloco }}</p>
        </div>
        @if (!criada()) {
          <app-tour-ajuda tourId="solicitacao-nova" [passos]="passosTour" />
        }
      </header>

      @if (criada(); as resultado) {
        <div class="an-card stack narrow">
          <div class="done-banner" role="status">
            <app-icon name="check_circle" [size]="24" />
            <div>
              <strong>{{ 'solicitacaoNova.criada' | transloco }}</strong>
              <span [attr.data-envio]="envio().tipo">{{ envio().texto }}</span>
            </div>
          </div>
          <div class="stack-sm">
            <span class="an-field-label">{{ 'solicitacaoNova.linkDoCliente' | transloco }}</span>
            <div class="copy-box">
              <code>{{ resultado.link }}</code>
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" (click)="copiar(resultado.link)">
                <app-icon [name]="copiado() ? 'check' : 'content_copy'" [size]="15" />{{ (copiado() ? 'comum.copiado' : 'comum.copiar') | transloco }}
              </button>
            </div>
            <p class="text-sm text-muted">{{ 'solicitacaoNova.linkAviso' | transloco }}</p>
          </div>
          <div class="actions">
            @if (linkWhatsapp(); as url) {
              <a class="an-btn an-btn-md an-btn-primary" [href]="url" target="_blank" rel="noopener"><app-icon name="chat" />{{ (envio().porEmail ? 'solicitacaoNova.whatsappTambem' : 'solicitacaoNova.whatsapp') | transloco }}</a>
            }
            <a class="an-btn an-btn-md an-btn-secondary" [routerLink]="['/solicitacoes', resultado.solicitacao.id]">
              <app-icon name="visibility" />{{ 'solicitacaoNova.verSolicitacao' | transloco }}
            </a>
            <button class="an-btn an-btn-md an-btn-ghost" type="button" (click)="outra()">{{ 'solicitacaoNova.criarOutra' | transloco }}</button>
          </div>
          @if (linkWhatsapp()) {
            <p class="text-sm text-muted" data-whatsapp-em-breve>{{ 'comum.whatsappEmBreve' | transloco }}</p>
          }
        </div>
      } @else {
        <div class="split">
        <form class="an-card stack" (submit)="$event.preventDefault(); criar()">
          @if (erro()) {
            <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
          }

          <div class="an-field" data-tour="solic-cliente">
            <label class="an-field-label" for="cliente">{{ 'solicitacaoNova.cliente' | transloco }}</label>
            <app-combobox
              inputId="cliente"
              [rotuloAria]="'solicitacaoNova.cliente' | transloco"
              [placeholder]="'solicitacaoNova.buscarCliente' | transloco"
              [vazio]="'solicitacaoNova.nenhumCliente' | transloco"
              [opcoes]="opcoesCliente()"
              [selecionadoId]="clienteId()"
              [selecionadoRotulo]="nomeEscolhido()"
              (buscar)="aoDigitar($event)"
              (escolher)="escolherCliente($event)"
              (limpar)="limparCliente()"
            />
          </div>

          @if (cliente(); as c) {
            <div class="an-field">
              <label class="an-field-label" for="contato">{{ 'solicitacaoNova.contato' | transloco }}</label>
              @if (c.contatos.length === 0) {
                <p class="an-alert an-alert-warning">
                  {{ 'solicitacaoNova.semContato' | transloco }}
                  <a [routerLink]="['/clientes', c.id]">{{ 'solicitacaoNova.adicionarContato' | transloco }}</a>
                </p>
              } @else {
                <select id="contato" class="an-input" (change)="contatoId.set($any($event.target).value)">
                  @for (ct of c.contatos; track ct.id) {
                    <option [value]="ct.id" [selected]="contatoId() === ct.id">
                      {{ ct.nome }} · {{ ct.email || telefone(ct.telefone) }}
                    </option>
                  }
                </select>
              }
            </div>
          }

          <div class="an-field" data-tour="solic-modelo">
            <label class="an-field-label" for="modelo">{{ 'solicitacaoNova.modelo' | transloco }}</label>
            <app-model-combobox
              inputId="modelo"
              [rotuloAria]="'solicitacaoNova.modelo' | transloco"
              [placeholder]="'solicitacaoNova.escolhaModelo' | transloco"
              [proprios]="proprios()"
              [biblioteca]="biblioteca()"
              [selecionadoId]="modeloId()"
              (escolher)="escolherModelo($event)"
              (limpar)="escolherModelo('')"
            />
            @if (modelo(); as m) {
              <span class="an-field-hint">{{ 'solicitacaoNova.prazoPadrao' | transloco: { dias: m.prazoPadraoDias } }}</span>
            }
          </div>

          @if (modeloItens().length > 0) {
            <fieldset class="an-field pick" aria-describedby="itens-dica">
              <legend class="an-field-label">{{ 'solicitacaoNova.itensDoModelo' | transloco }}</legend>
              <ul class="pick__list">
                @for (item of obrigatorios(); track item.id) {
                  <li class="pick__row pick__row--locked">
                    <span class="pick__title"><app-icon name="lock" [size]="16" />{{ item.titulo }}</span>
                    <span class="an-badge an-badge-neutral">{{ 'solicitacaoNova.obrigatorioTag' | transloco }}</span>
                  </li>
                }
                @for (item of opcionais(); track item.id) {
                  <li class="pick__row">
                    <label class="check--inline pick__title">
                      <input type="checkbox" [checked]="marcados().has(item.id!)" (change)="alternarOpcional(item.id!)" />
                      {{ item.titulo }}
                    </label>
                    <span class="an-badge an-badge-info">{{ 'solicitacaoNova.opcionalTag' | transloco }}</span>
                  </li>
                }
              </ul>
              @if (opcionais().length > 0) {
                <span class="actions">
                  <button type="button" class="an-btn an-btn-sm an-btn-ghost" (click)="marcarTodos(true)">{{ 'solicitacaoNova.marcarTodos' | transloco }}</button>
                  <button type="button" class="an-btn an-btn-sm an-btn-ghost" (click)="marcarTodos(false)">{{ 'solicitacaoNova.desmarcarTodos' | transloco }}</button>
                </span>
              }
              <span id="itens-dica" class="an-field-hint">{{ 'solicitacaoNova.itensDica' | transloco }}</span>
            </fieldset>
          }

          <div class="grid-2" data-tour="solic-titulo-prazo">
            <div class="an-field">
              <label class="an-field-label" for="titulo">{{ 'solicitacaoNova.tituloCampo' | transloco }}</label>
              <input id="titulo" class="an-input" maxlength="200" [value]="titulo()"
                     [placeholder]="'solicitacaoNova.tituloDica' | transloco" (input)="titulo.set($any($event.target).value)" />
            </div>
            <div class="an-field">
              <label class="an-field-label" for="prazo">{{ 'solicitacaoNova.prazo' | transloco }}</label>
              <input id="prazo" class="an-input" type="date" [min]="hoje" [value]="prazo()"
                     (input)="prazo.set($any($event.target).value)" />
            </div>
          </div>

          <div class="an-field" data-tour="solic-lembretes">
            <label class="check--inline">
              <input type="checkbox" [checked]="lembretes()" (change)="lembretes.set($any($event.target).checked)" />
              {{ 'solicitacaoNova.lembretes' | transloco }}
            </label>
            <span class="an-field-hint">{{ 'solicitacaoNova.lembretesDica' | transloco }}</span>
          </div>

          <div class="actions">
            <button class="an-btn an-btn-md an-btn-primary" type="submit" data-tour="solic-criar" [disabled]="!podeCriar() || salvando()">
              <app-icon name="send" />{{ (salvando() ? 'comum.salvando' : 'solicitacaoNova.criar') | transloco }}
            </button>
            <a class="an-btn an-btn-md an-btn-ghost" routerLink="/solicitacoes">{{ 'comum.cancelar' | transloco }}</a>
          </div>
        </form>

        <aside class="an-card stack summary-card" data-tour="solic-resumo" aria-label="{{ 'solicitacaoNova.resumo' | transloco }}">
          <h2>{{ 'solicitacaoNova.resumo' | transloco }}</h2>
          <dl class="summary-list">
            <div>
              <dt><app-icon name="work" [size]="16" />{{ 'solicitacaoNova.cliente' | transloco }}</dt>
              <dd>{{ clienteNome() || '—' }}</dd>
            </div>
            <div>
              <dt><app-icon name="person" [size]="16" />{{ 'solicitacaoNova.contato' | transloco }}</dt>
              <dd>{{ contatoNome() || '—' }}</dd>
            </div>
            <div>
              <dt><app-icon name="checklist" [size]="16" />{{ 'solicitacaoNova.modelo' | transloco }}</dt>
              <dd>
                @if (modelo(); as m) {
                  {{ m.nome }}<span class="text-sm text-muted"> · {{ 'solicitacaoNova.itensDias' | transloco: { itens: pedidos() ?? m.totalItens, dias: m.prazoPadraoDias } }}</span>
                } @else { — }
              </dd>
            </div>
          </dl>
          <p class="note note--muted">
            <app-icon name="lock" [size]="18" />
            <span>{{ 'solicitacaoNova.dicaLink' | transloco }}</span>
          </p>
        </aside>
        </div>
      }
    </section>
  `,
})
export class RequestNewPage implements OnInit {
  private readonly requests = inject(RequestsApi);
  private readonly clientsApi = inject(ClientsApi);
  private readonly templatesApi = inject(TemplatesApi);
  private readonly route = inject(ActivatedRoute);
  private readonly transloco = inject(TranslocoService);

  protected readonly passosTour = PASSOS_TOUR;
  protected readonly hoje = new Date().toLocaleDateString('sv-SE'); // AAAA-MM-DD no fuso local
  protected readonly busca = signal('');
  protected readonly clientes = signal<ClienteResumo[]>([]);
  protected readonly clienteId = signal('');
  protected readonly cliente = signal<Cliente | null>(null);
  protected readonly contatoId = signal('');
  protected readonly proprios = signal<ModeloResumo[]>([]);
  protected readonly biblioteca = signal<ModeloResumo[]>([]);
  protected readonly modeloId = signal('');
  /** Itens do modelo escolhido (para marcar quais opcionais entram) e os opcionais marcados. */
  protected readonly modeloItens = signal<ItemModelo[]>([]);
  protected readonly marcados = signal<Set<string>>(new Set());
  protected readonly titulo = signal('');
  protected readonly prazo = signal('');
  protected readonly lembretes = signal(true);
  protected readonly salvando = signal(false);
  protected readonly erro = signal('');
  protected readonly criada = signal<SolicitacaoComLink | null>(null);
  protected readonly copiado = signal(false);

  /** O nome que o campo mostra assim que a opção é escolhida (antes de o cadastro completo chegar do servidor). */
  protected readonly nomeEscolhido = signal('');
  protected readonly opcoesCliente = computed<OpcaoCombo[]>(() =>
    this.clientes().map((c) => ({
      id: c.id,
      rotulo: c.nome,
      apoio: c.contatoPrincipal ? `${c.contatoPrincipal.nome} · ${c.contatoPrincipal.email || formatarTelefone(c.contatoPrincipal.telefone)}` : null,
    })),
  );
  protected readonly clienteNome = computed(() => this.cliente()?.nome ?? '');
  protected readonly contatoNome = computed(() => this.cliente()?.contatos.find((c) => c.id === this.contatoId())?.nome ?? '');
  protected readonly modelo = computed(() =>
    [...this.proprios(), ...this.biblioteca()].find((m) => m.id === this.modeloId()) ?? null,
  );
  protected readonly obrigatorios = computed(() => this.modeloItens().filter((i) => i.obrigatorio));
  protected readonly opcionais = computed(() => this.modeloItens().filter((i) => !i.obrigatorio));
  /** Quantos itens vão ao cliente agora (obrigatórios + opcionais marcados); nulo enquanto o modelo não carregou. */
  protected readonly pedidos = computed(() =>
    this.modeloItens().length === 0 ? null : this.obrigatorios().length + this.marcados().size,
  );
  protected readonly podeCriar = computed(
    () => !!this.clienteId() && !!this.modeloId() && (this.cliente()?.contatos.length ?? 0) > 0,
  );
  protected readonly linkWhatsapp = computed(() => {
    const resultado = this.criada();
    const contato = this.cliente()?.contatos.find((c) => c.id === resultado?.solicitacao.contatoId);
    const digitos = contato?.telefone?.replace(/\D/g, '');
    if (!resultado || !contato || !digitos) {
      return null;
    }
    const texto = this.transloco.translate('solicitacaoNova.mensagemWhatsapp', {
      nome: contato.nome,
      titulo: resultado.solicitacao.titulo,
      link: resultado.link,
    });
    return `https://wa.me/${digitos}?text=${encodeURIComponent(texto)}`;
  });
  /**
   * O que a plataforma vai fazer com o link, para a tela não mandar o contador enviar à mão o que já sai sozinho: o primeiro
   * lembrete (INICIO + 0) leva o link por e-mail. Sai já, sai no próximo horário de envio ou não sai (sem e-mail, lembretes
   * desligados ou modelo sem esse passo), e então o contador manda pelo WhatsApp ou copiando o link.
   */
  protected readonly envio = computed<{ tipo: EnvioDoLink; texto: string; porEmail: boolean }>(() => {
    const resultado = this.criada();
    const contato = this.cliente()?.contatos.find((c) => c.id === resultado?.solicitacao.contatoId);
    const manual = (tipo: EnvioDoLink, chave: string) => ({ tipo, texto: this.transloco.translate(chave), porEmail: false });
    if (!resultado || !contato) {
      return manual('manual', 'solicitacaoNova.envio.manual');
    }
    if (!contato.email || contato.emailInvalido || contato.recusouMensagens) {
      return manual('semEmail', 'solicitacaoNova.envio.semEmail');
    }
    if (resultado.solicitacao.lembretesPausados) {
      return manual('pausado', 'solicitacaoNova.envio.pausado');
    }
    const primeiro = resultado.solicitacao.lembretes.find((l) => l.referencia === 'INICIO' && l.dias === 0 && l.status === 'PENDENTE');
    if (!primeiro) {
      return manual('manual', 'solicitacaoNova.envio.manual');
    }
    const quando = new Date(primeiro.programadoPara);
    // compara com a hora de criação que o servidor gravou, não com o relógio do navegador (que pode estar errado)
    if (quando.getTime() - new Date(resultado.solicitacao.criadoEm).getTime() <= 5 * 60_000) {
      return { tipo: 'agora', porEmail: true, texto: this.transloco.translate('solicitacaoNova.envio.agora', { nome: contato.nome, email: contato.email }) };
    }
    return {
      tipo: 'agendado',
      porEmail: true,
      texto: this.transloco.translate('solicitacaoNova.envio.agendado', {
        nome: contato.nome,
        quando: `${quando.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })} às ${quando.getHours()}h`,
      }),
    };
  });
  private timer: ReturnType<typeof setTimeout> | undefined;

  async ngOnInit(): Promise<void> {
    try {
      const [proprios, biblioteca] = await Promise.all([this.templatesApi.list(false), this.templatesApi.library()]);
      this.proprios.set(proprios);
      this.biblioteca.set(biblioteca);
      const preselecionado = this.route.snapshot.queryParamMap.get('cliente');
      if (preselecionado) {
        const cliente = await this.clientsApi.get(preselecionado);
        this.clientes.set([{ ...cliente, totalContatos: cliente.contatos.length, contatoPrincipal: null }]);
        this.aplicarCliente(cliente);
      } else {
        await this.buscarClientes();
      }
      // "Salvar e pedir agora" no editor de modelos chega aqui com o modelo já escolhido
      const modeloPronto = this.route.snapshot.queryParamMap.get('modelo');
      if (modeloPronto) {
        await this.escolherModelo(modeloPronto);
      }
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }

  protected telefone(valor: string | null): string {
    return formatarTelefone(valor);
  }

  protected aoDigitar(value: string): void {
    this.busca.set(value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.buscarClientes(), 300);
  }

  /** Mexer no texto depois de escolher desfaz a escolha: o campo nunca mostra um cliente e vale outro. */
  protected limparCliente(): void {
    this.clienteId.set('');
    this.cliente.set(null);
    this.contatoId.set('');
    this.nomeEscolhido.set('');
  }

  protected async escolherCliente(id: string): Promise<void> {
    if (!id) {
      this.limparCliente();
      return;
    }
    this.nomeEscolhido.set(this.clientes().find((c) => c.id === id)?.nome ?? '');
    this.clienteId.set(id);
    try {
      this.aplicarCliente(await this.clientsApi.get(id));
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }

  /** Escolhe o modelo, carrega os itens e deixa todos os opcionais marcados (o jeito de sempre: o contador desmarca o que não quer). */
  protected async escolherModelo(id: string): Promise<void> {
    this.modeloId.set(id);
    this.modeloItens.set([]);
    this.marcados.set(new Set());
    if (!id) {
      return;
    }
    try {
      const modelo: Modelo = await this.templatesApi.get(id);
      if (this.modeloId() === id) {
        this.modeloItens.set(modelo.itens);
        this.marcados.set(new Set(modelo.itens.filter((i) => !i.obrigatorio).map((i) => i.id!)));
      }
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }

  protected alternarOpcional(id: string): void {
    const novo = new Set(this.marcados());
    if (!novo.delete(id)) {
      novo.add(id);
    }
    this.marcados.set(novo);
  }

  protected marcarTodos(marcar: boolean): void {
    this.marcados.set(marcar ? new Set(this.opcionais().map((i) => i.id!)) : new Set());
  }

  protected async criar(): Promise<void> {
    if (!this.podeCriar()) {
      return;
    }
    this.salvando.set(true);
    this.erro.set('');
    try {
      this.criada.set(
        await this.requests.create({
          clienteId: this.clienteId(),
          contatoId: this.contatoId() || null,
          modeloId: this.modeloId(),
          titulo: this.titulo().trim() || null,
          prazo: this.prazo() || null,
          lembretesAutomaticos: this.lembretes(),
          // sem os itens carregados, o servidor pede todos os opcionais (o jeito de antes)
          opcionaisIncluidos: this.modeloItens().length > 0 ? [...this.marcados()] : undefined,
        }),
      );
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.salvando.set(false);
    }
  }

  protected async copiar(link: string): Promise<void> {
    await navigator.clipboard.writeText(link);
    this.copiado.set(true);
  }

  protected outra(): void {
    this.criada.set(null);
    this.copiado.set(false);
    this.modeloId.set('');
    this.modeloItens.set([]);
    this.marcados.set(new Set());
    this.titulo.set('');
    this.prazo.set('');
    this.lembretes.set(true);
  }

  private aplicarCliente(cliente: Cliente): void {
    this.nomeEscolhido.set(cliente.nome);
    this.clienteId.set(cliente.id);
    this.cliente.set(cliente);
    this.contatoId.set((cliente.contatos.find((c) => c.principal) ?? cliente.contatos[0])?.id ?? '');
  }

  private async buscarClientes(): Promise<void> {
    try {
      this.clientes.set((await this.clientsApi.list({ busca: this.busca(), tamanho: 50 })).itens);
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }
}
