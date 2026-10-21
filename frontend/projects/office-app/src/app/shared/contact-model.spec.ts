import { FormBuilder } from '@angular/forms';
import { Contato } from '../core/api';
import { contatoDoForm, contatoEmBranco, entradaDoContato, erroDoContato, novoContatoForm } from './contact-model';

const fb = new FormBuilder().nonNullable;

const contato: Contato = {
  id: 'c1', nome: 'Dona Marta', email: 'marta@x.com', telefone: '+5511912345678', canalPreferido: 'WHATSAPP', principal: true,
  recusouMensagens: false, emailInvalido: false,
};

describe('formulário de contato', () => {
  it('abre um contato existente com o telefone no formato brasileiro', () => {
    const form = novoContatoForm(fb, contato);
    expect(form.controls.telefone.value).toBe('(11) 91234-5678');
    expect(form.controls.canalPreferido.value).toBe('WHATSAPP');
    expect(form.valid).toBe(true);
  });

  it('nome é obrigatório e o contato precisa de e-mail ou telefone', () => {
    const form = novoContatoForm(fb);
    expect(form.controls.nome.invalid).toBe(true);
    form.controls.nome.setValue('Ana');
    expect(form.errors).toEqual({ semCanal: true });
    form.controls.email.setValue('ana@escritorio.com');
    expect(form.valid).toBe(true);
  });

  it('confere o jeito do e-mail e do telefone, mas só quando preenchidos', () => {
    const form = novoContatoForm(fb, { nome: 'Ana' });
    form.controls.email.setValue('sem-arroba');
    expect(form.controls.email.errors).toEqual({ emailInvalido: true });
    form.controls.email.setValue('ana@dominio.com');
    expect(form.controls.email.valid).toBe(true);
    form.controls.telefone.setValue('123');
    expect(form.controls.telefone.errors).toEqual({ telefoneInvalido: true });
    form.controls.telefone.setValue('(11) 91234-5678');
    expect(form.controls.telefone.valid).toBe(true);
    form.controls.telefone.setValue('+55 11 91234-5678');
    expect(form.controls.telefone.valid).toBe(true);
    form.controls.telefone.setValue('(11) 9123x-5678');
    expect(form.controls.telefone.errors).toEqual({ telefoneInvalido: true });
  });

  it('o canal escolhido precisa do dado que ele usa', () => {
    const form = novoContatoForm(fb, { nome: 'Ana', email: 'ana@x.com', telefone: '' });
    form.controls.canalPreferido.setValue('WHATSAPP');
    expect(form.errors).toEqual({ canalSemTelefone: true });
  });

  it('o canal acompanha o que foi preenchido: só telefone vira WhatsApp, só e-mail vira e-mail', () => {
    const form = novoContatoForm(fb, { nome: 'Ana' });
    form.controls.telefone.setValue('(11) 91234-5678');
    expect(form.controls.canalPreferido.value).toBe('WHATSAPP');
    form.controls.telefone.setValue('');
    form.controls.email.setValue('ana@x.com');
    expect(form.controls.canalPreferido.value).toBe('EMAIL');
    // quem tem os dois e escolheu WhatsApp não é trocado
    form.controls.telefone.setValue('(11) 91234-5678');
    form.controls.canalPreferido.setValue('WHATSAPP');
    form.controls.email.setValue('outro@x.com');
    expect(form.controls.canalPreferido.value).toBe('WHATSAPP');
  });

  it('os erros só aparecem depois de a pessoa tocar nos campos', () => {
    const form = novoContatoForm(fb);
    expect(erroDoContato(form, 'nome')).toBeNull();
    form.markAllAsTouched();
    expect(erroDoContato(form, 'nome')).toBe('contatos.erro.nome');
    expect(erroDoContato(form, 'email')).toBe('contatos.erro.semCanal');
    form.controls.email.setValue('x');
    expect(erroDoContato(form, 'email')).toBe('contatos.erro.emailInvalido');
    form.controls.email.setValue('');
    form.controls.telefone.setValue('abc');
    expect(erroDoContato(form, 'telefone')).toBe('contatos.erro.telefoneInvalido');
  });

  it('monta a entrada da API aparada, com vazios virando nulo', () => {
    const form = novoContatoForm(fb, { nome: '  Ana  ', email: ' ', telefone: '(11) 91234-5678', canalPreferido: 'WHATSAPP' });
    expect(contatoDoForm(form)).toEqual({ nome: 'Ana', email: null, telefone: '(11) 91234-5678', canalPreferido: 'WHATSAPP', principal: false, recusouMensagens: false });
  });

  it('reconhece o formulário em branco e devolve um contato salvo como entrada, mudando só o que se pede', () => {
    expect(contatoEmBranco(novoContatoForm(fb))).toBe(true);
    expect(contatoEmBranco(novoContatoForm(fb, { nome: 'Ana' }))).toBe(false);
    expect(entradaDoContato({ ...contato, principal: false }, { principal: true })).toEqual({
      nome: 'Dona Marta', email: 'marta@x.com', telefone: '+5511912345678', canalPreferido: 'WHATSAPP', principal: true, recusouMensagens: false,
    });
  });
});
