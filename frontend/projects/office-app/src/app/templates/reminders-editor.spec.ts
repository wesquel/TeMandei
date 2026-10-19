import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PassoLembrete, PreviaLembretes, ReminderPreviewApi } from '../core/api';
import { testI18n } from '../../testing/i18n';
import { passosDa } from './modelo-form';
import { RemindersEditor } from './reminders-editor';

@Component({
  imports: [RemindersEditor],
  template: `<app-reminders-editor [passos]="passos()" [prazoDias]="prazo()" [somenteLeitura]="leitura()" (passosChange)="passos.set($event)" />`,
})
class Host {
  readonly passos = signal<PassoLembrete[]>(passosDa('PADRAO'));
  readonly prazo = signal(7);
  readonly leitura = signal(false);
}

/** O servidor de mentira: a data é a da criação + os dias (o planejador de verdade é testado no backend). */
function previa(passos: PassoLembrete[], prazoDias: number): PreviaLembretes {
  return {
    criadaEm: '2026-10-19',
    prazo: '2026-10-26',
    janelaInicio: 8,
    janelaFim: 20,
    passos: passos.map((p, i) => ({
      ordem: i, ref: p.ref, dias: p.dias, alertaContador: p.alertaContador, hora: 9, ajuste: 'NENHUM' as const,
      pulado: null, data: `2026-10-${String(19 + (p.ref === 'INICIO' ? p.dias : prazoDias + p.dias)).padStart(2, '0')}`,
    })),
  };
}

describe('RemindersEditor', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  const calls: { prazo: number; passos: PassoLembrete[] }[] = [];

  const root = () => fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 320)); // o debounce da prévia
    await fixture.whenStable();
  };

  beforeEach(async () => {
    calls.length = 0;
    TestBed.configureTestingModule({
      imports: [Host, testI18n()],
      providers: [
        {
          provide: ReminderPreviewApi,
          useValue: { preview: async (prazo: number, passos: PassoLembrete[]) => (calls.push({ prazo, passos }), previa(passos, prazo)) },
        },
      ],
    });
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    await settle();
  });

  it('conta a sequência em palavras, sem número negativo', () => {
    const resumo = root().querySelector('[data-resumo]')!.textContent!;
    expect(resumo).toContain('6 avisos');
    expect(resumo).toContain('na criação da solicitação, 2 dias depois da criação, 1 dia antes do prazo, no dia do prazo');
    expect(resumo).toContain('O passo marcado também avisa você');
    expect(resumo).not.toContain('-1');
  });

  it('marca a predefinição ativa e troca a sequência ao clicar em outra', async () => {
    const pressed = (id: string) => root().querySelector(`[data-predefinicao=${id}]`)!.getAttribute('aria-pressed');
    expect(pressed('PADRAO')).toBe('true');
    expect(pressed('SUAVE')).toBe('false');
    root().querySelector<HTMLButtonElement>('[data-predefinicao=SUAVE]')!.click();
    await settle();
    expect(host.passos()).toHaveLength(3);
    expect(pressed('SUAVE')).toBe('true');
    root().querySelector<HTMLButtonElement>('[data-predefinicao=NENHUM]')!.click();
    await settle();
    expect(host.passos()).toEqual([]);
    expect(root().querySelector('[data-resumo]')!.textContent).toContain('não vai lembrar');
    expect(root().querySelector('[data-previa]')).toBeNull();
  });

  it('mostra as datas que o servidor calculou (e pede para o prazo atual)', () => {
    expect(root().querySelector('[data-previa]')!.textContent).toContain('seg 19/10');
    expect(calls.at(-1)!.prazo).toBe(7);
    expect(calls.at(-1)!.passos).toHaveLength(6);
  });

  it('Personalizar abre uma linha por passo; mudar a quantidade reordena pelo calendário', async () => {
    root().querySelector<HTMLButtonElement>('.actions button')!.click();
    await settle();
    const rows = () => Array.from(root().querySelectorAll('[data-passos] li'));
    expect(rows()).toHaveLength(6);
    expect((root().querySelector('#lemb-unid-0') as HTMLSelectElement).value).toBe('NA_CRIACAO');

    // "2 dias depois da criação" passa para 9: com prazo 7 isso é depois de "1 dia depois do prazo" (8) e antes de "3 dias depois" (10)
    const qty = root().querySelector<HTMLInputElement>('#lemb-qtd-1')!;
    qty.value = '9';
    qty.dispatchEvent(new Event('change'));
    await settle();
    expect(host.passos().map((p) => `${p.ref}:${p.dias}`)).toEqual(['INICIO:0', 'PRAZO:-1', 'PRAZO:0', 'PRAZO:1', 'INICIO:9', 'PRAZO:3']);
    expect(root().querySelector('.rem__presets .an-badge')!.textContent).toContain('Personalizado');
  });

  it('avisa de passo repetido e não deixa passar de 10', async () => {
    root().querySelector<HTMLButtonElement>('.actions button')!.click();
    await settle();
    const add = () => Array.from(root().querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent!.includes('Adicionar passo'))!;
    for (let i = 0; i < 4; i++) {
      add().click();
      await fixture.whenStable();
    }
    expect(host.passos()).toHaveLength(10);
    expect(add().disabled).toBe(true);
    expect(root().querySelectorAll('.rem__dup')).toHaveLength(0); // cada passo novo nasce diferente dos que já existem

    host.passos.set([{ ref: 'PRAZO', dias: 0, alertaContador: false }, { ref: 'PRAZO', dias: 0, alertaContador: false }]);
    await settle();
    expect(root().querySelectorAll('.rem__dup')).toHaveLength(1);
  });

  it('em somente leitura mostra o resumo mas não deixa mexer', async () => {
    host.leitura.set(true);
    await settle();
    expect(root().querySelector('[data-resumo]')).not.toBeNull();
    expect(root().querySelector<HTMLButtonElement>('[data-predefinicao=SUAVE]')!.disabled).toBe(true);
    expect(root().querySelector('[data-passos]')).toBeNull();
  });
});
