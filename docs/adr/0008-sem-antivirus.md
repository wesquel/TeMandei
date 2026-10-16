# 0008. Sem antivírus no MVP

Status: aceita

A porta `VirusScanner` e a coluna `status_av` (`NOT_SCANNED`) ficam reservadas. Compensações: validações estruturais, tipos restritos, recodificação de imagens, download como anexo, aviso na interface e nos Termos. Risco residual aceito: exploração de vulnerabilidade do leitor do escritório. Nunca prometer "passa antivírus" no marketing.

**Por quê:** custo de servidor (ClamAV) e custo variável (GuardDuty).
