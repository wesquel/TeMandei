import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Lembrete } from '../core/api';
import { testI18n } from '../../testing/i18n';
import { ReminderCalendar } from './reminder-calendar';

const lembretes: Lembrete[] = [
  { ordem: 1, referencia: 'INICIO', dias: 0, programadoPara: new Date(2026, 9, 19, 9, 0).toISOString(), status: 'ENVIADO', motivo: null },
  { ordem: 2, referencia: 'INICIO', dias: 2, programadoPara: new Date(2026, 9, 21, 9, 0).toISOString(), status: 'PULADO', motivo: 'JA_PASSOU' },
  { ordem: 3, referencia: 'PRAZO', dias: -1, programadoPara: new Date(2026, 9, 23, 9, 0).toISOString(), status: 'PENDENTE', motivo: null },
];

@Component({ selector: 'app-host-um', imports: [ReminderCalendar], template: `<app-reminder-calendar [lembretes]="lembretes" prazo="2026-10-26" hoje="2026-10-20" />` })
class Host {
  readonly lembretes = lembretes;
}

const doisMeses: Lembrete[] = [
  ...lembretes,
  { ordem: 4, referencia: 'PRAZO', dias: 3, programadoPara: new Date(2026, 10, 3, 8, 0).toISOString(), status: 'CANCELADO', motivo: 'COMPLETA' },
];

@Component({ selector: 'app-host-dois', imports: [ReminderCalendar], template: `<app-reminder-calendar [lembretes]="lembretes" prazo="2026-10-26" hoje="2026-10-20" />` })
class HostDoisMeses {
  readonly lembretes = doisMeses;
}

describe('ReminderCalendar', () => {
  async function montar(): Promise<HTMLElement> {
    TestBed.configureTestingModule({ imports: [Host, testI18n()] });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('desenha o mês e dá a cada dia com lembrete a cor do status, com um ponto por lembrete', async () => {
    const root = await montar();

    expect(root.querySelector('.cal__title')!.textContent).toContain('Outubro de 2026');
    expect(root.querySelector('[data-dia="2026-10-19"]')!.getAttribute('data-tom')).toBe('success');
    expect(root.querySelector('[data-dia="2026-10-21"]')!.getAttribute('data-tom')).toBe('neutral');
    expect(root.querySelector('[data-dia="2026-10-23"]')!.getAttribute('data-tom')).toBe('info');
    expect(root.querySelectorAll('[data-dia="2026-10-23"] .cal__dot')).toHaveLength(1);
    expect(root.querySelector('[data-dia="2026-10-22"]')!.getAttribute('data-tom')).toBeNull();
    expect(root.querySelector('[data-dia="2026-10-22"]')!.tagName).toBe('SPAN');
  });

  it('marca hoje e o prazo, e o prazo é um botão mesmo sem lembrete', async () => {
    const root = await montar();

    expect(root.querySelector('[data-dia="2026-10-20"]')!.classList.contains('cal__day--hoje')).toBe(true);
    const prazo = root.querySelector('[data-dia="2026-10-26"]')!;
    expect(prazo.tagName).toBe('BUTTON');
    expect(prazo.classList.contains('cal__day--prazo')).toBe(true);
    expect(prazo.getAttribute('aria-label')).toContain('Prazo da solicitação');
  });

  it('o botão do dia diz em palavras o que a cor diz: hora, passo e estado', async () => {
    const root = await montar();

    expect(root.querySelector('[data-dia="2026-10-19"]')!.getAttribute('aria-label')).toBe('19 de outubro: 09:00, Ao criar a solicitação, Enviado');
    expect(root.querySelector('[data-dia="2026-10-21"]')!.getAttribute('aria-label')).toContain('Pulado: o dia já tinha passado');
    expect(root.querySelector('[data-dia="2026-10-23"]')!.getAttribute('aria-label')).toContain('1 dia(s) antes do prazo, Agendado');
  });

  it('o balão (passar o mouse ou focar) traz hora, passo e estado do dia', async () => {
    const root = await montar();
    const tip = root.querySelector('[data-dia="2026-10-23"] .cal__tip')!.textContent!;

    expect(tip).toContain('09:00');
    expect(tip).toContain('1 dia(s) antes do prazo');
    expect(tip).toContain('Agendado');
  });

  it('o painel ao lado já abre no próximo lembrete agendado e muda para o dia em que se clica', async () => {
    const root = await montar();
    const painel = () => root.querySelector('[data-detalhe]')!;

    expect(painel().querySelector('h4')!.textContent).toContain('Sexta-feira, 23 de outubro');
    expect(painel().textContent).toContain('Previsão: 09:00h');
    expect(root.querySelector('[data-dia="2026-10-23"]')!.getAttribute('aria-pressed')).toBe('true');

    const dia = root.querySelector<HTMLButtonElement>('[data-dia="2026-10-21"]')!;
    dia.click();
    await Promise.resolve();
    TestBed.tick();
    expect(painel().querySelector('h4')!.textContent).toContain('Quarta-feira, 21 de outubro');
    expect(painel().textContent).toContain('Pulado');
    expect(painel().textContent).toContain('o dia já tinha passado');
    expect(dia.getAttribute('aria-pressed')).toBe('true');
    expect(root.querySelector('[data-dia="2026-10-23"]')!.getAttribute('aria-pressed')).toBe('false');
  });

  it('o dia do prazo sem lembrete mostra o cartão do prazo no painel', async () => {
    const root = await montar();
    root.querySelector<HTMLButtonElement>('[data-dia="2026-10-26"]')!.click();
    await Promise.resolve();
    TestBed.tick();

    expect(root.querySelector('[data-detalhe] .cal__card--prazo')!.textContent).toContain('Prazo da solicitação');
  });

  it('com lembretes em dois meses, as setas levam de um ao outro e o painel acompanha', async () => {
    TestBed.configureTestingModule({ imports: [HostDoisMeses, testI18n()] });
    const fixture = TestBed.createComponent(HostDoisMeses);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const setas = () => [...root.querySelectorAll<HTMLButtonElement>('.cal__arrow')];

    expect(root.querySelector('.cal__title')!.textContent).toContain('Outubro de 2026');
    expect(setas().map((b) => b.disabled)).toEqual([true, false]);

    setas()[1].click();
    await Promise.resolve();
    TestBed.tick();
    expect(root.querySelector('.cal__title')!.textContent).toContain('Novembro de 2026');
    expect(setas().map((b) => b.disabled)).toEqual([false, true]);
    expect(root.querySelector('[data-detalhe] h4')!.textContent).toContain('3 de novembro');
    expect(root.querySelector('[data-detalhe]')!.textContent).toContain('Cancelado');
  });

  it('com um mês só não há setas', async () => {
    expect((await montar()).querySelectorAll('.cal__arrow')).toHaveLength(0);
  });

  it('a legenda diz o significado de cada cor em palavras', async () => {
    const texto = (await montar()).querySelector('.cal__legend')!.textContent!;

    for (const parte of ['Agendado', 'Enviado', 'Pulado ou cancelado', 'Falhou', 'Hoje', 'Prazo']) {
      expect(texto).toContain(parte);
    }
  });
});
