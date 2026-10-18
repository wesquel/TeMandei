# Melhorias futuras

Ideias já analisadas e **não feitas**, fora da Fase B (nuvem). Cada item diz o problema, o que fazer e uma estimativa. A ordem dentro de
cada bloco é a de prioridade sugerida. Quando um item for feito, mova para o `TAREFAS_POR_SEMANA.md` ou marque aqui como feito.

---

## 1. Tela de modelos (`/modelos/novo` e `/modelos/:id`): tornar a criação rápida

**Problema (usabilidade, não velocidade):** hoje, para um modelo útil com 6 itens, a pessoa faz umas 30 interações e rola mais de
3.000 px. A página abre com 31 campos; os 6 lembretes padrão ocupam ~900 px antes do primeiro item; cada item vem aberto com 8 campos
(a maioria opcional); "Novo modelo" ignora a biblioteca; Salvar fica no fim da página; depois de salvar ainda é preciso ir a outra
tela para pedir os documentos. **Meta: criar um modelo em cerca de 1 minuto, partindo de algo pronto e digitando o mínimo.**

Observações da análise (18/10/2026):
- O "Voltar" sem seta existe em `template-edit-page`, `client-form-page` e `client-import-page`; só `request-detail-page` e
  `simulation-page` usam `.back-link` com `arrow_back`.
- Lembretes confusos: "Contar a partir de" + "Dias" com número negativo (`-1` = um dia antes); seis cartões iguais sem frase que
  explique; ordem não cronológica e sem validação de repetidos; a tela não conta as regras reais (só dia útil, janela de horário do
  escritório, recua fim de semana para a sexta quando é antes do prazo, limite de 5 por contato por semana, para ao concluir);
  "Avisar o contador" não diz que é o passo que avisa quando o cliente segue em silêncio.
- A biblioteca de 35 itens (V5/V9, com passo a passo, "por que pedimos", exemplo e opções de "não se aplica") só serve dentro dos
  modelos prontos; não dá para pegar um item avulso.

### Plano (ordem de entrega sugerida: C, depois A e B juntas, depois E, por fim D)

| Entrega | O que é | Tempo |
|---|---|---|
| **C. Itens de base** | Tabela `item_base` (migração) com os itens da biblioteca sem repetição, mais os que faltarem (uns 40 a 60), marcados "a revisar por contador". Endpoint `GET /api/modelos/itens-base?categoria=&busca=`. Depois: "Salvar este item nos meus itens" (biblioteca própria do escritório). | ~10 h + revisão do contador |
| **A. Partir de algo pronto** | Tela abre com "Partir de um modelo da biblioteca / Copiar um dos meus / Em branco". Escolher a categoria traz prazo, lembretes e uma lista sugerida de itens **já marcada** (a pessoa desmarca). Lembretes ficam em **uma linha-resumo** com predefinições (Sem lembretes, Suave, Padrão, Intensivo) e "Personalizar". | ~8 h |
| **B. Adição rápida e itens compactos** | Linha de adição no topo (digita, vê sugestões da biblioteca e dos itens que o escritório já usou, Enter e o item entra completo; o foco fica na linha). **Colar uma lista** (uma linha = um item, tipo Arquivo e obrigatório por padrão). Janela da biblioteca de itens com busca, filtro e várias marcas. Cada item vira uma linha (arrastar, título editável ali, tipo, obrigatório ligado/desligado, menu "⋯" com duplicar/remover/mais opções); instrução, "por que", exemplo, sensível e "não se aplica" em "Mais opções" (selo discreto quando falta instrução). Marcar vários e mudar obrigatório/opcional ou apagar. | ~12 h |
| **E. Fechar o fluxo** | Barra fixa no rodapé com Salvar (Ctrl+Enter), **"Salvar e pedir agora"** (abre a nova solicitação com este modelo), rascunho guardado no navegador, aviso de alterações não salvas, erro dentro do item que o causou e rolagem até o primeiro erro, prévia "Como o cliente vê", `app-back-link` (seta + texto) nas três telas. | ~5 h |
| **D. Lembretes legíveis** | Ao personalizar, cada passo é uma frase editável ("[2] dias depois da criação", "no dia do prazo", "[1] dia antes do prazo"), sem negativo; internamente continua `ref`/`dias` (a API não muda); ordem cronológica; último passo "Se ainda não respondeu, avisar você"; **prévia com datas reais** ("criando segunda 19/10 com prazo 26/10, saem em…") por um endpoint de prévia que reaproveita o `ReminderPlanner` (sem duplicar a regra de dia útil no navegador); nota fixa com as regras. | ~8 h |

Total: ~43 h + revisão dos itens de base.

**Decisões pendentes do usuário:**
1. Itens de base: biblioteca global curada por nós (recomendado) ou cada escritório monta a sua?
2. Quem revisa os ~40 a 60 itens novos (rascunho por mim, revisão de contador)?
3. A lista sugerida por categoria já vem marcada (recomendado, menos cliques) ou desmarcada?
4. "Salvar e pedir agora" faz sentido, ou salvar só salva?

**Cuidados ao implementar:** manter os seletores do `flow-office` (`#item-tipo-8`, chips do modelo "fatura") e do `flow-requests`, ou
ajustá-los junto; medir antes e depois (altura da página, nº de campos, tempo com 30 itens); novo fluxo e2e (criar do zero com item da
biblioteca, lembrete personalizado e prévia, conferir na página do cliente).

---

## 2. Pendências de produto antes de um piloto real

- **Revisão externa:** advogado nos textos legais (hoje rascunho) e contador nos modelos; preços e limites dos planos são provisórios.
- **Backup agendado:** `make backup` existe, mas ninguém o roda sozinho; a cópia para fora da máquina é manual; restaurar **um único
  escritório** não tem ferramenta pronta (`docs/runbooks/backup-e-restauracao.md`).
- **HEIC em iPhone de verdade:** só a assinatura do arquivo e o fluxo emulado foram testados.
- **Troca de e-mail pela tela:** um e-mail digitado errado no cadastro só se corrige pelo banco.
- **Plano de incidente:** preencher contatos, advogado e encarregado (hoje entre colchetes) e ensaiar o cenário "link vazado".

## 3. Pequenas lacunas conhecidas

- E-mail ao operador quando alguém entra na lista de espera; texto de LGPD no formulário da landing.
- "Dispensar" o checklist de onboarding vale só para aquele navegador; o onboarding só vai aos administradores que existiam quando a
  mensagem entrou na fila.
- O pacote da `client-page` cresceu ~4 KB com os ícones: dá para separar os ícones do pacote.
- Rastros de exceção de erro de banco podem trazer valores de linha no log (documentado, não mitigado).
- O combobox (campo único que lista e busca) cobre cliente e etiqueta; os selects de modelo e de recorrência ainda são nativos.
- A proteção do "último administrador ativo" ao desativar usuário não tem teste (só alcançável pelo próprio administrador, que já é barrado).
- Imagem de pré-visualização para compartilhar links (WhatsApp, redes): depende do endereço público definitivo.

## 4. Qualidade que ainda não foi coberta

- Testes de componente do Angular (hoje só e2e).
- Auditoria de acessibilidade com leitor de tela de verdade (NVDA/VoiceOver); o padrão ARIA foi seguido, mas não testado com eles.
- Repetir o k6 fora da máquina de desenvolvimento: os números de estresse (25 clientes) são pouco confiáveis ali.
- Ensaio completo do plano de incidente de 24 horas (entra no checklist da Fase B).
