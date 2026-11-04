import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { testI18n } from '../../testing/i18n';
import { PassoDoTour } from './tour';
import { TourAjuda, marcarTourVisto, tourVisto } from './tour-ajuda';

@Component({
  imports: [TourAjuda],
  template: `<app-tour-ajuda [tourId]="id()" [passos]="passos" [pronto]="pronto()" />`,
})
class Host {
  readonly passos: PassoDoTour[] = [
    { titulo: 'tour.clienteNovo.nome.titulo', texto: 'tour.clienteNovo.nome.texto' },
    { titulo: 'tour.clienteNovo.criar.titulo', texto: 'tour.clienteNovo.criar.texto' },
  ];
  readonly pronto = signal(true);
  readonly id = signal('teste');
}

describe('TourAjuda', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  const root = () => fixture.nativeElement as HTMLElement;
  const botao = () => root().querySelector<HTMLButtonElement>('button[data-tour=ajuda]')!;
  const tour = () => root().querySelector('app-tour');

  const montar = async (pronto = true) => {
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    host.pronto.set(pronto);
    await fixture.whenStable();
  };

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [Host, testI18n()] });
  });
  afterEach(() => vi.restoreAllMocks());

  it('no primeiro acesso abre sozinho e já fica marcado como visto', async () => {
    await montar();
    expect(tour()).not.toBeNull();
    expect(tourVisto('teste')).toBe(true);
  });

  it('mesmo pulado, não abre sozinho de novo; o botão de ajuda abre quando a pessoa quiser', async () => {
    await montar();
    root().querySelector<HTMLButtonElement>('[data-tour-pular]')!.click();
    await fixture.whenStable();
    expect(tour()).toBeNull();
    expect(document.activeElement).toBe(botao());

    fixture.destroy();
    await montar();
    expect(tour()).toBeNull();
    botao().click();
    await fixture.whenStable();
    expect(tour()).not.toBeNull();
  });

  it('só abre sozinho quando a tela está pronta', async () => {
    await montar(false);
    expect(tour()).toBeNull();
    expect(tourVisto('teste')).toBe(false);
    host.pronto.set(true);
    await fixture.whenStable();
    expect(tour()).not.toBeNull();
  });

  it('quando a tela muda de fase e troca o id, cada id tem a sua abertura automática', async () => {
    await montar();
    root().querySelector<HTMLButtonElement>('[data-tour-pular]')!.click();
    await fixture.whenStable();
    expect(tour()).toBeNull();
    host.id.set('outra-fase');
    await fixture.whenStable();
    expect(tour()).not.toBeNull();
    expect(tourVisto('outra-fase')).toBe(true);
    root().querySelector<HTMLButtonElement>('[data-tour-pular]')!.click();
    await fixture.whenStable();
    host.id.set('teste');
    await fixture.whenStable();
    expect(tour()).toBeNull();
  });

  it('o botão tem nome acessível', async () => {
    marcarTourVisto('teste');
    await montar();
    expect(botao().getAttribute('aria-label')).toContain('passo a passo');
    expect(host.passos.length).toBe(2);
  });

  it('sem armazenamento no navegador não abre sozinho nem quebra', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('bloqueado');
    });
    await montar();
    expect(tour()).toBeNull();
    expect(() => marcarTourVisto('teste')).not.toThrow();
    botao().click();
    await fixture.whenStable();
    expect(tour()).not.toBeNull();
  });
});
