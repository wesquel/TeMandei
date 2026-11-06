# 0037. Arquivos dos clientes no S3, no lugar do volume do disco

Status: aceita (2026-11-06). Substitui o trecho "arquivos no volume local" dos ADRs 0033 e 0036.

## Contexto

O ADR 0033 deixou os arquivos dos clientes num volume do disco da máquina, com o S3 só como cópia (espelho). Funcionou para provar a produção, mas o disco
(30 GB) é um teto que os planos (5, 20 e 60 GB por escritório) não respeitam, o disco cheio derruba o site, e o espaço vazio é pago. A porta
`FileStorage` e o contrato de testes já eram feitos para dois adaptadores (disco e S3), então a troca é escrever o adaptador do S3.

## Decisão

- **Produção guarda os arquivos num bucket do S3** (`temandei-arquivos-<conta>`, `sa-east-1`); desenvolvimento e e2e continuam no disco (`temandei.storage.type`
  = `local` ou `s3`).
- **O navegador envia e baixa direto do S3** por URLs pré-assinadas de curta duração (envio e download 2 e 10 minutos, como antes). O backend só assina e,
  para inspecionar, recodificar e montar o ZIP, lê o objeto (`open`, `replace`).
- **O que a assinatura cobre no envio:** operação, chave, validade, **tamanho exato** (`Content-Length`), **tipo** (`Content-Type`) e `If-None-Match: *`
  (um objeto nunca é sobrescrito: o segundo envio recebe 412). A URL não pede nenhum *checksum* que o navegador não saberia calcular.
- **Bucket:** privado (sem acesso público nem ACLs), SSE-S3, somente TLS, **versionado, com as versões antigas expirando em 7 dias**, CORS só para
  `https://temandei.com.br` (PUT e GET). Sem o CORS o envio falha com erro de rede.
- **Credenciais sem chave fixa:** o papel da máquina (leitura, gravação, exclusão e listagem só neste bucket). Como o backend roda num contêiner, o
  `hop limit` do serviço de metadados da máquina subiu de 1 para 2; o IMDSv2 continua exigindo token, e o papel só enxerga este bucket, os backups e o
  parâmetro do `.env`.

## O que o S3 não faz, e como se compensa

O S3 não acrescenta `X-Content-Type-Options: nosniff` nem `frame-ancestors` na resposta (o adaptador local acrescentava). Compensa-se dentro da própria URL
assinada: o **download** sai sempre `attachment` e `application/octet-stream`, e a **visualização** só aceita o tipo informado (PDF e imagens já
inspecionados; as imagens são recodificadas sem EXIF). Mudar qualquer parâmetro assinado invalida a URL. O contrato de testes ganhou três pontos em que
o adaptador pode se comportar diferente (`addsNosniff`, `overwriteStatuses`, `viewTurnedIntoDownload`), sem afrouxar o que o adaptador local garante.

## Retenção e versionamento

A retenção do escritório (LGPD) apaga o objeto; com o versionamento ele fica **recuperável por 7 dias** e depois some. A recodificação da foto (tirar EXIF e
GPS) sobrescreve o objeto, e a foto original **também fica como versão antiga por 7 dias**. Esse prazo (junto com os 35 dias dos dumps do banco) **precisa
constar na Política de Privacidade**, a ser revista pelo advogado.

## Backup

O espelho de arquivos do `backup.sh` deixa de existir com `TEMANDEI_STORAGE_TYPE=s3` (o bucket versionado é a proteção). O `restore-check.sh` passa a
conferir que cada arquivo que o banco diz ter existe no bucket de arquivos. O dump do banco e o snapshot do disco continuam como antes.

## Testes

- `S3FileStorageSigningTest`: roda sempre, sem AWS (credenciais de mentira): confere o que a assinatura cobre e que não há *checksum*.
- `S3FileStorageContractTest`: o **mesmo contrato do adaptador local, contra o S3 de verdade**, só quando `TEMANDEI_S3_TEST_BUCKET` está definida (o CI não
  depende da AWS). Usa um prefixo próprio por execução e apaga tudo no fim, versões incluídas.

## Troca em produção e volta

Troca: `terraform apply` (bucket, permissão, `hop limit`); Variables `TEMANDEI_STORAGE_TYPE=s3` e `TEMANDEI_STORAGE_BUCKET` no GitHub; Deploy; ensaio
completo. Os dados de teste existentes não são migrados (se houvesse dado real: `aws s3 sync <volume> s3://<bucket>/` antes do Deploy). **Voltar ao
disco** depois de haver arquivos novos só existe no S3 exige copiá-los de volta; por isso a troca é decidida com poucos dados.

## Consequências

- O disco deixa de crescer com os arquivos; o limite passa a ser o armazenamento de cada plano, pago pelo uso.
- O **CSP** da página precisa permitir o domínio do bucket em `connect-src` (envio), `frame-src`/`img-src` (visualização).
- A transferência de saída dos downloads passa a sair do S3, e não da máquina.
