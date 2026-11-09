# 0039. Armazenamento por plano é um limite "mole": o cliente final nunca é barrado

Status: aceita (2026-11-09). Revê a parte de armazenamento do ADR 0024 (limite com tolerância de 10% que barrava arquivos novos).

## Contexto

O ADR 0024 dizia que o cliente final nunca é punido por plano ou assinatura, **com uma exceção**: o limite de armazenamento. Passando de 110% do espaço do plano,
o envio de um arquivo pelo cliente era recusado ("Avise o escritório para ele liberar espaço"). Quem sentia o bloqueio era a Maria, que não tem nada a ver com o plano.

Os números tornam essa exceção cara e pouco útil:

- O armazenamento é barato (S3 em São Paulo a US$ 0,0405 por GB-mês, ADR 0038): no teto de cada plano custa ~R$ 1,20 (5 GB), ~R$ 4,90 (20 GB) e ~R$ 14,60 (60 GB),
  entre 2,5% e 7,3% do preço cheio. O limite protegia pouco o caixa.
- Os arquivos já têm teto de uso: 25 MB por arquivo, 300 MB por solicitação e retenção de 7 a 365 dias (padrão 90), depois da qual são apagados. O espaço ocupado é
  limitado pelo volume dos últimos dias de retenção, não cresce sem fim.
- Foto de celular pesa de 2 a 5 MB. Um escritório Essencial (50 clientes, 5 GB) com muita foto e 90 dias de retenção pode bater o limite de espaço **antes** do limite de
  clientes, e o cliente final pagaria por isso.

## Decisão

- O limite de armazenamento por plano continua existindo e continua avisando: e-mail aos administradores a **80% e a 100%** (um por nível e mês) e o medidor da tela
  Assinatura. O texto do aviso diz que **os clientes continuam enviando normalmente**.
- **O cliente final nunca é barrado por armazenamento** (`PlanGuard.registerStorage` só registra e avisa; antes era `checkCanStore`, que recusava).
- Quem trava é o escritório, **bem acima do limite**: passando de **150%** do espaço do plano, `checkNewRequest` recusa a criação de **solicitações novas** (409
  `LIMITE_DE_ARMAZENAMENTO`, com a explicação: diminuir os dias de retenção em Configurações ou trocar de plano). As solicitações em andamento e os envios dos clientes seguem.
- No medidor, o armazenamento só fica no nível `ACIMA` passando de 150% (clientes e usuários continuam com a tolerância de 10%).
- Trocar para um plano onde o uso atual de armazenamento não cabe continua recusado (regra do ADR 0024, que só mexe com o escritório).
- Os números dos planos (5, 20 e 60 GB) **não mudam** nesta decisão: são provisórios (ADR 0024) e mudá-los é uma migração à parte.

## Consequências

- Nenhum cliente final recebe mais o erro de armazenamento. Se o escritório ignorar os avisos, ele para de criar solicitações novas antes de o custo virar problema.
- O custo de armazenamento passa a ser um risco acompanhado, não bloqueado: o painel do operador mostra o armazenamento de cada escritório. Um escritório que
  ficar muito acima do plano é assunto de conversa (trocar de plano ou reduzir a retenção), não de erro na tela do cliente.
- Pendente de decisão de produto: se o "GB" aparece nos cartões de plano (hoje aparece, "5 GB de armazenamento") e se os números dos planos sobem.
