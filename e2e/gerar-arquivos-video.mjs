/*
 * Gera os 3 PDFs de exemplo que o cliente "envia" no vídeo de tutorial (extrato, notas fiscais e folha da Padaria Pão Quente), em
 * página A4 com texto legível, para o visualizador do painel mostrar algo de verdade. Dados inventados.
 *
 * Uso:  node e2e/gerar-arquivos-video.mjs      -> cria e2e/video-arquivos/ (fora do git)
 */
import { mkdirSync, writeFileSync } from 'node:fs';

const pasta = new URL('./video-arquivos/', import.meta.url);
mkdirSync(pasta, { recursive: true });

/** PDF de uma página A4 com título e linhas, em Helvetica (WinAnsi, então acentos funcionam). */
function pdf(titulo, linhas) {
  const esc = (t) => t.replace(/[()\\]/g, '');
  let y = 780;
  let stream = `BT /F2 18 Tf 50 ${y} Td (${esc(titulo)}) Tj ET\n`;
  y -= 34;
  for (const linha of linhas) {
    stream += `BT /F1 11 Tf 50 ${y} Td (${esc(linha)}) Tj ET\n`;
    y -= 20;
  }
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

const arquivos = {
  'extrato-bancario.pdf': pdf('Extrato bancário - Padaria Pão Quente', [
    'Período: 01/10/2026 a 31/10/2026   |   Agência 0001   Conta 12345-6',
    '',
    '03/10   Depósito - vendas do balcão                 + R$ 4.820,00',
    '07/10   Pagamento - fornecedor de farinha           - R$ 1.350,00',
    '12/10   Depósito - vendas do balcão                 + R$ 5.110,00',
    '15/10   Pagamento - aluguel                         - R$ 2.200,00',
    '21/10   Depósito - encomendas de festa              + R$ 1.900,00',
    '28/10   Pagamento - energia elétrica                - R$ 640,00',
    '',
    'Saldo final em 31/10/2026:                          R$ 7.640,00',
    '',
    'Documento de exemplo, com dados inventados para o vídeo de tutorial.',
  ]),
  'notas-fiscais.pdf': pdf('Notas fiscais emitidas - Outubro/2026', [
    'Padaria Pão Quente - CNPJ 00.000.000/0001-00 (exemplo)',
    '',
    'NF 1021   05/10   Cafeteria Central (encomenda)      R$ 780,00',
    'NF 1022   12/10   Buffet Alegria (salgados)          R$ 1.450,00',
    'NF 1023   19/10   Escola Pequeno Passo (lanche)      R$ 920,00',
    'NF 1024   26/10   Condomínio Bela Vista (festa)      R$ 1.130,00',
    '',
    'Total faturado em notas: R$ 4.280,00',
    '',
    'Documento de exemplo, com dados inventados para o vídeo de tutorial.',
  ]),
  'folha-pagamento.pdf': pdf('Resumo da folha de pagamento - Outubro/2026', [
    'Padaria Pão Quente',
    '',
    'Funcionários na folha: 3',
    'Salários brutos:                R$ 5.400,00',
    'INSS e FGTS (encargos):         R$ 1.580,00',
    'Vale-transporte:                R$ 420,00',
    '',
    'Total da folha no mês:          R$ 7.400,00',
    '',
    'Documento de exemplo, com dados inventados para o vídeo de tutorial.',
  ]),
};

for (const [nome, bytes] of Object.entries(arquivos)) {
  writeFileSync(new URL(nome, pasta), bytes);
  console.log('criado e2e/video-arquivos/' + nome);
}
