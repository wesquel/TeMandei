# 0001. Página do cliente final como projeto Angular separado

Status: aceita

Projeto `client-page` no mesmo workspace, componentes standalone, sem Material e sem Router, dicionário de textos simples, orçamento de ~120 KB gzip (verificado no build). Medir na tarefa 3.10; se estourar, reescrever só essa página em Preact ou TypeScript puro.

**Por quê:** o cliente final usa celular simples em 4G fraco; uma rota lazy dentro do app do escritório carregaria o núcleo compartilhado e misturaria interceptors de sessão com uma página que não pode ter sessão nem rastreadores.
