import { AbstractControl, FormControl, FormGroup, NonNullableFormBuilder, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { Canal, Contato, ContatoEntrada } from '../core/api';
import { formatarTelefone } from './phone';

/** Formulário de um contato: o mesmo para criar o primeiro contato junto do cliente, adicionar outro e editar um existente. */
export type ContatoForm = FormGroup<{
  nome: FormControl<string>;
  email: FormControl<string>;
  telefone: FormControl<string>;
  canalPreferido: FormControl<Canal>;
  principal: FormControl<boolean>;
  recusouMensagens: FormControl<boolean>;
}>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** E-mail é opcional, mas, se vier, tem de parecer um e-mail. */
const emailOpcional: ValidatorFn = (c: AbstractControl): ValidationErrors | null => {
  const v = String(c.value ?? '').trim();
  return v === '' || EMAIL.test(v) ? null : { emailInvalido: true };
};

/** Telefone é opcional; com DDD tem de 10 a 11 dígitos (ou 12 a 13 com o 55 na frente). O servidor confere de novo. */
const telefoneOpcional: ValidatorFn = (c: AbstractControl): ValidationErrors | null => {
  const v = String(c.value ?? '').trim();
  if (v === '') {
    return null;
  }
  const digitos = v.replace(/\D/g, '').length;
  return /^[\d\s()+\-.]+$/.test(v) && digitos >= 10 && digitos <= 13 ? null : { telefoneInvalido: true };
};

/** O contato precisa de um jeito de ser avisado, e o canal escolhido precisa do dado que ele usa. */
const canalCoerente: ValidatorFn = (g: AbstractControl): ValidationErrors | null => {
  const email = String(g.get('email')?.value ?? '').trim();
  const telefone = String(g.get('telefone')?.value ?? '').trim();
  const canal = g.get('canalPreferido')?.value as Canal;
  if (email === '' && telefone === '') {
    return { semCanal: true };
  }
  if (canal === 'EMAIL' && email === '') {
    return { canalSemEmail: true };
  }
  if (canal === 'WHATSAPP' && telefone === '') {
    return { canalSemTelefone: true };
  }
  return null;
};

export function novoContatoForm(fb: NonNullableFormBuilder, contato?: Partial<Contato> | null): ContatoForm {
  const form = fb.group(
    {
      nome: [contato?.nome ?? '', [Validators.required, Validators.maxLength(120)]],
      email: [contato?.email ?? '', [emailOpcional]],
      telefone: [formatarTelefone(contato?.telefone ?? ''), [telefoneOpcional]],
      canalPreferido: [(contato?.canalPreferido ?? 'EMAIL') as Canal],
      principal: [contato?.principal ?? false],
      recusouMensagens: [contato?.recusouMensagens ?? false],
    },
    { validators: [canalCoerente] },
  );
  // Quem só tem telefone é avisado pelo WhatsApp, e quem só tem e-mail, por e-mail: o canal acompanha o que foi preenchido.
  const acompanhar = () => {
    const email = form.controls.email.value.trim();
    const telefone = form.controls.telefone.value.trim();
    const canal = form.controls.canalPreferido.value;
    if (canal === 'EMAIL' && email === '' && telefone !== '') {
      form.controls.canalPreferido.setValue('WHATSAPP');
    } else if (canal === 'WHATSAPP' && telefone === '' && email !== '') {
      form.controls.canalPreferido.setValue('EMAIL');
    }
  };
  form.controls.email.valueChanges.subscribe(acompanhar);
  form.controls.telefone.valueChanges.subscribe(acompanhar);
  return form;
}

export type CampoDoContato = 'nome' | 'email' | 'telefone' | 'canal';

/** A chave do texto do erro que vale mostrar embaixo de um campo, ou nada. Só aparece depois de a pessoa tocar no campo ou tentar salvar. */
export function erroDoContato(form: ContatoForm, campo: CampoDoContato): string | null {
  const c = form.controls;
  switch (campo) {
    case 'nome':
      return c.nome.touched && c.nome.invalid ? 'contatos.erro.nome' : null;
    case 'email':
      if (c.email.touched && c.email.errors?.['emailInvalido']) {
        return 'contatos.erro.emailInvalido';
      }
      return form.touched && form.errors?.['semCanal'] && c.email.touched ? 'contatos.erro.semCanal' : null;
    case 'telefone':
      return c.telefone.touched && c.telefone.errors?.['telefoneInvalido'] ? 'contatos.erro.telefoneInvalido' : null;
    case 'canal':
      if (!form.touched) {
        return null;
      }
      return form.errors?.['canalSemEmail'] ? 'contatos.erro.canalSemEmail' : form.errors?.['canalSemTelefone'] ? 'contatos.erro.canalSemTelefone' : null;
  }
}

/** O nome já foi preenchido, ou o formulário todo está em branco? Serve ao primeiro contato opcional de um cliente novo. */
export function contatoEmBranco(form: ContatoForm): boolean {
  const c = form.controls;
  return c.nome.value.trim() === '' && c.email.value.trim() === '' && c.telefone.value.trim() === '';
}

export function contatoDoForm(form: ContatoForm): ContatoEntrada {
  const v = form.getRawValue();
  return {
    nome: v.nome.trim(),
    email: v.email.trim() || null,
    telefone: v.telefone.trim() || null,
    canalPreferido: v.canalPreferido,
    principal: v.principal,
    recusouMensagens: v.recusouMensagens,
  };
}

/** Os dados de um contato já salvo como `ContatoEntrada` (para mudar só um campo, como o "principal", sem perder o resto). */
export function entradaDoContato(c: Contato, mudancas: Partial<ContatoEntrada> = {}): ContatoEntrada {
  return {
    nome: c.nome,
    email: c.email,
    telefone: c.telefone,
    canalPreferido: c.canalPreferido,
    principal: c.principal,
    recusouMensagens: c.recusouMensagens,
    ...mudancas,
  };
}
