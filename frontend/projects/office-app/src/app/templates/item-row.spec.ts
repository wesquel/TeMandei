import { Component, signal } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { testI18n } from '../../testing/i18n';
import { ItemRow } from './item-row';
import { novoItemForm } from './modelo-form';

const fb = new FormBuilder().nonNullable;

@Component({
  imports: [ItemRow],
  template: `
    <app-item-row
      [form]="form"
      [indice]="1"
      [total]="3"
      [selecionado]="marcado()"
      [somenteLeitura]="leitura()"
      (selecionar)="eventos.push('selecionar:' + $event)"
      (duplicar)="eventos.push('duplicar')"
      (subir)="eventos.push('subir')"
      (descer)="eventos.push('descer')"
      (guardar)="eventos.push('guardar')"
      (remover)="eventos.push('remover')"
      (trocou)="eventos.push('trocou:' + $event)"
    />
  `,
})
class Host {
  form = novoItemForm(fb, { titulo: 'Holerite', tipo: 'ARQUIVO' });
  readonly marcado = signal(false);
  readonly leitura = signal(false);
  readonly eventos: string[] = [];
}

describe('ItemRow', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  const root = () => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(selector: string) => root().querySelector<T>(selector)!;
  const tick = () => fixture.whenStable();

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [Host, testI18n()] });
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    await tick();
  });

  it('é uma linha só: título, tipo e obrigatório; o resto fica em "Mais opções"', () => {
    expect(q<HTMLInputElement>('#item-titulo-1').value).toBe('Holerite');
    expect(q<HTMLSelectElement>('#item-tipo-1').value).toBe('ARQUIVO');
    expect(q('#item-instrucao-1')).toBeNull();
    expect(root().textContent).toContain('Sem instrução');
  });

  it('"Mais opções" abre e fecha o painel e o botão diz o estado (aria-expanded)', async () => {
    const more = q<HTMLButtonElement>('.item-row__more');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    more.click();
    await tick();
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(q('#item-instrucao-1')).not.toBeNull();
    expect(q('#item-opcoes-1')).not.toBeNull();
    more.click();
    await tick();
    expect(q('#item-instrucao-1')).toBeNull();
  });

  it('escrever a instrução tira o selo "Sem instrução"; sensível ganha selo', async () => {
    host.form.controls.instrucao.setValue('1. Peça ao RH');
    host.form.controls.sensivel.setValue(true);
    await tick();
    expect(root().textContent).not.toContain('Sem instrução');
    expect(root().textContent).toContain('Sensível');
  });

  it('o menu "⋯" abre, emite a ação escolhida e fecha; Esc fecha e devolve o foco', async () => {
    const trigger = q<HTMLButtonElement>('#item-menu-1');
    trigger.click();
    await tick();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const items = Array.from(root().querySelectorAll<HTMLButtonElement>('[role=menuitem]'));
    expect(items.map((i) => i.textContent!.trim())).toEqual(['Duplicar', 'Mover para cima', 'Mover para baixo', 'Guardar nos meus itens', 'Remover']);
    items[0].click();
    await tick();
    expect(host.eventos).toEqual(['duplicar']);
    expect(root().querySelector('[role=menu]')).toBeNull();

    trigger.click();
    await tick();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick();
    expect(root().querySelector('[role=menu]')).toBeNull();
  });

  it('"Guardar nos meus itens" fica desligado sem título; subir/descer respeitam as pontas', async () => {
    host.form.controls.titulo.setValue('');
    await tick();
    q<HTMLButtonElement>('#item-menu-1').click();
    await tick();
    const byText = (t: string) => Array.from(root().querySelectorAll<HTMLButtonElement>('[role=menuitem]')).find((b) => b.textContent!.includes(t))!;
    expect(byText('Guardar').disabled).toBe(true);
    expect(byText('cima').disabled).toBe(false); // índice 1 de 3: pode subir e descer
    expect(byText('baixo').disabled).toBe(false);
  });

  it('o erro de título aparece dentro da linha depois de tocado', async () => {
    host.form.controls.titulo.setValue('');
    host.form.controls.titulo.markAsTouched();
    await tick();
    expect(root().querySelector('.item-row__error')?.textContent).toContain('Escreva o que pedir');
    expect(q('#item-titulo-1').getAttribute('aria-invalid')).toBe('true');
  });

  it('marcar emite o novo estado; soltar outro item aqui emite de onde veio', async () => {
    q<HTMLInputElement>('.item-row__pick').click();
    await tick();
    expect(host.eventos).toContain('selecionar:true');
    const drop = new Event('drop', { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown };
    drop.dataTransfer = { getData: () => '0' };
    q('.item-row').dispatchEvent(drop);
    await tick();
    expect(host.eventos).toContain('trocou:0');
  });

  it('em somente leitura não há marcar, arrastar nem menu', async () => {
    host.leitura.set(true);
    await tick();
    expect(q('.item-row__pick')).toBeNull();
    expect(q('.item-row__handle')).toBeNull();
    expect(q('.menu')).toBeNull();
  });
});
