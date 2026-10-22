import { FormBuilder, Validators } from '@angular/forms';
import { senhasIguais } from './password-match';

const fb = new FormBuilder().nonNullable;
const novo = () => fb.group({ senha: ['', Validators.required], repetir: ['', Validators.required] }, { validators: senhasIguais });

describe('confirmação de senha', () => {
  it('só aceita quando as duas senhas são iguais', () => {
    const form = novo();
    form.setValue({ senha: 'Cafe-com-leite-2026', repetir: 'Cafe-com-leite-2025' });
    expect(form.hasError('senhasDiferentes')).toBe(true);
    expect(form.valid).toBe(false);
    form.controls.repetir.setValue('Cafe-com-leite-2026');
    expect(form.hasError('senhasDiferentes')).toBe(false);
    expect(form.valid).toBe(true);
  });

  it('reavalia quando a primeira senha muda depois da confirmação', () => {
    const form = novo();
    form.setValue({ senha: 'abc', repetir: 'abc' });
    expect(form.valid).toBe(true);
    form.controls.senha.setValue('abcd');
    expect(form.hasError('senhasDiferentes')).toBe(true);
  });

  it('confirmação vazia não é "diferente": quem reclama é o campo obrigatório', () => {
    const form = novo();
    form.controls.senha.setValue('abc');
    expect(form.hasError('senhasDiferentes')).toBe(false);
    expect(form.controls.repetir.hasError('required')).toBe(true);
  });
});
