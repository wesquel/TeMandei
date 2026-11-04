import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { BackLink } from '../shared/back-link';
import { PassoDoTour } from '../shared/tour';
import { TourAjuda } from '../shared/tour-ajuda';
import { ApiError } from '../core/api-error';
import { CampoImportacao, ClientsApi, Mapeamento, PreviaImportacao, RelatorioImportacao } from '../core/api';

/**
 * Passo a passo da importação. Os passos das colunas e dos botões só têm onde se apoiar depois de escolher o arquivo; antes disso o balão
 * aparece no centro e explica o que vem a seguir.
 */
const PASSOS_TOUR: PassoDoTour[] = [
  { alvo: '[data-tour="importar-arquivo"]', titulo: 'tour.clienteImportar.arquivo.titulo', texto: 'tour.clienteImportar.arquivo.texto' },
  { alvo: '[data-tour="importar-colunas"]', titulo: 'tour.clienteImportar.colunas.titulo', texto: 'tour.clienteImportar.colunas.texto' },
  { alvo: '[data-tour="importar-acoes"]', titulo: 'tour.clienteImportar.importar.titulo', texto: 'tour.clienteImportar.importar.texto' },
  { alvo: '[data-tour="ajuda"]', forma: 'circulo', titulo: 'tour.ajudaPasso.titulo', texto: 'tour.ajudaPasso.texto' },
];

