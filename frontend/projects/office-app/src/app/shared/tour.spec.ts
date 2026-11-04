import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { testI18n } from '../../testing/i18n';
import { PassoDoTour, Tour } from './tour';

@Component({
  imports: [Tour],
  template: `
    <button id="alvo-a" type="button">A</button>
    <button id="alvo-b" type="button">B</button>
    <app-tour [passos]="passos()" (fechado)="fechou = fechou + 1" />
  `,
})
class Host {
  readonly passos = signal<PassoDoTour[]>([
    { alvo: '#alvo-a', titulo: 'tour.clienteNovo.nome.titulo', texto: 'tour.clienteNovo.nome.texto' },
    { alvo: '#alvo-b', forma: 'circulo', titulo: 'tour.clienteNovo.etiquetas.titulo', texto: 'tour.clienteNovo.etiquetas.texto' },
    { alvo: '#nao-existe', titulo: 'tour.clienteNovo.criar.titulo', texto: 'tour.clienteNovo.criar.texto' },
  ]);
  fechou = 0;
}

function caixa(top: number, left: number, width: number, height: number): DOMRect {
  return { top, left, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

describe('Tour', () => {
  afterEach(() => vi.restoreAllMocks());
  let fixture: ComponentFixture<Host>;
  let host: Host;
  const root = () => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(seletor: string) => root().querySelector<T>(seletor);
  const clicar = async (seletor: string) => {
    q(seletor)!.click();
    await fixture.whenStable();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [Host, testI18n()] });
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    q('#alvo-a')!.getBoundingClientRect = () => caixa(100, 50, 200, 40);
    q('#alvo-b')!.getBoundingClientRect = () => caixa(300, 400, 32, 32);
    await fixture.whenStable();
  });

  it('abre no primeiro passo: balão nomeado, contador, sem Voltar, e o foco vai para o balão', () => {
    const balao = q('.tour__balao')!;
    expect(balao.getAttribute('role')).toBe('dialog');
    expect(balao.getAttribute('aria-modal')).toBe('true');
    expect(q(`#${balao.getAttribute('aria-labelledby')}`)!.textContent).toContain('Comece pelo nome');
    expect(q(`#${balao.getAttribute('aria-describedby')}`)!.textContent).toContain('único campo obrigatório');
    expect(q('.tour__contador')!.textContent).toContain('Passo 1 de 3');
    expect(q('[data-tour-voltar]')).toBeNull();
    expect(document.activeElement).toBe(balao);
  });

  it('o destaque envolve o alvo com uma folga de 6 px', () => {
    const foco = q('.tour__foco')!;
    expect(foco.classList.contains('tour__foco--vazio')).toBe(false);
    expect(foco.style.top).toBe('94px');
    expect(foco.style.left).toBe('44px');
    expect(foco.style.width).toBe('212px');
    expect(foco.style.height).toBe('52px');
  });

  it('alvo alto, sem espaço embaixo nem em cima: o balão vai para o lado, alinhado ao topo do destaque', async () => {
    // o jsdom não mede elementos: o balão passa a ter 360 x 200
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(360);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
    q('#alvo-a')!.getBoundingClientRect = () => caixa(40, 50, 200, 700);
    window.dispatchEvent(new Event('resize'));
    await fixture.whenStable();
    const balao = q('.tour__balao')!;
    // à direita do destaque: o alvo termina em 250 px, mais 6 de folga e 14 de vão
    expect(balao.style.left).toBe('270px');
    expect(balao.style.top).toBe('34px');
  });

  it('Próximo e Voltar andam entre os passos; o círculo vira um quadrado centrado no alvo', async () => {
    await clicar('[data-tour-avancar]');
    expect(q('.tour__contador')!.textContent).toContain('Passo 2 de 3');
    expect(q('[data-tour-voltar]')).not.toBeNull();
    const foco = q('.tour__foco')!;
    expect(foco.classList.contains('tour__foco--circulo')).toBe(true);
    expect(foco.style.width).toBe(foco.style.height);
    expect(foco.style.width).toBe('44px');
    await clicar('[data-tour-voltar]');
    expect(q('.tour__contador')!.textContent).toContain('Passo 1 de 3');
    expect(q('.tour__foco')!.classList.contains('tour__foco--circulo')).toBe(false);
  });

  it('sem o alvo na tela, só escurece tudo e o balão fica no centro', async () => {
    await clicar('[data-tour-avancar]');
    await clicar('[data-tour-avancar]');
    expect(q('.tour__foco')!.classList.contains('tour__foco--vazio')).toBe(true);
    expect(q('.tour__titulo')!.textContent).toContain('Agora é só criar');
  });

  it('o último passo troca Próximo por "Entendi", esconde o Pular e fecha', async () => {
    await clicar('[data-tour-avancar]');
    await clicar('[data-tour-avancar]');
    expect(q('[data-tour-pular]')).toBeNull();
    expect(q('[data-tour-avancar]')!.textContent).toContain('Entendi');
    expect(host.fechou).toBe(0);
    await clicar('[data-tour-avancar]');
    expect(host.fechou).toBe(1);
  });

  it('Pular e Esc fecham', async () => {
    await clicar('[data-tour-pular]');
    expect(host.fechou).toBe(1);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(host.fechou).toBe(2);
  });

  it('o Tab fica preso nos botões do balão, nos dois sentidos', async () => {
    const ultimo = q<HTMLButtonElement>('[data-tour-avancar]')!;
    const primeiro = q<HTMLButtonElement>('[data-tour-pular]')!;
    ultimo.focus();
    const adiante = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    document.dispatchEvent(adiante);
    expect(adiante.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(primeiro);

    const atras = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true });
    document.dispatchEvent(atras);
    expect(atras.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(ultimo);

    q<HTMLElement>('#alvo-a')!.focus();
    const fora = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    document.dispatchEvent(fora);
    expect(document.activeElement).toBe(primeiro);
  });
});
