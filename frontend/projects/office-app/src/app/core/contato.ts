/** Caixa de contato humana do TeMandei (a mesma que recebe as respostas dos e-mails da plataforma). */
export const CONTATO_EMAIL = 'contato@temandei.com.br';

/** Link `mailto:` para a caixa de contato, com o assunto já preenchido. */
export function contatoLink(assunto: string): string {
  return `mailto:${CONTATO_EMAIL}?subject=${encodeURIComponent(assunto)}`;
}
