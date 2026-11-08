// Auxiliares do gravar-video.mjs que não dependem do navegador gravando.
import { FONTES } from './video-estilo/estilo.mjs';

/**
 * Página clara que mostra a primeira página de um PDF (renderizada com pdf.js). O leitor de PDF do Chromium é cinza-escuro e
 * sairia como uma tela escura no vídeo; aqui o mesmo conteúdo aparece sobre o fundo claro do tema. Seta window.__pronto = true ao terminar.
 */
export function paginaProtocolo(pdfBase64) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Protocolo</title><style>${FONTES}
  *{box-sizing:border-box}html,body{margin:0}body{background:#F4F5FA;font-family:Roboto,system-ui,sans-serif;color:#1F2133;height:100vh;display:flex;align-items:center;justify-content:center}
  .jan{background:#fff;border:1px solid #E1E4EE;border-radius:16px;box-shadow:0 24px 70px rgba(27,34,80,.12);overflow:hidden}
  .topo{display:flex;align-items:center;gap:14px;padding:16px 26px;border-bottom:1px solid #E1E4EE;background:#EEF0F7;font-size:20px;font-weight:500}
  .topo small{color:#565A74;font-weight:400;font-size:15px}
  .corpo{padding:22px 40px 28px;background:#EEF0F7}canvas{display:block;background:#fff;box-shadow:0 6px 26px rgba(27,34,80,.16);max-height:690px;width:auto;height:690px}
  </style></head><body><div class="jan"><div class="topo">Protocolo (PDF) <small>primeira página</small></div><div class="corpo"><canvas id="c"></canvas></div></div>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
  <script>
   (async () => {
     pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
     const bin = atob('${pdfBase64}'); const dados = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) dados[i] = bin.charCodeAt(i);
     const doc = await pdfjsLib.getDocument({ data: dados }).promise;
     const pg = await doc.getPage(1);
     const vp = pg.getViewport({ scale: 2.2 });
     const cv = document.getElementById('c'); cv.width = vp.width; cv.height = vp.height;
     await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
     window.__pronto = true;
   })().catch((e) => console.log('erro pdf.js: ' + e));
  </script></body></html>`;
}
