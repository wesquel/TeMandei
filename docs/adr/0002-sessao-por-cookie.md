# 0002. Sessão por cookie com Spring Session JDBC

Status: aceita

Cookie `HttpOnly`, `Secure` em produção, `SameSite=Lax`, CSRF do Spring Security com o Angular, mesma origem (sem CORS). Expiração por inatividade e por tempo máximo; sessão invalidada ao trocar senha ou 2FA; tela de sessões ativas com "sair de todos". JWT só se surgir app nativo ou API pública.

**Por quê:** token fora do alcance de JavaScript, revogação imediata, estado de 2FA e papel centralizados.
