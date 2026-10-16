# 0011. Nuvem é a última etapa

Status: aceita

A Fase A roda 100% local com Docker, atrás de portas e adaptadores (`FileStorage`, `EmailSender`, `VirusScanner`, `PaymentGateway`, `NotificationChannel`, `Clock`). AWS, Asaas real, GitHub Actions e Sentry ficam na Fase B. Testes de contrato compartilhados garantem que o adaptador local e o de nuvem se comportem igual.
