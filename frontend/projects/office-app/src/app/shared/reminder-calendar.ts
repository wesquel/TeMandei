import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { Icon } from '@design/icon';
import { Lembrete } from '../core/api';
import { Dia, ItemDoDia, Mes, TomLembrete, construirMeses, rotuloPasso, tomLembrete } from './lembretes';
import { isoDe } from './prazo';

const DIAS_DA_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const TONS: TomLembrete[] = ['info', 'success', 'neutral', 'danger'];
/** O nome do status que cada cor representa na legenda (o cinza junta pulado e cancelado, então tem texto próprio). */
const STATUS_DO_TOM: Record<Exclude<TomLembrete, 'neutral'>, string> = { info: 'PENDENTE', success: 'ENVIADO', danger: 'FALHOU' };
const ICONE_DO_TOM: Record<TomLembrete, string> = { info: 'schedule', success: 'check_circle', neutral: 'block', danger: 'error' };

/**
 * Os lembretes automáticos num calendário: um mês por vez (com setas entre os meses que têm lembrete), o dia com lembrete ganha uma
 * barrinha por lembrete na cor do status (agendado azul, enviado verde, pulado ou cancelado cinza, falhou vermelho) e um painel ao
 * lado conta o que acontece no dia escolhido. Passar o mouse (ou focar) num dia mostra um resumo em balão; no celular o painel
 * desce para baixo do calendário. A cor nunca vem sozinha: a legenda, o texto do painel e o nome do botão dizem o mesmo em palavras.
 */
