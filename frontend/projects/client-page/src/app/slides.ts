import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Icon } from '@design/icon';
import { PublicItem } from './api';
import { daysUntil, formatDate } from './format';
import { Session, SlideKey } from './session';

const TYPE_ICON: Record<string, string> = {
  ARQUIVO: 'upload_file',
  TEXTO: 'edit_note',
  VALOR: 'attach_money',
  DATA: 'event',
  SIM_NAO: 'help',
};

/**
 * Apresentação em slides: boas-vindas e como vai ser, explicação da etapa dos obrigatórios, agradecimento e explicação da etapa
 * dos opcionais. O conjunto de slides depende de onde a pessoa está (ver Session): só aparecem explicações de etapas que ainda
 * não foram tocadas. Navega por botões, pelos pontinhos ou arrastando o dedo.
 */
@Component({
  selector: 'app-slides',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    @if (session.view(); as view) {
      <section
        class="an-card slide"
        [attr.aria-labelledby]="'slide-titulo'"
        (touchstart)="touchStart($event)"
        (touchend)="touchEnd($event)"
      >
        @if (total() > 1) {
          <div class="dots" role="group" [attr.aria-label]="'Slide ' + (index() + 1) + ' de ' + total()">
            @for (key of session.deck(); track $index) {
              <button type="button" class="dots__dot" [class.dots__dot--on]="$index === index()" [attr.aria-label]="'Ir para o slide ' + ($index + 1)"
                      [attr.aria-current]="$index === index() ? 'step' : null" (click)="session.setSlide($index)"></button>
            }
          </div>
        }

        @switch (key()) {
          @case ('ola') {
            <span class="slide__icon"><app-icon name="waving_hand" [size]="32" /></span>
            <p class="slide__eyebrow">{{ view.escritorioNome }}</p>
            <h1 id="slide-titulo">{{ greeting() }}, {{ view.contatoNome }}!</h1>
            <p class="slide__text">
              {{ view.escritorioNome }} precisa de {{ requiredCount() > 0 ? 'alguns documentos e informações' : 'algumas informações' }}
              de {{ view.clienteNome }} para <strong>{{ view.titulo }}</strong>. Vamos fazer isso juntos, é rápido.
            </p>
            @if (deadline(); as due) {
              <p [class]="'deadline deadline--' + due.tone"><app-icon [name]="due.icon" [size]="18" />{{ due.text }}</p>
            }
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
            <div class="slide__actions">
              <button type="button" class="an-btn an-btn-lg an-btn-primary an-btn-block" (click)="next()">
                Próximo<app-icon name="arrow_forward" [size]="20" />
              </button>
            </div>
          }
          @case ('obrigatorios') {
            <span class="slide__icon"><app-icon name="checklist" [size]="32" /></span>
            <p class="slide__eyebrow">Parte 1{{ optionalCount() > 0 ? ' de 2' : '' }}</p>
            <h1 id="slide-titulo">Documentos obrigatórios</h1>
            <p class="slide__text">
              {{ requiredCount() === 1 ? 'É 1 item' : 'São ' + requiredCount() + ' itens' }} que o escritório precisa para seguir com o seu pedido.
              Você vai ver um por vez, com a explicação de onde achar e um campo para responder.
            </p>
            <ul class="preview" aria-label="O que vamos pedir">
              @for (item of previewRequired(); track item.id) {
                <li><app-icon [name]="icon(item)" [size]="18" /><span>{{ item.titulo }}</span></li>
              }
              @if (moreRequired() > 0) {
                <li class="preview__more">e mais {{ moreRequired() }} {{ moreRequired() === 1 ? 'item' : 'itens' }}</li>
              }
            </ul>
            <p class="how-to how-to--tip">
              <app-icon name="info" [size]="20" />
              <span><strong>Sem o documento agora?</strong> Toque em “Pular por enquanto” e volte depois pelo mesmo link. O que você enviar fica salvo.</span>
            </p>
            <div class="slide__actions">
              <button type="button" class="an-btn an-btn-lg an-btn-primary an-btn-block" (click)="start(session.required())">
                Começar<app-icon name="arrow_forward" [size]="20" />
              </button>
              <button type="button" class="an-btn an-btn-md an-btn-ghost an-btn-block" (click)="prev()">
                <app-icon name="arrow_back" [size]="18" />Voltar
              </button>
            </div>
          }
          @case ('obrigado') {
            <span class="slide__icon slide__icon--ok"><app-icon name="celebration" [size]="32" /></span>
            <h1 id="slide-titulo">Obrigatórios enviados, obrigado!</h1>
            <p class="slide__text">
              {{ view.escritorioNome }} vai conferir o que você mandou e avisa se precisar de alguma correção. Se lembrar de algo, é
              só voltar pelo mesmo link.
            </p>
            <div class="slide__actions">
              @if (last()) {
                <button type="button" class="an-btn an-btn-lg an-btn-primary an-btn-block" (click)="session.go('lista')">Ver o resumo do envio</button>
              } @else {
                <button type="button" class="an-btn an-btn-lg an-btn-primary an-btn-block" (click)="next()">
                  Próximo<app-icon name="arrow_forward" [size]="20" />
                </button>
                <button type="button" class="an-btn an-btn-md an-btn-ghost an-btn-block" (click)="session.go('lista')">Ver o resumo do envio</button>
              }
            </div>
          }
          @case ('opcionais') {
            <span class="slide__icon"><app-icon name="stars" [size]="32" /></span>
            <p class="slide__eyebrow">Parte {{ requiredCount() > 0 ? '2 de 2' : '1 de 1' }}</p>
            <h1 id="slide-titulo">Documentos opcionais</h1>
            <p class="slide__text">
              Agora, se puder, envie {{ optionalCount() === 1 ? 'este item' : 'estes ' + optionalCount() + ' itens' }} também. Eles ajudam o
              escritório, mas <strong>não são obrigatórios</strong>: pode pular qualquer um ou marcar “Não se aplica a mim”.
            </p>
            <ul class="preview" aria-label="Itens opcionais">
              @for (item of previewOptional(); track item.id) {
                <li><app-icon [name]="icon(item)" [size]="18" /><span>{{ item.titulo }}</span></li>
              }
              @if (moreOptional() > 0) {
                <li class="preview__more">e mais {{ moreOptional() }} {{ moreOptional() === 1 ? 'item' : 'itens' }}</li>
              }
            </ul>
            <div class="slide__actions">
              <button type="button" class="an-btn an-btn-lg an-btn-primary an-btn-block" (click)="start(session.optional())">
                Enviar os opcionais<app-icon name="arrow_forward" [size]="20" />
              </button>
              <button type="button" class="an-btn an-btn-md an-btn-secondary an-btn-block" (click)="session.go('lista')">Agora não, ver o resumo</button>
            </div>
          }
          @case ('correcoes') {
            <span class="slide__icon slide__icon--fix"><app-icon name="error" [size]="32" /></span>
            <h1 id="slide-titulo">
              {{ session.corrections().length === 1 ? 'Falta corrigir 1 item' : 'Faltam corrigir ' + session.corrections().length + ' itens' }}
            </h1>
            <p class="slide__text">{{ view.escritorioNome }} pediu um ajuste. Corrija para o escritório conseguir concluir o seu pedido.</p>
            <ul class="fixes">
              @for (item of session.corrections(); track item.id) {
                <li>
                  <strong>{{ item.titulo }}</strong>
                  @if (item.motivoCorrecao) {
                    <span>{{ item.motivoCorrecao }}</span>
                  }
                </li>
              }
            </ul>
            <div class="slide__actions">
              <button type="button" class="an-btn an-btn-lg an-btn-primary an-btn-block" (click)="session.continue()">
                Corrigir agora<app-icon name="arrow_forward" [size]="20" />
              </button>
              <button type="button" class="an-btn an-btn-md an-btn-ghost an-btn-block" (click)="session.go('lista')">Ver o resumo do envio</button>
            </div>
          }
          @case ('pendencias') {
            <span class="slide__icon slide__icon--warn"><app-icon name="flag" [size]="32" /></span>
            <h1 id="slide-titulo">
              {{ session.pendingRequired() === 1 ? 'Ainda falta 1 item obrigatório' : 'Ainda faltam ' + session.pendingRequired() + ' itens obrigatórios' }}
            </h1>
            <p class="slide__text">Você pulou alguns itens. Volte a eles quando puder: o escritório só consegue conferir com tudo em mãos.</p>
            <div class="slide__actions">
              <button type="button" class="an-btn an-btn-lg an-btn-primary an-btn-block" (click)="session.continue()">
                Voltar ao que falta<app-icon name="arrow_forward" [size]="20" />
              </button>
              <button type="button" class="an-btn an-btn-md an-btn-ghost an-btn-block" (click)="session.go('lista')">Ver todos os itens</button>
            </div>
          }
        }
      </section>
    }
  `,
})
export class Slides {
  protected readonly session = inject(Session);

  protected readonly index = this.session.slideIndex;
  protected readonly total = computed(() => this.session.deck().length);
  protected readonly key = computed<SlideKey>(() => this.session.deck()[this.session.slideIndex()] ?? 'ola');
  protected readonly last = computed(() => this.index() >= this.total() - 1);

  protected readonly requiredCount = computed(() => this.session.required().length);
  protected readonly optionalCount = computed(() => this.session.optional().length);
  protected readonly previewRequired = computed(() => this.session.required().slice(0, 6));
  protected readonly previewOptional = computed(() => this.session.optional().slice(0, 6));
  protected readonly moreRequired = computed(() => Math.max(0, this.requiredCount() - 6));
  protected readonly moreOptional = computed(() => Math.max(0, this.optionalCount() - 6));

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

  /** Saudação pela hora do aparelho da pessoa. */
  protected greeting(): string {
    const hour = new Date().getHours();
    return hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  }

  protected icon(item: PublicItem): string {
    return TYPE_ICON[item.tipo] ?? 'radio_button_unchecked';
  }

  protected next(): void {
    if (this.index() < this.total() - 1) {
      this.session.setSlide(this.index() + 1);
    }
  }

  protected prev(): void {
    if (this.index() > 0) {
      this.session.setSlide(this.index() - 1);
    }
  }

  protected start(items: PublicItem[]): void {
    this.session.openGroup(items);
  }

  // ------------------------------------------------------------ arrastar o dedo
  private startX = 0;

  protected touchStart(event: TouchEvent): void {
    this.startX = event.changedTouches[0].clientX;
  }

  protected touchEnd(event: TouchEvent): void {
    const delta = event.changedTouches[0].clientX - this.startX;
    if (Math.abs(delta) < 70) return;
    if (delta < 0) this.next();
    else this.prev();
  }
}

