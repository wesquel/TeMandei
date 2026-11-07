# 0014. Landing page estática, lista de fundadores e a raiz do site

Status: aceita

A landing page é a peça de validação da seção 18 da análise: promessa, como funciona, prova, preço e um formulário que
**qualifica** quem entra (tamanho da equipe, faixa de clientes, como cobra hoje, ferramenta atual).

- **HTML estático, sem framework** (`landing/`): carrega rápido em qualquer conexão e é legível por buscadores. Não é um
  terceiro projeto Angular porque não tem estado nem rotas. O `landing/build.mjs` junta os tokens e os componentes do
  design system (`frontend/shared/design`), as fontes hospedadas no projeto e os ícones Material Symbols de `icons.ts` (uma só fonte
  de ícones), e escreve `landing/dist`. JavaScript só para a calculadora, a entrada suave e o formulário; sem ele a página
  continua legível.
- **Nada de fora:** nem fontes, nem estatística, nem anúncio. A CSP da página é `default-src 'self'` e o teste de e2e
  confere que nenhuma requisição sai do próprio domínio.
- **Honestidade sobre o produto:** cada recurso aparece como "Disponível" ou "Chegando". A calculadora usa só os números
  que a pessoa informa e diz que o TeMandei não promete eliminar o tempo gasto. Os números da análise (estimativas) não
  aparecem como fatos. A oferta é a do Plano Fundador da seção 6.1: 5 vagas, 30 dias grátis, 50% de desconto em qualquer plano por 12 meses (ADR 0038, que substituiu o "R$ 49 garantido"; não "para sempre": depois o preço volta ao da tabela, com aviso no 10º mês).
- **Lista de espera:** `POST /api/public/lista-de-espera` grava em `lista_espera` (V8). A tabela não pertence a nenhum
  escritório (sem RLS) e o papel da aplicação só consegue **inserir**; quem lê é o papel de sistema (`make leads`). Resposta
  idêntica para e-mail novo e repetido (não revela quem já se inscreveu), campo escondido para barrar robôs, consentimento
  obrigatório e limite de requisições por IP.
- **Raiz do site:** em desenvolvimento, o gateway (`http://localhost:8000`) serve a landing em `/` e o painel no resto
  (`/entrar`, `/hoje`…). Como a raiz deixou de ser o painel, ele ganhou o endereço `/hoje`, e a landing manda para lá quem
  já tem sessão completa (`/api/auth/me`). Na Fase B a landing vai para o domínio principal e o painel para um subdomínio
  ou caminho próprio, atrás do mesmo proxy.

## Consequências

- `make landing` monta e serve em `http://localhost:4300`; `make leads` mostra quem entrou.
- O e-mail de aviso ao operador a cada inscrição fica para a semana 5, junto com o resto das notificações.
- Antes de divulgar, trocar o texto de consentimento por uma política de privacidade de verdade e conferir com um
  advogado (LGPD); a landing guarda e-mail, nome e WhatsApp.
