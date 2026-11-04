import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiError } from '../core/api-error';
import { ClientsApi, ClienteResumo, Pagina, Situacao } from '../core/api';
import { iniciais } from '../shared/formato';
import { formatarTelefone } from '../shared/phone';
import { PassoDoTour } from '../shared/tour';
import { TourAjuda } from '../shared/tour-ajuda';

/** Passo a passo da lista de clientes (abre sozinho no primeiro acesso e pelo botão de ajuda). */
const PASSOS_TOUR: PassoDoTour[] = [
  { alvo: '[data-tour="clientes-novo"]', titulo: 'tour.clientesLista.novo.titulo', texto: 'tour.clientesLista.novo.texto' },
  { alvo: '[data-tour="clientes-importar"]', titulo: 'tour.clientesLista.importar.titulo', texto: 'tour.clientesLista.importar.texto' },
  { alvo: '[data-tour="clientes-filtros"]', titulo: 'tour.clientesLista.filtros.titulo', texto: 'tour.clientesLista.filtros.texto' },
  { alvo: '[data-tour="clientes-tabela"]', titulo: 'tour.clientesLista.tabela.titulo', texto: 'tour.clientesLista.tabela.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

@Component({
  selector: 'app-clients-list-page',
  imports: [RouterLink, TranslocoPipe, Icon, TourAjuda],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <h1>{{ 'clientes.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'clientes.subtitulo' | transloco }}</p>
        </div>
        <div class="actions">
          <a class="an-btn an-btn-md an-btn-secondary" routerLink="/clientes/importar" data-tour="clientes-importar"><app-icon name="upload_file" />{{ 'clientes.importar' | transloco }}</a>
          <a class="an-btn an-btn-md an-btn-primary" routerLink="/clientes/novo" data-tour="clientes-novo"><app-icon name="add" />{{ 'clientes.novo' | transloco }}</a>
          <app-tour-ajuda tourId="clientes-lista" [passos]="passosTour" [pronto]="!carregando()" />
        </div>
      </header>

      <div class="toolbar" data-tour="clientes-filtros">
        <div class="an-field an-field--grow">
          <label class="an-field-label" for="busca">{{ 'clientes.buscar' | transloco }}</label>
          <div class="an-input-wrap">
            <app-icon name="search" />
            <input id="busca" class="an-input" type="search" [value]="busca()"
                   [placeholder]="'clientes.buscarDica' | transloco" (input)="aoDigitar($any($event.target).value)" />
          </div>
        </div>
        <div class="an-field">
          <label class="an-field-label" for="etiqueta">{{ 'clientes.etiqueta' | transloco }}</label>
          <select id="etiqueta" class="an-input" (change)="aoMudarEtiqueta($any($event.target).value)">
            <option value="" [selected]="etiqueta() === ''">{{ 'clientes.todasEtiquetas' | transloco }}</option>
            @for (tag of etiquetas(); track tag) {
              <option [value]="tag" [selected]="etiqueta() === tag">{{ tag }}</option>
            }
          </select>
        </div>
        <div class="an-field">
          <label class="an-field-label" for="situacao">{{ 'clientes.situacao' | transloco }}</label>
          <select id="situacao" class="an-input" [value]="situacao()" (change)="aoMudarSituacao($any($event.target).value)">
            <option value="ATIVOS">{{ 'clientes.ativos' | transloco }}</option>
            <option value="ARQUIVADOS">{{ 'clientes.arquivados' | transloco }}</option>
            <option value="TODOS">{{ 'clientes.todos' | transloco }}</option>
          </select>
        </div>
      </div>

      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }

      <div class="an-card an-card-flush an-table-wrap" data-tour="clientes-tabela">
        @if (resultado(); as page) {
          @if (page.itens.length === 0) {
            <div class="empty-state">
              <span class="empty-state__icon"><app-icon [name]="temFiltro() ? 'search' : 'work'" [size]="28" /></span>
              <h3>{{ (temFiltro() ? 'clientes.nenhumEncontrado' : 'clientes.vazio') | transloco }}</h3>
              @if (!temFiltro()) {
                <a class="an-btn an-btn-md an-btn-primary" routerLink="/clientes/novo"><app-icon name="add" />{{ 'clientes.novo' | transloco }}</a>
              }
            </div>
          } @else {
            <table class="an-table an-table--stack">
              <thead>
                <tr>
                  <th>{{ 'clientes.colNome' | transloco }}</th>
                  <th>{{ 'clientes.colEtiquetas' | transloco }}</th>
                  <th>{{ 'clientes.colContato' | transloco }}</th>
                </tr>
              </thead>
              <tbody>
                @for (cliente of page.itens; track cliente.id) {
                  <tr>
                    <td>
                      <span class="cell-person">
                        <span class="avatar avatar--sm" aria-hidden="true">{{ iniciais(cliente.nome) }}</span>
                        <a [routerLink]="['/clientes', cliente.id]">{{ cliente.nome }}</a>
                        @if (cliente.arquivado) {
                          <span class="an-badge an-badge-neutral">{{ 'clientes.arquivado' | transloco }}</span>
                        }
                      </span>
                    </td>
                    <td>
                      <span class="badge-list">
                        @for (tag of cliente.etiquetas; track tag) {
                          <span class="an-badge an-badge-neutral">{{ tag }}</span>
                        }
                      </span>
                    </td>
                    <td [attr.data-label]="'clientes.colContato' | transloco">
                      @if (cliente.contatoPrincipal; as contato) {
                        {{ contato.nome }}
                        <span class="text-muted text-sm">· {{ contato.email ?? telefone(contato.telefone) }}</span>
                      } @else {
                        <span class="text-muted">{{ 'clientes.semContato' | transloco }}</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        } @else if (carregando()) {
          <p class="empty">{{ 'comum.carregando' | transloco }}</p>
        }
      </div>

      @if (resultado(); as page) {
        @if (page.total > page.tamanho) {
          <div class="pager">
            <span class="text-sm text-muted">
              {{ 'comum.mostrando' | transloco: { de: primeiro(), ate: ultimo(), total: page.total } }}
            </span>
            <div class="actions">
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="page.pagina === 0" (click)="irPara(page.pagina - 1)">
                {{ 'comum.anterior' | transloco }}
              </button>
              <button class="an-btn an-btn-sm an-btn-secondary" type="button" [disabled]="ultimo() >= page.total" (click)="irPara(page.pagina + 1)">
                {{ 'comum.proxima' | transloco }}
              </button>
            </div>
          </div>
        }
      }
    </section>
  `,
})
export class ClientsListPage implements OnInit {
  private readonly api = inject(ClientsApi);

  protected readonly passosTour = PASSOS_TOUR;
  protected readonly busca = signal('');
  protected readonly etiqueta = signal('');
  protected readonly situacao = signal<Situacao>('ATIVOS');
  protected readonly pagina = signal(0);
  protected readonly resultado = signal<Pagina<ClienteResumo> | null>(null);
  protected readonly etiquetas = signal<string[]>([]);
  protected readonly carregando = signal(true);
  protected readonly erro = signal('');
  protected readonly temFiltro = computed(() => !!this.busca() || !!this.etiqueta() || this.situacao() !== 'ATIVOS');
  protected readonly primeiro = computed(() => (this.resultado() ? this.resultado()!.pagina * this.resultado()!.tamanho + 1 : 0));
  protected readonly ultimo = computed(() =>
    this.resultado() ? Math.min(this.resultado()!.total, (this.resultado()!.pagina + 1) * this.resultado()!.tamanho) : 0,
  );
  private timer: ReturnType<typeof setTimeout> | undefined;

  async ngOnInit(): Promise<void> {
    try {
      this.etiquetas.set(await this.api.tags());
    } catch {
      // As etiquetas só alimentam o filtro; a lista funciona sem elas.
    }
    await this.carregar();
  }

  protected iniciais(nome: string): string {
    return iniciais(nome);
  }

  protected telefone(valor: string | null): string {
    return formatarTelefone(valor);
  }

  protected aoDigitar(value: string): void {
    this.busca.set(value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.pagina.set(0);
      void this.carregar();
    }, 300);
  }

  protected aoMudarEtiqueta(value: string): void {
    this.etiqueta.set(value);
    this.pagina.set(0);
    void this.carregar();
  }

  protected aoMudarSituacao(value: string): void {
    this.situacao.set(value as Situacao);
    this.pagina.set(0);
    void this.carregar();
  }

  protected irPara(page: number): void {
    this.pagina.set(page);
    void this.carregar();
  }

  private async carregar(): Promise<void> {
    this.erro.set('');
    try {
      this.resultado.set(
        await this.api.list({
          busca: this.busca(),
          etiqueta: this.etiqueta(),
          situacao: this.situacao(),
          pagina: this.pagina(),
        }),
      );
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.carregando.set(false);
    }
  }
}
