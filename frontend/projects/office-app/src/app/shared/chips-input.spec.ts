import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { testI18n } from '../../testing/i18n';
import { ChipsInput } from './chips-input';

@Component({
  imports: [ChipsInput],
  template: `<app-chips-input inputId="t" [(value)]="chips" [commaCommits]="comma()" [maxItems]="max()" [sugestoes]="sugestoes()" />`,
})
class Host {
  readonly chips = signal<string[]>([]);
  readonly comma = signal(true);
  readonly max = signal(10);
  readonly sugestoes = signal<string[]>([]);
}

describe('ChipsInput', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;

  const root = () => fixture.nativeElement as HTMLElement;
  const input = () => root().querySelector<HTMLInputElement>('input')!;
  const type = async (text: string) => {
    input().value = text;
    input().dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };
  const key = async (name: string) => {
    input().dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    await fixture.whenStable();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [Host, testI18n()] });
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('Enter e vírgula criam a etiqueta e esvaziam o campo', async () => {
    await type('vip');
    await key('Enter');
    await type('mensal');
    await key(',');
    expect(host.chips()).toEqual(['vip', 'mensal']);
    expect(input().value).toBe('');
  });

  it('ignora repetida (sem diferenciar maiúscula) e vazia', async () => {
    await type('Vip');
    await key('Enter');
    await type('vip');
    await key('Enter');
    await type('   ');
    await key('Enter');
    expect(host.chips()).toEqual(['Vip']);
  });

  it('sem vírgula como separador, a frase com vírgula fica inteira', async () => {
    host.comma.set(false);
    await fixture.whenStable();
    await type('Não tenho plano, nem seguro');
    await key('Enter');
    expect(host.chips()).toEqual(['Não tenho plano, nem seguro']);
  });

  it('Backspace com o campo vazio apaga a última e o × apaga a escolhida', async () => {
    host.chips.set(['a', 'b', 'c']);
    await fixture.whenStable();
    await key('Backspace');
    expect(host.chips()).toEqual(['a', 'b']);
    root().querySelector<HTMLButtonElement>('.chip button')!.click();
    await fixture.whenStable();
    expect(host.chips()).toEqual(['b']);
  });

  it('respeita o limite: ao chegar nele o campo some', async () => {
    host.max.set(2);
    host.chips.set(['a']);
    await fixture.whenStable();
    await type('b');
    await key('Enter');
    expect(host.chips()).toEqual(['a', 'b']);
    expect(root().querySelector('input')).toBeNull();
  });

  it('com sugestões vira lista: filtra sem acento, oferece criar e escolhe pela seta', async () => {
    host.sugestoes.set(['Mensal', 'Anual', 'Simples Nacional']);
    await fixture.whenStable();
    input().dispatchEvent(new Event('focus'));
    await fixture.whenStable();
    expect(input().getAttribute('role')).toBe('combobox');
    await type('simples');
    const options = Array.from(root().querySelectorAll('[role=option]')).map((o) => o.textContent!.trim());
    expect(options).toEqual(['Simples Nacional', 'Criar "simples"']);
    await key('ArrowDown');
    await key('Enter');
    expect(host.chips()).toEqual(['Simples Nacional']);
  });
});
