# video-estilo · kit visual do vídeo tutorial do TeMandei

Peças (todas em 1920×1080, 30 fps, H.264, tema claro):

- `estilo.mjs cartela` · abertura, intervalo ("Dois dias depois…", digitado) e fechamento, com brilhos suaves.
- `estilo.mjs painel` · gravação do painel/Mailpit dentro de uma janela flutuante, com zooms suaves (`--zooms`).
- `estilo.mjs celular` · gravação 390×844 dentro de um aparelho segurado por uma mão (arte própria em `mao.svg.mjs`).
- `cursorInit()`, `toqueInit()`, `marcador()` · para usar durante a gravação com Playwright.

Prova rápida: `cd e2e && node video-estilo/demo.mjs` gera `video-estilo/demo-saida/previa-estilo.mp4` com telas SIMULADAS.

Cores: `tema.json` (provisórias; troque pelas do front). Depois de mudar o tema: `node video-estilo/estilo.mjs imagens`.
Cache de imagens: `video-estilo/.cache/` (fora do git).
Requisitos: Node 18+, Playwright em `e2e/node_modules`, ffmpeg/ffprobe no PATH (6.x ou 7+, detectado sozinho).
Instruções completas para o Claude Code: `docs/prompt-video-adendo-estilo.md`.