/** Importação de clientes por planilha CSV em três passos: arquivo, colunas e relatório. */
@Component({
  selector: 'app-client-import-page',
  imports: [RouterLink, TranslocoPipe, BackLink, TourAjuda],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      <header class="page-header">
        <div class="page-header__text">
          <app-back-link to="/clientes" [label]="'clientes.voltar' | transloco" />
          <h1>{{ 'importacao.titulo' | transloco }}</h1>
          <p class="text-muted">{{ 'importacao.subtitulo' | transloco }}</p>
        </div>
        <app-tour-ajuda tourId="cliente-importar" [passos]="passosTour" />
      </header>

      @if (erro()) {
        <p class="an-alert an-alert-danger" role="alert">{{ erro() }}</p>
      }

      <div class="an-card stack" data-tour="importar-arquivo">
        <h2>{{ 'importacao.passo1' | transloco }}</h2>
        <p class="text-muted">{{ 'importacao.passo1Dica' | transloco }}</p>
        <div class="an-field">
          <label class="an-field-label" for="arquivo">{{ 'importacao.arquivo' | transloco }}</label>
          <input id="arquivo" class="an-input" type="file" accept=".csv,text/csv,.txt"
                 (change)="escolher($any($event.target).files?.[0])" />
        </div>
      </div>

      @if (previa(); as p) {
        <div class="an-card stack">
          <h2>{{ 'importacao.passo2' | transloco }}</h2>
          <p class="text-muted">
            {{ 'importacao.passo2Dica' | transloco: { total: p.totalLinhas } }}
          </p>

          <div class="grid-3" data-tour="importar-colunas">
            @for (campo of campos; track campo) {
              <div class="an-field">
                <label class="an-field-label" [attr.for]="'campo-' + campo">
                  {{ 'importacao.campos.' + campo | transloco }}
                  @if (campo === 'nome') { * }
                </label>
                <!-- [selected] em cada opção: o [value] do select roda antes de as opções existirem -->
                <select [id]="'campo-' + campo" class="an-input"
                        (change)="mapear(campo, $any($event.target).value)">
                  <option value="" [selected]="indice(campo) === ''">{{ 'importacao.naoUsar' | transloco }}</option>
                  @for (cabecalho of p.cabecalhos; track $index) {
                    <option [value]="$index" [selected]="indice(campo) === '' + $index">{{ cabecalho }}</option>
                  }
                </select>
              </div>
            }
          </div>

          <div class="an-card an-card-flush an-table-wrap">
            <table class="an-table">
              <thead>
                <tr>
                  @for (cabecalho of p.cabecalhos; track $index) {
                    <th>{{ cabecalho }}</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (linha of p.amostra; track $index) {
                  <tr>
                    @for (coluna of p.cabecalhos; track $index) {
                      <td class="text-sm">{{ linha[$index] }}</td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <div class="actions" data-tour="importar-acoes">
            <button class="an-btn an-btn-md an-btn-secondary" type="button" [disabled]="enviando() || semNome()" (click)="executar(true)">
              {{ 'importacao.validar' | transloco }}
            </button>
            <button class="an-btn an-btn-md an-btn-primary" type="button" [disabled]="enviando() || semNome()" (click)="executar(false)">
              {{ (enviando() ? 'importacao.importando' : 'importacao.importar') | transloco }}
            </button>
          </div>
        </div>
      }

      @if (relatorio(); as r) {
        <div class="an-card stack">
          <h2>{{ (r.simulacao ? 'importacao.relatorioSimulacao' : 'importacao.relatorio') | transloco }}</h2>
          @if (r.simulacao) {
            <p class="an-alert an-alert-info">{{ 'importacao.simulacaoAviso' | transloco }}</p>
          }
          <div class="badge-list">
            <span class="an-badge an-badge-dotted an-badge-success">{{ 'importacao.criados' | transloco: { n: r.criados } }}</span>
            <span class="an-badge an-badge-dotted an-badge-info">{{ 'importacao.atualizados' | transloco: { n: r.atualizados } }}</span>
            <span class="an-badge an-badge-dotted an-badge-neutral">{{ 'importacao.iguais' | transloco: { n: r.iguais } }}</span>
            @if (r.comErro > 0) {
              <span class="an-badge an-badge-dotted an-badge-danger">{{ 'importacao.comErro' | transloco: { n: r.comErro } }}</span>
            }
          </div>

          @if (r.erros.length > 0) {
            <div class="an-card an-card-flush an-table-wrap">
              <table class="an-table">
                <thead>
                  <tr>
                    <th>{{ 'importacao.colLinha' | transloco }}</th>
                    <th>{{ 'importacao.colProblema' | transloco }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of r.erros; track e.linha) {
                    <tr>
                      <td>{{ e.linha }}</td>
                      <td>{{ e.mensagem }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }

          @if (!r.simulacao) {
            <a class="an-btn an-btn-md an-btn-primary" routerLink="/clientes">{{ 'importacao.verClientes' | transloco }}</a>
          }
        </div>
      }
    </section>
  `,
})
export class ClientImportPage {
  private readonly api = inject(ClientsApi);

  protected readonly passosTour = PASSOS_TOUR;
  protected readonly campos: CampoImportacao[] = ['nome', 'etiquetas', 'contatoNome', 'email', 'telefone', 'canal'];
  private arquivo: File | null = null;
  protected readonly previa = signal<PreviaImportacao | null>(null);
  protected readonly mapeamento = signal<Mapeamento>({});
  protected readonly relatorio = signal<RelatorioImportacao | null>(null);
  protected readonly erro = signal('');
  protected readonly enviando = signal(false);

  protected semNome(): boolean {
    return this.mapeamento().nome == null;
  }

  protected indice(campo: CampoImportacao): string {
    const index = this.mapeamento()[campo];
    return index == null ? '' : String(index);
  }

  protected mapear(campo: CampoImportacao, value: string): void {
    this.mapeamento.update((atual) => ({ ...atual, [campo]: value === '' ? null : Number(value) }));
    this.relatorio.set(null);
  }

  protected async escolher(file: File | undefined): Promise<void> {
    this.erro.set('');
    this.relatorio.set(null);
    this.previa.set(null);
    this.arquivo = file ?? null;
    if (!file) {
      return;
    }
    try {
      const previa = await this.api.previewImport(file);
      this.previa.set(previa);
      this.mapeamento.set(previa.mapeamentoSugerido);
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    }
  }

  protected async executar(validarApenas: boolean): Promise<void> {
    if (!this.arquivo || this.semNome()) {
      return;
    }
    this.erro.set('');
    this.enviando.set(true);
    try {
      this.relatorio.set(await this.api.runImport(this.arquivo, this.mapeamento(), validarApenas));
    } catch (error) {
      this.erro.set((error as ApiError).detail);
    } finally {
      this.enviando.set(false);
    }
  }
}
