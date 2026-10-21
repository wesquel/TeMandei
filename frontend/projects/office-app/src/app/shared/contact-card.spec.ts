import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ClientsApi, Cliente, Contato } from '../core/api';
import { testI18n } from '../../testing/i18n';
import { ContactCard } from './contact-card';

const marta: Contato = {
  id: 'c1', nome: 'Dona Marta', email: 'marta@x.com', telefone: '+5511912345678', canalPreferido: 'WHATSAPP', principal: true,
  recusouMensagens: false, emailInvalido: false,
};
const carlos: Contato = { ...marta, id: 'c2', nome: 'Seu Carlos', telefone: null, canalPreferido: 'EMAIL', principal: false, recusouMensagens: true, emailInvalido: true };

@Component({
  imports: [ContactCard],
  template: `
    <app-contact-card
      [clienteId]="'cli1'"
      [contato]="contato()"
      [unico]="unico()"
      [haOutros]="haOutros()"
      [podeCancelar]="podeCancelar()"
      (atualizado)="eventos.push('atualizado:' + $event.nome)"
      (tornarPrincipal)="eventos.push('principal:' + $event.nome)"
      (remover)="eventos.push('remover:' + $event.nome)"
      (cancelado)="eventos.push('cancelado')"
    />
  `,
})
class Host {
  readonly contato = signal<Contato | null>(marta);
  readonly unico = signal(false);
  readonly haOutros = signal(true);
  readonly podeCancelar = signal(true);
  readonly eventos: string[] = [];
}

describe('ContactCard', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;
  const salvos: unknown[] = [];
  const clienteApi = (nome: string): Cliente => ({ id: 'cli1', nome, etiquetas: [], arquivado: false, contatos: [] });

  const root = () => fixture.nativeElement as HTMLElement;
  const q = <T extends HTMLElement>(selector: string) => root().querySelector<T>(selector)!;
  const botao = (texto: string) => Array.from(root().querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent!.includes(texto))!;
  const tick = () => fixture.whenStable();
  const digitar = async (selector: string, valor: string) => {
    const el = q<HTMLInputElement>(selector);
    el.value = valor;
    el.dispatchEvent(new Event('input'));
    await tick();
  };

  beforeEach(async () => {
    salvos.length = 0;
    TestBed.configureTestingModule({
      imports: [Host, testI18n()],
      providers: [
        {
          provide: ClientsApi,
          useValue: {
            updateContact: async (_c: string, _id: string, body: { nome: string }) => (salvos.push(body), clienteApi(body.nome)),
            addContact: async (_c: string, body: { nome: string }) => (salvos.push(body), clienteApi(body.nome)),
          },
        },
      ],
    });
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    await tick();
  });

  it('mostra quem é, como é avisado e os selos', async () => {
    const texto = root().textContent!;
    expect(texto).toContain('Dona Marta');
    expect(texto).toContain('marta@x.com');
    expect(texto).toContain('(11) 91234-5678');
    expect(texto).toContain('avisar por aqui');
    expect(texto).toContain('Principal');
    host.contato.set(carlos);
    await tick();
    expect(root().textContent).toContain('Não quer mensagens');
    expect(root().textContent).toContain('E-mail devolveu');
    expect(root().textContent).not.toContain('(11)');
  });

  it('o principal é um botão de rádio: o marcado já é o principal e os outros oferecem "Tornar principal"', async () => {
    expect(q<HTMLInputElement>('input[type=radio]').checked).toBe(true);
    expect(root().textContent).toContain('Contato principal');
    host.contato.set(carlos);
    await tick();
    const radio = q<HTMLInputElement>('input[type=radio]');
    expect(radio.checked).toBe(false);
    expect(root().textContent).toContain('Tornar principal');
    radio.click();
    await tick();
    expect(host.eventos).toEqual(['principal:Seu Carlos']);
  });

  it('com um contato só não há o que escolher: sem rádio', async () => {
    host.unico.set(true);
    await tick();
    expect(root().querySelector('input[type=radio]')).toBeNull();
    expect(root().textContent).toContain('Principal');
  });

  it('"Remover" avisa o pai com o contato (quem confirma é a tela)', async () => {
    botao('Remover').click();
    await tick();
    expect(host.eventos).toEqual(['remover:Dona Marta']);
  });

  it('Editar abre o formulário no cartão, com o telefone formatado, e Esc cancela sem chamar a API', async () => {
    botao('Editar').click();
    await tick();
    expect(q<HTMLInputElement>('input[type=tel]').value).toBe('(11) 91234-5678');
    expect(root().textContent).toContain('Editar Dona Marta');
    await digitar('input[type=text]', 'Outro nome');
    root().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    q('app-contact-card').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick();
    expect(root().textContent).toContain('Dona Marta');
    expect(root().querySelector('input[type=text]')).toBeNull();
    expect(salvos).toEqual([]);
  });

  it('salvar com erro mostra a mensagem do campo e não chama a API; corrigido, salva e avisa o pai', async () => {
    botao('Editar').click();
    await tick();
    await digitar('input[type=email]', 'sem-arroba');
    botao('Salvar contato').click();
    await tick();
    expect(root().textContent).toContain('Esse e-mail não parece certo');
    expect(q('input[type=email]').getAttribute('aria-invalid')).toBe('true');
    expect(salvos).toEqual([]);

    await digitar('input[type=email]', 'marta@nova.com');
    botao('Salvar contato').click();
    await tick();
    expect(salvos).toHaveLength(1);
    expect(host.eventos).toEqual(['atualizado:Dona Marta']);
    expect(root().querySelector('input[type=text]')).toBeNull();
  });

  it('o cartão de contato novo nasce aberto, pergunta se vira o principal (quando há outros) e pode ser cancelado', async () => {
    host.contato.set(null);
    await tick();
    expect(root().textContent).toContain('Novo contato');
    expect(root().textContent).toContain('Tornar este o contato principal');
    botao('Cancelar').click();
    await tick();
    expect(host.eventos).toEqual(['cancelado']);

    host.haOutros.set(false);
    host.podeCancelar.set(false);
    await tick();
    expect(root().textContent).toContain('Este será o contato principal');
    expect(root().textContent).not.toContain('Tornar este o contato principal');
    expect(botao('Cancelar')).toBeUndefined();
  });

  it('o contato novo só é adicionado com nome e um jeito de ser avisado', async () => {
    host.contato.set(null);
    await tick();
    botao('Adicionar contato').click();
    await tick();
    expect(root().textContent).toContain('Informe o nome do contato.');
    expect(salvos).toEqual([]);
    await digitar('input[type=text]', 'Rafael');
    await digitar('input[type=email]', 'rafael@x.com');
    botao('Adicionar contato').click();
    await tick();
    expect(salvos).toHaveLength(1);
    expect(host.eventos).toEqual(['atualizado:Rafael']);
  });
});
