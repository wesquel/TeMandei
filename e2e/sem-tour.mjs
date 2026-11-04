/*
 * Os passos a passo (todas as telas do painel do contador) abrem sozinhos no primeiro acesso e
 * cobririam a tela. Os fluxos que não os testam chegam com eles "visto" (a marca fica no armazenamento do navegador, ver
 * shared/tour-ajuda.ts); só o flow-tour.mjs os vê de verdade.
 *   const admin = await (await semTour(await browser.newContext({ ... }))).newPage();
 */
export const TOURS = ['cliente-novo', 'cliente-importar', 'modelos-lista', 'modelo-novo', 'modelo-editor', 'minha-conta', 'configuracoes', 'assinatura',
  'solicitacoes-lista', 'solicitacao-nova', 'solicitacao', 'hoje', 'recorrencias', 'equipe', 'clientes-lista', 'cliente-editar', 'modelo-leitura'];

export async function semTour(context) {
  await context.addInitScript((ids) => {
    try {
      for (const id of ids) localStorage.setItem(`temandei.tour.${id}`, '1');
    } catch { /* página sem armazenamento (about:blank): nada a marcar */ }
  }, TOURS);
  return context;
}
