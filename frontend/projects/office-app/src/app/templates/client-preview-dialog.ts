import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Icon } from '@design/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { ItemModelo } from '../core/api';
import { Dialog } from '../shared/dialog';

/** Um passo por linha, sem a numeração que a pessoa tenha digitado ("1. ", "- "): como a página do cliente mostra. */
export function passosDaInstrucao(instrucao: string | null): string[] {
  return (instrucao ?? '')
    .split('\n')
    .map((linha) => linha.replace(/^\s*(?:\d+[.)]|[-•*])\s+/, '').trim())
    .filter((linha) => linha.length > 0);
}

/**
 * "Como o cliente vê": cada item do modelo desenhado como na página do cliente (mesmas classes), só para olhar: nada ali responde.
 * Mostra de verdade o passo a passo, o exemplo, o "por que pedimos" e as opções de "não se aplica", para quem monta o modelo
 * conferir o texto antes de enviar.
 */
@Component({
  selector: 'app-client-preview-dialog',
  imports: [Dialog, Icon, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-dialog [title]="'modelos.previaCliente.titulo' | transloco" variant="wide" (closed)="closed.emit()">
      <p class="text-sm text-muted">{{ 'modelos.previaCliente.dica' | transloco }}</p>
      <div class="stack client-preview" inert data-previa-cliente>
        @for (item of itens(); track $index) {
          <article class="item-card item-card--guided">
            <div class="item-card__bar">
              <h3>{{ item.titulo || ('modelos.previaCliente.semTitulo' | transloco) }}</h3>
              <span class="an-badge an-badge-dotted an-badge-warning">{{ 'modelos.previaCliente.pendente' | transloco }}</span>
            </div>
            <p class="item-card__tags">
              @if (item.sensivel) {
                <span><app-icon name="lock" [size]="14" />{{ 'modelos.previaCliente.sensivel' | transloco }}</span>
              }
              @if (!item.obrigatorio) {
                <span>{{ 'modelos.previaCliente.opcional' | transloco }}</span>
              }
            </p>
            @if (passos(item).length > 0 || exemploNoBloco(item)) {
              <div class="how-to">
                <app-icon name="info" [size]="20" />
                <div>
                  @if (passos(item).length > 0) {
                    <strong>{{ 'modelos.previaCliente.comoEncontrar' | transloco }}</strong>
                    @if (passos(item).length > 1) {
                      <ol class="how-to__steps">
                        @for (passo of passos(item); track $index) {
                          <li>{{ passo }}</li>
                        }
                      </ol>
                    } @else {
                      <p>{{ passos(item)[0] }}</p>
                    }
                  }
                  @if (exemploNoBloco(item); as exemplo) {
                    <p class="how-to__example"><span class="how-to__label">{{ 'modelos.previaCliente.exemplo' | transloco }}</span> {{ exemplo }}</p>
                  }
                </div>
              </div>
            }
            @if (item.porQue) {
              <details class="why" open>
                <summary>{{ 'modelos.previaCliente.porQue' | transloco }}</summary>
                <p>{{ item.porQue }}</p>
              </details>
            }
            @switch (item.tipo) {
              @case ('TEXTO') {
                <textarea class="an-input" rows="2" [placeholder]="item.exemplo ? 'Ex.: ' + item.exemplo : ''"></textarea>
              }
              @case ('VALOR') {
                <div class="an-input-wrap"><span class="input-addon" aria-hidden="true">R$</span><input class="an-input" [placeholder]="item.exemplo || '0,00'" /></div>
              }
              @case ('DATA') {
                <input class="an-input" type="date" />
              }
              @case ('SIM_NAO') {
                <div class="actions">
                  <button type="button" class="an-btn an-btn-md an-btn-secondary">{{ 'modelos.previaCliente.sim' | transloco }}</button>
                  <button type="button" class="an-btn an-btn-md an-btn-secondary">{{ 'modelos.previaCliente.nao' | transloco }}</button>
                </div>
              }
              @default {
                <div class="actions">
                  <button type="button" class="an-btn an-btn-md an-btn-primary"><app-icon name="upload_file" />{{ 'modelos.previaCliente.enviar' | transloco }}</button>
                </div>
              }
            }
            @if (item.opcoesNaoSeAplica.length > 0) {
              <p class="text-sm text-muted">
                {{ 'modelos.previaCliente.naoSeAplica' | transloco }}
                @for (opcao of item.opcoesNaoSeAplica; track opcao) {
                  <span class="an-badge an-badge-neutral">{{ opcao }}</span>
                }
              </p>
            }
          </article>
        } @empty {
          <p class="text-muted">{{ 'modelos.previaCliente.vazio' | transloco }}</p>
        }
      </div>
      <div dialogActions>
        <button type="button" class="an-btn an-btn-md an-btn-primary" (click)="closed.emit()">{{ 'comum.fechar' | transloco }}</button>
      </div>
    </app-dialog>
  `,
})
export class ClientPreviewDialog {
  readonly itens = input.required<ItemModelo[]>();
  readonly closed = output<void>();

  protected passos(item: ItemModelo): string[] {
    return passosDaInstrucao(item.instrucao);
  }

  /** Em campo de texto ou de valor, o exemplo é a dica dentro do campo; nos demais, aparece junto da explicação. */
  protected exemploNoBloco(item: ItemModelo): string | null {
    return item.exemplo && item.tipo !== 'TEXTO' && item.tipo !== 'VALOR' ? item.exemplo : null;
  }
}
