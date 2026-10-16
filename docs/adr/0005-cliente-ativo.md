# 0005. Cliente ativo no mês (opção C)

Status: aceita

Cliente (não contato) é ativo no mês se teve solicitação criada ou ainda não concluída em algum momento do mês-calendário, no fuso do escritório. Registro em `cliente_ativo_mes`. Limite suave: aviso a 80% e 100%, tolerância de ~10%, e só então bloqueio da criação de solicitações para clientes novos no mês; cliente já contado nunca é bloqueado.
