# 0007. Gateway Asaas, depois do FakeGateway

Status: aceita

Primeiro o `FakeGateway` completo (Fase A, semana 7); o adaptador Asaas só na Fase B (B3), com NFS-e. Webhook que grava e responde 200 rápido, idempotência pelo id do evento, job de reconciliação. Stripe fica como candidato para o mercado externo.

**Por quê:** NFS-e integrada, Pix/boleto/cartão em assinatura e taxa menor que o Stripe nos três planos.