@Component({
  selector: 'app-reminder-calendar',
  imports: [TranslocoPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="cal" role="group" [attr.aria-label]="'solicitacao.lembretes.calendario' | transloco">
      <div class="cal__body">
        @if (mes(); as m) {
          <section class="cal__month" [attr.aria-label]="m.titulo">
            <header class="cal__head">
              <h3 class="cal__title">{{ m.titulo }}</h3>
              @if (meses().length > 1) {
                <div class="cal__nav">
                  <button type="button" class="cal__arrow" [disabled]="!anterior()" (click)="ir(anterior())" [attr.aria-label]="'solicitacao.lembretes.mesAnterior' | transloco">
                    <app-icon name="chevron_left" [size]="18" />
                  </button>
                  <button type="button" class="cal__arrow" [disabled]="!proximo()" (click)="ir(proximo())" [attr.aria-label]="'solicitacao.lembretes.mesSeguinte' | transloco">
                    <app-icon name="chevron_right" [size]="18" />
                  </button>
                </div>
              }
            </header>
            <div class="cal__grid">
              @for (nome of semana; track nome) {
                <span class="cal__dow" aria-hidden="true">{{ nome }}</span>
              }
              @for (celula of m.celulas; track $index) {
                @if (celula === null) {
                  <span class="cal__blank" aria-hidden="true"></span>
                } @else if (celula.itens.length > 0 || celula.prazo) {
                  <button type="button" class="cal__day cal__day--event" [attr.data-tom]="celula.tom" [attr.data-dia]="celula.iso"
                          [class.cal__day--hoje]="celula.hoje" [class.cal__day--prazo]="celula.prazo"
                          [class.cal__day--selected]="escolhido()?.iso === celula.iso" [attr.aria-pressed]="escolhido()?.iso === celula.iso"
                          [attr.aria-label]="rotuloDoDia(celula)" (click)="escolher(celula.iso)">
                    <span class="cal__num">{{ celula.dia }}</span>
                    <span class="cal__dots" aria-hidden="true">
                      @for (item of celula.itens; track item.lembrete.ordem) {
                        <span class="cal__dot" [attr.data-tom]="tom(item.lembrete)"></span>
                      }
                    </span>
                    <span class="cal__tip" role="tooltip" aria-hidden="true">
                      @for (item of celula.itens; track item.lembrete.ordem) {
                        <span class="cal__line"><strong>{{ item.hora }}</strong> · {{ passo(item) }} · {{ estado(item.lembrete) }}</span>
                      }
                      @if (celula.prazo) {
                        <span class="cal__line"><strong>{{ 'solicitacao.lembretes.legendaPrazo' | transloco }}</strong> · {{ 'solicitacao.lembretes.prazoDia' | transloco }}</span>
                      }
                    </span>
                  </button>
                } @else {
                  <span class="cal__day" [class.cal__day--hoje]="celula.hoje" [attr.data-dia]="celula.iso">
                    <span class="cal__num">{{ celula.dia }}</span>
                  </span>
                }
              }
            </div>
            <ul class="cal__legend" [attr.aria-label]="'solicitacao.lembretes.legenda' | transloco">
              @for (t of tons; track t) {
                <li><span class="cal__swatch" [attr.data-tom]="t" aria-hidden="true"></span>{{ legenda(t) }}</li>
              }
              <li><span class="cal__swatch cal__swatch--hoje" aria-hidden="true"></span>{{ 'solicitacao.lembretes.legendaHoje' | transloco }}</li>
              <li><span class="cal__swatch cal__swatch--prazo" aria-hidden="true"></span>{{ 'solicitacao.lembretes.legendaPrazo' | transloco }}</li>
            </ul>
          </section>
        }

        <aside class="cal__side" aria-live="polite" data-detalhe>
          @if (escolhido(); as d) {
            <header class="cal__side-head">
              <h4>{{ d.completo }}</h4>
              <p class="text-sm text-muted">{{ (d.itens.length > 1 ? 'solicitacao.lembretes.lembretesDoDia' : 'solicitacao.lembretes.lembreteDoDia') | transloco }}</p>
            </header>
            <div class="cal__cards">
              @for (item of d.itens; track item.lembrete.ordem) {
                <article class="cal__card" [attr.data-tom]="tom(item.lembrete)">
                  <span class="cal__card-icon" aria-hidden="true"><app-icon [name]="icone(item.lembrete)" [size]="18" /></span>
                  <div class="cal__card-text">
                    <strong>{{ status(item.lembrete) }}</strong>
                    <span>{{ horaDoItem(item) }}</span>
                    <span>{{ passo(item) }}</span>
                    @if (item.lembrete.motivo) {
                      <span class="cal__card-motivo">{{ 'solicitacao.lembretes.motivo.' + item.lembrete.motivo | transloco }}</span>
                    }
                  </div>
                </article>
              }
              @if (d.prazo) {
                <article class="cal__card cal__card--prazo" data-tom="prazo">
                  <span class="cal__card-icon" aria-hidden="true"><app-icon name="flag" [size]="18" /></span>
                  <div class="cal__card-text">
                    <strong>{{ 'solicitacao.lembretes.legendaPrazo' | transloco }}</strong>
                    <span>{{ 'solicitacao.lembretes.prazoDia' | transloco }}</span>
                  </div>
                </article>
              }
            </div>
          } @else {
            <p class="text-sm text-muted">{{ 'solicitacao.lembretes.calendarioAjuda' | transloco }}</p>
          }
        </aside>
      </div>
    </div>
  `,
})
export class ReminderCalendar {
  private readonly i18n = inject(TranslocoService);

  readonly lembretes = input.required<Lembrete[]>();
  /** O prazo da solicitação, "aaaa-mm-dd". */
  readonly prazo = input.required<string>();
  readonly hoje = input(isoDe(new Date()));

  protected readonly semana = DIAS_DA_SEMANA;
  protected readonly tons = TONS;
  protected readonly meses = computed(() => construirMeses(this.lembretes(), this.prazo(), this.hoje()));

  /** O que a pessoa escolheu; enquanto não escolhe, vale o padrão (o mês e o dia que mais interessam agora). */
  private readonly mesEscolhido = signal<string | null>(null);
  private readonly diaEscolhido = signal<string | null>(null);

  private static dias(mes: Mes): Dia[] {
    return mes.celulas.filter((c): c is Dia => c !== null);
  }

  /** O dia que abre selecionado, e o mês dele é o que abre na tela. */
  private readonly diaInicial = computed(() => this.diaPadrao(this.meses().flatMap(ReminderCalendar.dias)));
  protected readonly mes = computed<Mes | null>(() => {
    const meses = this.meses();
    const chave = this.mesEscolhido() ?? this.diaInicial()?.iso.slice(0, 7);
    return meses.find((m) => m.chave === chave) ?? meses[0] ?? null;
  });
  protected readonly anterior = computed(() => this.vizinho(-1));
  protected readonly proximo = computed(() => this.vizinho(1));
  protected readonly escolhido = computed<Dia | null>(() => {
    const mes = this.mes();
    if (!mes) return null;
    const dias = ReminderCalendar.dias(mes);
    return dias.find((d) => d.iso === this.diaEscolhido()) ?? dias.find((d) => d.iso === this.diaInicial()?.iso) ?? this.diaPadrao(dias);
  });

  /** Hoje, se tem lembrete; senão o próximo agendado; senão o primeiro dia com lembrete; senão o do prazo. */
  private diaPadrao(dias: Dia[]): Dia | null {
    const comItens = dias.filter((d) => d.itens.length > 0);
    return (
      comItens.find((d) => d.hoje) ??
      comItens.find((d) => d.itens.some((i) => i.lembrete.status === 'PENDENTE')) ??
      comItens[0] ??
      dias.find((d) => d.prazo) ??
      null
    );
  }

  private vizinho(passo: number): string | null {
    const meses = this.meses();
    const atual = meses.findIndex((m) => m.chave === this.mes()?.chave);
    return meses[atual + passo]?.chave ?? null;
  }

  protected ir(chave: string | null): void {
    if (!chave) return;
    this.mesEscolhido.set(chave);
    this.diaEscolhido.set(null);
  }

  protected escolher(iso: string): void {
    this.diaEscolhido.set(iso);
  }

  protected tom(lembrete: Lembrete): TomLembrete {
    return tomLembrete(lembrete.status);
  }

  protected icone(lembrete: Lembrete): string {
    return ICONE_DO_TOM[tomLembrete(lembrete.status)];
  }

  protected passo(item: ItemDoDia): string {
    return rotuloPasso(item.lembrete, (chave, params) => this.i18n.translate(chave, params));
  }

  protected status(lembrete: Lembrete): string {
    return this.i18n.translate(`solicitacao.lembretes.status.${lembrete.status}`);
  }

  /** "Enviado", "Agendado" ou "Pulado: o dia já tinha passado quando a solicitação foi criada". */
  protected estado(lembrete: Lembrete): string {
    const status = this.status(lembrete);
    return lembrete.motivo ? `${status}: ${this.i18n.translate(`solicitacao.lembretes.motivo.${lembrete.motivo}`)}` : status;
  }

  /** "Previsão: 08:00h" para o que ainda vai sair; "Programado: 08:00h" para o resto. */
  protected horaDoItem(item: ItemDoDia): string {
    return this.i18n.translate(item.lembrete.status === 'PENDENTE' ? 'solicitacao.lembretes.previsao' : 'solicitacao.lembretes.programado', { hora: item.hora });
  }

  protected legenda(tom: TomLembrete): string {
    return this.i18n.translate(tom === 'neutral' ? 'solicitacao.lembretes.legendaNeutro' : `solicitacao.lembretes.status.${STATUS_DO_TOM[tom]}`);
  }

  /** O nome do botão do dia, que diz em palavras o que a cor e a barra dizem: "31 de outubro: 09:00, 1 dia antes do prazo, Enviado". */
  protected rotuloDoDia(dia: Dia): string {
    const partes = dia.itens.map((i) => `${i.hora}, ${this.passo(i)}, ${this.estado(i.lembrete)}`);
    if (dia.prazo) partes.push(this.i18n.translate('solicitacao.lembretes.prazoDia'));
    return `${dia.extenso}: ${partes.join('; ')}`;
  }
}
