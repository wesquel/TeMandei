import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '@design/icon';
import { daysUntil, formatDate, retentionNote } from './format';
import { Session } from './session';
import { TYPE_ICON, greeting } from './status';

/** Quantos itens a lista de prévia mostra antes de "e mais N". */
const PREVIEW = 5;

/**
 * Etapas de texto da fita: boas-vindas e como vai ser, explicação dos obrigatórios, fim dos obrigatórios (agradecimento, itens
 * pulados ou correções) e explicação dos opcionais. Só o conteúdo: os botões ficam na barra de ações (ver Actions).
 */
@Component({
  selector: 'app-story',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    @if (session.view(); as view) {
      @switch (kind()) {
        @case ('ola') {
          <span class="story__icon"><app-icon name="waving_hand" [size]="28" /></span>
          <p class="story__eyebrow">{{ view.escritorioNome }}</p>
          <h1 tabindex="-1" data-panel-title>{{ greeting() }}, {{ view.contatoNome }}!</h1>
          <p class="story__text">
            {{ view.escritorioNome }} precisa de {{ requiredCount() > 0 ? 'alguns documentos e informações' : 'algumas informações' }}
            de {{ view.clienteNome }} para <strong>{{ view.titulo }}</strong>. Vamos fazer isso juntos, é rápido.
          </p>
          @if (deadline(); as due) {
            <p [class]="'deadline deadline--' + due.tone"><app-icon [name]="due.icon" [size]="18" />{{ due.text }}</p>
          }
          <p class="story__note"><app-icon name="lock" [size]="14" />{{ retentionNote() }}</p>
          <div class="roadmap">
            <p class="roadmap__title">Como vai ser</p>
            <ol>
              @if (requiredCount() > 0) {
                <li>
                  <strong>Primeiro, {{ requiredCount() }} {{ requiredCount() === 1 ? 'item obrigatório' : 'itens obrigatórios' }}</strong>
                  <span>Um de cada vez, explicando onde encontrar cada um.</span>
                </li>
              }
              @if (optionalCount() > 0) {
                <li>
                  <strong>Depois, {{ optionalCount() }} {{ optionalCount() === 1 ? 'item opcional' : 'itens opcionais' }}</strong>
                  <span>Ajudam o escritório, mas você pode pular.</span>
                </li>
              }
              <li>
                <strong>O escritório confere</strong>
                <span>Se algo precisar de ajuste, você é avisado e corrige por aqui.</span>
              </li>
            </ol>
          </div>
        }
        @case ('obrigatorios') {
          <span class="story__icon"><app-icon name="checklist" [size]="28" /></span>
          <p class="story__eyebrow">Parte 1{{ optionalCount() > 0 ? ' de 2' : '' }}</p>
          <h1 tabindex="-1" data-panel-title>Documentos obrigatórios</h1>
          <p class="story__text">
            {{ requiredCount() === 1 ? 'É 1 item' : 'São ' + requiredCount() + ' itens' }} que o escritório precisa para seguir com o seu pedido.
            Você vai ver um por vez, com a explicação de onde achar e um campo para responder.
          </p>
          <ul class="preview" aria-label="O que vamos pedir">
            @for (item of previewRequired(); track item.id) {
              <li><app-icon [name]="icon(item.tipo)" [size]="18" /><span>{{ item.titulo }}</span></li>
            }
            @if (moreRequired() > 0) {
              <li class="preview__more">e mais {{ moreRequired() }} {{ moreRequired() === 1 ? 'item' : 'itens' }}</li>
            }
          </ul>
          <p class="how-to how-to--tip">
            <app-icon name="info" [size]="20" />
            <span><strong>Sem o documento agora?</strong> Toque em “Pular por enquanto” e volte depois pelo mesmo link. O que você enviar fica salvo.</span>
          </p>
        }
        @case ('fechamento') {
          @if (session.corrections().length > 0) {
            <span class="story__icon story__icon--fix"><app-icon name="error" [size]="28" /></span>
            <h1 tabindex="-1" data-panel-title>
              {{ session.corrections().length === 1 ? 'Falta corrigir 1 item' : 'Faltam corrigir ' + session.corrections().length + ' itens' }}
            </h1>
            <p class="story__text">{{ view.escritorioNome }} pediu um ajuste. Corrija para o escritório conseguir concluir o seu pedido.</p>
            <ul class="fixes">
              @for (item of session.corrections(); track item.id) {
                <li>
                  <strong>{{ item.titulo }}{{ item.obrigatorio ? '' : ' (opcional)' }}</strong>
                  @if (item.motivoCorrecao) {
                    <span>{{ item.motivoCorrecao }}</span>
                  }
                </li>
              }
            </ul>
            @if (session.pendingRequired() > session.corrections().length) {
              <p class="story__text">Ainda há itens obrigatórios sem resposta. Eles aparecem no resumo.</p>
            }
          } @else if (session.pendingRequired() > 0) {
            <span class="story__icon story__icon--warn"><app-icon name="flag" [size]="28" /></span>
            <h1 tabindex="-1" data-panel-title>
              {{ session.pendingRequired() === 1 ? 'Ainda falta 1 item obrigatório' : 'Ainda faltam ' + session.pendingRequired() + ' itens obrigatórios' }}
            </h1>
            <p class="story__text">Você pulou alguns itens. Volte a eles quando puder: o escritório só consegue conferir com tudo em mãos.</p>
          } @else {
            <span class="story__icon story__icon--ok"><app-icon name="celebration" [size]="28" /></span>
            <h1 tabindex="-1" data-panel-title>Obrigatórios enviados, obrigado!</h1>
            <p class="story__text">
              {{ view.escritorioNome }} vai conferir o que você mandou e avisa se precisar de alguma correção. Se lembrar de algo, é
              só voltar pelo mesmo link.
            </p>
          }
        }
        @case ('opcionais') {
          <span class="story__icon"><app-icon name="stars" [size]="28" /></span>
          <p class="story__eyebrow">Parte {{ requiredCount() > 0 ? '2 de 2' : '1 de 1' }}</p>
          <h1 tabindex="-1" data-panel-title>Documentos opcionais</h1>
          <p class="story__text">
            Agora, se puder, envie {{ optionalCount() === 1 ? 'este item' : 'estes ' + optionalCount() + ' itens' }} também. Eles ajudam o
            escritório, mas <strong>não são obrigatórios</strong>: pode pular qualquer um ou marcar “Não se aplica a mim”.
          </p>
          <ul class="preview" aria-label="Itens opcionais">
            @for (item of previewOptional(); track item.id) {
              <li><app-icon [name]="icon(item.tipo)" [size]="18" /><span>{{ item.titulo }}</span></li>
            }
            @if (moreOptional() > 0) {
              <li class="preview__more">e mais {{ moreOptional() }} {{ moreOptional() === 1 ? 'item' : 'itens' }}</li>
            }
          </ul>
          <button type="button" class="an-btn an-btn-md an-btn-ghost story__skip" (click)="session.goToKind('resumo')">
            Agora não, ver o resumo
          </button>
        }
      }
    }
  `,
})
export class Story {
  protected readonly session = inject(Session);
  readonly kind = input.required<'ola' | 'obrigatorios' | 'fechamento' | 'opcionais'>();

  protected readonly requiredCount = computed(() => this.session.required().length);
  protected readonly optionalCount = computed(() => this.session.optional().length);
  protected readonly previewRequired = computed(() => this.session.required().slice(0, PREVIEW));
  protected readonly previewOptional = computed(() => this.session.optional().slice(0, PREVIEW));
  protected readonly moreRequired = computed(() => Math.max(0, this.requiredCount() - PREVIEW));
  protected readonly moreOptional = computed(() => Math.max(0, this.optionalCount() - PREVIEW));

  protected readonly deadline = computed(() => {
    const view = this.session.view();
    if (!view || !view.prazo) return null;
    const days = daysUntil(view.prazo);
    const date = formatDate(view.prazo);
    if (days > 1) return { icon: 'calendar_month', tone: days <= 3 ? 'soon' : 'ok', text: `Prazo: ${date} (faltam ${days} dias)` };
    if (days === 1) return { icon: 'schedule', tone: 'soon', text: `Prazo: amanhã, ${date}` };
    if (days === 0) return { icon: 'schedule', tone: 'soon', text: 'Prazo: hoje' };
    return { icon: 'flag', tone: 'late', text: `O prazo era ${date}. Envie assim que puder.` };
  });

  protected readonly retentionNote = computed(() => {
    const view = this.session.view();
    return view ? retentionNote(view) : '';
  });

  protected greeting(): string {
    return greeting();
  }

  protected icon(tipo: string): string {
    return TYPE_ICON[tipo] ?? 'radio_button_unchecked';
  }
}
