# 0001. Página do cliente final como projeto Angular separado

Status: aceita

Projeto `client-page` no mesmo workspace, componentes standalone, sem Material e sem Router, dicionário de textos simples, orçamento de ~120 KB gzip (verificado no build). Medir na tarefa 3.10; se estourar, reescrever só essa página em Preact ou TypeScript puro.

**Medição (tarefa 3.10, 2026-10-16):** build de produção, CPU 4x, tela de 375 px, pedido IRPF com 12 itens. 4G lento (1,6 Mbps, 150 ms): itens visíveis em 1,5 s. 3G lento (400 kbps, 400 ms): 3,5 s. Rede: 56 KB de código e dados (gzip) + 23 KB de fontes, 1 arquivo JavaScript. Dentro do orçamento com folga: **a página continua em Angular** e o plano B não é necessário. `make measure` repete a medição e falha se passar de 120 KB ou dos tempos limite.

**Por quê:** o cliente final usa celular simples em 4G fraco; uma rota lazy dentro do app do escritório carregaria o núcleo compartilhado e misturaria interceptors de sessão com uma página que não pode ter sessão nem rastreadores.
