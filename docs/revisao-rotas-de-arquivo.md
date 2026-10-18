# Revisão manual das rotas que devolvem ou recebem arquivo (semana 8, tarefa 8.2)

Revisado lendo o código de cada rota, em 18/10/2026, e conferido por testes (`SecurityIntegrationTest`,
`CrossAccessSuite`, `LifecycleIntegrationTest`, `FileStorageContract`). Se uma rota nova passar a devolver arquivo, ela entra
nesta lista **e** no teste de cabeçalhos antes de ir para o `main`.

## O que cada rota faz e por que está certa

| Rota | Quem pode | Isolamento | Cabeçalhos | Observação |
|---|---|---|---|---|
| `GET /api/solicitacoes/{id}/zip` | usuário do escritório (ADMIN/COLAB) | `require(office, id)` + RLS; só arquivos `CONCLUIDO` da solicitação | `attachment`, `nosniff`, `no-store`, `application/zip` | nomes limpos por `ExportNames` (sem `/`, `\`, `..`, nomes reservados do Windows); streaming, memória constante |
| `GET /api/solicitacoes/{id}/protocolo.pdf` | idem | idem | `attachment`, `nosniff`, `no-store`, `application/pdf` | PDF gerado pelo servidor; textos vêm do banco e passam pelo OpenPDF (sem HTML) |
| `POST /api/solicitacoes/{id}/arquivos/{fileId}/baixar` | idem | `findFileInRequest(office, id, fileId)` com `status = 'CONCLUIDO'` | devolve URL assinada de 2 min | POST porque cada download vira evento `ARQUIVO_BAIXADO` na trilha |
| `POST .../arquivos/{fileId}/visualizar` | idem | idem; só `application/pdf`, `image/jpeg`, `image/png` | URL assinada de 10 min | evento `ARQUIVO_VISUALIZADO`; outros tipos recebem 409 |
| `GET /api/storage/object?op=GET` | **quem tem a URL** (capacidade) | HMAC cobre operação, chave, nome e validade | `attachment` (nome RFC 5987), `application/octet-stream`, `nosniff`, `private, no-store` | nunca tipo do arquivo: um PDF malicioso não vira página |
| `GET /api/storage/object?op=VIEW` | **quem tem a URL** | HMAC cobre também o tipo | `inline`, tipo vindo da assinatura, `nosniff`, `frame-ancestors 'self'`, `no-store` | só o próprio site pode embutir |
| `PUT /api/storage/object` | quem tem a URL de envio | HMAC cobre tamanho exato e tipo; corpo limitado a `tamanho + 1`; não sobrescreve (409) | — | o arquivo só vira "visto" depois de `concluir` (inspeção estrutural); antes disso nenhuma rota o entrega |
| `GET /api/escritorio/logo` | usuário do escritório | consulta com `id = escritório da sessão` | `nosniff`, `private, no-cache` | imagem já recodificada pelo servidor |
| `GET /api/public/r/{token}/logo` | quem tem o link | token → solicitação → escritório | `nosniff`, `private, max-age=300` | idem |
| `POST /api/public/r/{token}/itens/{itemId}/envios` (+ `concluir`, `DELETE`) | quem tem o link | item e arquivo têm que pertencer à solicitação do token (teste cruzado A×B) | — | só tipos permitidos; recodifica imagens; rejeita PDF ativo, macro, zip bomb |

## Pontos verificados em todas

1. **Autorização antes do arquivo.** Rotas de escritório só chegam ao serviço depois da sessão + papel; o serviço sempre
   passa o `escritorio_id` da sessão (nunca um valor vindo do cliente) e o RLS repete a regra no banco.
2. **404, nunca 403,** quando o recurso é de outro escritório (não confirma que existe).
3. **Chave de armazenamento aleatória** (`StorageKeys`, UUID em pastas de 2+2 hex) e validada por regex estrita; `pathOf`
   ainda confere `normalize().startsWith(root)`. O nome do arquivo do cliente nunca entra no caminho do disco.
4. **Nome do arquivo** só aparece em `Content-Disposition` (codificado) e dentro do ZIP (limpo). Assinado nas URLs, então não
   dá para trocar o nome por outro.
5. **Tipo vem do conteúdo inspecionado**, não do que o cliente declarou; extensão e conteúdo precisam combinar.
6. **Sem antivírus** (ADR 0008): continua dito nos Termos e na interface; as compensações são as validações estruturais.
7. **URL assinada é uma capacidade**: quem a tem baixa, até vencer (2 e 10 minutos). É o mesmo modelo do S3 pré-assinado da
   Fase B; a trilha registra quem pediu a URL, não quem a usou.

## Achados

- Nenhuma rota entrega arquivo sem passar por uma dessas verificações.
- Sem correção necessária. Dois testes foram acrescentados para travar o comportamento atual: cabeçalhos de todas as rotas de
  arquivo e adulteração de cada parâmetro das URLs assinadas (`SecurityIntegrationTest`), e `nosniff` nos dois logos.
- Para a Fase B: ao trocar para S3, `Content-Disposition` e `Content-Type` passam a ser **parâmetros da URL pré-assinada**
  (`response-content-disposition`, `response-content-type`); repetir `SecurityIntegrationTest` contra o adaptador S3.
