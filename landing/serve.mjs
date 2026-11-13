/*
 * Servidor de desenvolvimento da landing (http://localhost:4300): serve landing/dist, repassa /api ao backend (8080) e
 * manda as rotas do painel (/entrar, /cadastrar…) e dos links de cliente (/r/…) para os servidores deles.
 * Em produção quem faz isso é o proxy da frente (Nginx), na mesma origem.
 */
import { createServer, request as httpRequest } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./dist', import.meta.url));
const PORT = Number(process.env.PORT ?? 4300);
const API = new URL(process.env.API ?? 'http://localhost:8080');
const PANEL = process.env.PANEL ?? 'http://localhost:4200';
const CLIENT = process.env.CLIENT ?? 'http://localhost:4201';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4',
};

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    const upstream = httpRequest(
      { host: API.hostname, port: API.port, path: req.url, method: req.method, headers: { ...req.headers, host: API.host } },
      (response) => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      },
    );
    upstream.on('error', () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
    return;
  }
  const file = normalize(join(root, url.pathname === '/' ? 'index.html' : url.pathname));
  if (file.startsWith(root) && existsSync(file) && statSync(file).isFile()) {
    const tipo = TYPES[extname(file)] ?? 'application/octet-stream';
    const tamanho = statSync(file).size;
    // o navegador pede o vídeo por faixas (Range) para tocar e pular; o Nginx faz isso sozinho, aqui só o mínimo
    const faixa = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (faixa && (faixa[1] !== '' || faixa[2] !== '')) {
      const ini = faixa[1] === '' ? Math.max(0, tamanho - Number(faixa[2])) : Number(faixa[1]);
      const fim = faixa[1] === '' || faixa[2] === '' ? tamanho - 1 : Math.min(Number(faixa[2]), tamanho - 1);
      if (ini > fim || ini >= tamanho) {
        res.writeHead(416, { 'Content-Range': `bytes */${tamanho}` });
        res.end();
        return;
      }
      res.writeHead(206, { 'Content-Type': tipo, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${ini}-${fim}/${tamanho}`, 'Content-Length': fim - ini + 1 });
      createReadStream(file, { start: ini, end: fim }).pipe(res);
      return;
    }
    res.writeHead(200, { 'Content-Type': tipo, 'Accept-Ranges': 'bytes', 'Content-Length': tamanho });
    createReadStream(file).pipe(res);
    return;
  }
  const target = url.pathname.startsWith('/r/') ? CLIENT : PANEL;
  res.writeHead(302, { Location: target + url.pathname + url.search });
  res.end();
}).listen(PORT, () => console.log(`Landing em http://localhost:${PORT}`));
