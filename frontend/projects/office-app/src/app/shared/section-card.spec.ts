import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { testI18n } from '../../testing/i18n';
import { SectionCard } from './section-card';

@Component({
  imports: [SectionCard],
  template: `
    <app-section-card title="Escritório" description="Nome e fuso" cartao="escritorio" [dirty]="dirty()" [saving]="saving()" [editavel]="editavel()" (save)="salvou = salvou + 1">
      <span cardBadge>Admin</span>
      <p id="conteudo">campos</p>
    </app-section-card>
  `,
})
class Host {
  readonly dirty = signal(false);
  readonly saving = signal(false);
  readonly editavel = signal(true);
  salvou = 0;
}

describe('SectionCard', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  const root = () => fixture.nativeElement as HTMLElement;
  const button = () => root().querySelector<HTMLButtonElement>('button[type=submit]');
  const submit = async () => {
    root().querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [Host, testI18n()] });
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('mostra título, descrição, selo e conteúdo, ligados ao título (região nomeada)', () => {
    expect(root().querySelector('h2')?.textContent).toBe('Escritório');
    expect(root().textContent).toContain('Nome e fuso');
    expect(root().querySelector('.section-card__badge')?.textContent).toContain('Admin');
    expect(root().querySelector('#conteudo')).not.toBeNull();
    const form = root().querySelector('form')!;
    expect(form.getAttribute('aria-labelledby')).toBe(root().querySelector('h2')!.id);
    expect(form.getAttribute('data-cartao')).toBe('escritorio');
  });

  it('o Salvar só fica ativo quando algo mudou, e então avisa das alterações não salvas', async () => {
    expect(button()!.disabled).toBe(true);
    expect(root().querySelector('[data-nao-salvo]')).toBeNull();
    host.dirty.set(true);
    await fixture.whenStable();
    expect(button()!.disabled).toBe(false);
    expect(root().querySelector('[data-nao-salvo]')).not.toBeNull();
  });

  it('enviar só emite save quando há alteração e não está salvando', async () => {
    await submit();
    expect(host.salvou).toBe(0);
    host.dirty.set(true);
    await fixture.whenStable();
    await submit();
    expect(host.salvou).toBe(1);
    host.saving.set(true);
    await fixture.whenStable();
    expect(button()!.disabled).toBe(true);
    expect(button()!.textContent).toContain('Salvando');
    await submit();
    expect(host.salvou).toBe(1);
  });

  it('sem "editavel" não há rodapé', async () => {
    host.editavel.set(false);
    await fixture.whenStable();
    expect(button()).toBeNull();
  });
});
