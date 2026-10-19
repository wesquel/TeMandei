import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { testI18n } from '../../testing/i18n';
import { Combobox, OpcaoCombo } from './combobox';

@Component({
  imports: [Combobox],
  template: `
    <app-combobox
      inputId="c"
      rotuloAria="Cliente"
      [opcoes]="opcoes()"
      [selecionadoId]="selecionadoId()"
      [selecionadoRotulo]="selecionadoRotulo()"
      (buscar)="buscas.push($event)"
      (escolher)="escolhidos.push($event)"
      (limpar)="limpou = limpou + 1"
    />
  `,
})
class Host {
  readonly opcoes = signal<OpcaoCombo[]>([
    { id: 'a', rotulo: 'Padaria Pão Nosso', apoio: 'Dona Rita' },
    { id: 'b', rotulo: 'Mercado do Zé' },
  ]);
  readonly selecionadoId = signal('');
  readonly selecionadoRotulo = signal('');
  readonly buscas: string[] = [];
  readonly escolhidos: string[] = [];
  limpou = 0;
}

describe('Combobox', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  let input: HTMLInputElement;

  const root = () => fixture.nativeElement as HTMLElement;
  const options = () => Array.from(root().querySelectorAll<HTMLElement>('[role=option]'));
  const key = async (name: string) => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    await fixture.whenStable();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [Host, testI18n()] });
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    await fixture.whenStable();
    input = root().querySelector('input')!;
  });

  it('é um combobox ARIA fechado até o foco, e o foco abre a lista', async () => {
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(options()).toHaveLength(0);
    input.dispatchEvent(new Event('focus'));
    await fixture.whenStable();
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(options().map((o) => o.textContent)).toEqual(['Padaria Pão NossoDona Rita', 'Mercado do Zé']);
  });

  it('digitar avisa o pai com o texto (que devolve as opções filtradas)', async () => {
    input.value = 'mer';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(host.buscas).toEqual(['mer']);
    host.opcoes.set([{ id: 'b', rotulo: 'Mercado do Zé' }]);
    await fixture.whenStable();
    expect(options()).toHaveLength(1);
  });

  it('setas movem a opção ativa e Enter escolhe, fechando a lista', async () => {
    input.dispatchEvent(new Event('focus'));
    await fixture.whenStable();
    await key('ArrowDown');
    expect(options()[1].classList.contains('combo__option--active')).toBe(true);
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[1].id);
    await key('Enter');
    expect(host.escolhidos).toEqual(['b']);
    expect(options()).toHaveLength(0);
  });

  it('Esc fecha a lista sem escolher', async () => {
    input.dispatchEvent(new Event('focus'));
    await fixture.whenStable();
    await key('Escape');
    expect(options()).toHaveLength(0);
    expect(host.escolhidos).toEqual([]);
  });

  it('clicar numa opção escolhe', async () => {
    input.dispatchEvent(new Event('focus'));
    await fixture.whenStable();
    options()[0].click();
    await fixture.whenStable();
    expect(host.escolhidos).toEqual(['a']);
  });

  it('mexer no texto depois de escolher desfaz a escolha (o campo nunca mostra um nome e vale outro)', async () => {
    host.selecionadoId.set('a');
    host.selecionadoRotulo.set('Padaria Pão Nosso');
    await fixture.whenStable();
    expect(input.value).toBe('Padaria Pão Nosso');
    input.value = 'Padaria Pão Nosso 2';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(host.limpou).toBe(1);
  });

  it('sem opções mostra "nenhum resultado"', async () => {
    host.opcoes.set([]);
    input.dispatchEvent(new Event('focus'));
    await fixture.whenStable();
    expect(root().querySelector('.combo__empty')?.textContent).toContain('Nenhum resultado');
  });
});
