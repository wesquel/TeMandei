# 12. Verificação em duas etapas (2FA) opcional

Status: aceita (substitui a regra "2FA obrigatória para administradores" do documento de análise, seções 10.1 e 12.1)

Decisão do projeto, em 2026-10-16: o usuário **não precisa ativar o 2FA no primeiro acesso**. Ele entra direto depois de cadastrar a conta ou de informar a senha, e pode ativar ou desativar o 2FA mais tarde, na tela de **Segurança** do perfil.

## Como funciona

- Cadastro e login sem 2FA ativo: sessão completa na hora.
- Com 2FA ativo: login em duas etapas (senha, depois código do aplicativo ou código de recuperação). Só essa etapa aceita a sessão parcial.
- Ativar: QR code e confirmação com um código; mostra 8 códigos de recuperação uma única vez. Enquanto não confirmar, o segredo é estável (recarregar a tela não invalida o QR já lido).
- Desativar: exige a **senha e um segundo fator válido** (código do aplicativo ou de recuperação), para que uma sessão esquecida aberta não enfraqueça a conta. Apaga o segredo e todos os códigos de recuperação.
- A tela inicial mostra um lembrete discreto ("Proteja a sua conta") enquanto o 2FA estiver desativado.
- Falhas de código, senha e desativação contam para o mesmo bloqueio progressivo do login.

## Por quê

Obrigar no primeiro acesso cria atrito justamente no momento em que o contador decide se vai testar o produto. A proteção continua disponível e incentivada, sem bloquear a entrada.

## Riscos aceitos e mitigações

- Contas sem 2FA ficam protegidas só pela senha. Mitigações: senha de pelo menos 10 caracteres sem as mais comuns, Argon2id, bloqueio progressivo, sessão por cookie `HttpOnly` com expiração por inatividade e absoluta, e o lembrete na tela inicial.
- O documento de análise (seção 13.6) prevê que clientes dos EUA vão perguntar sobre MFA, por causa da regra de salvaguardas da FTC. **Antes de entrar nesse mercado (Fase 6), criar uma política por escritório "exigir 2FA para todos os usuários"**, que reaproveita o estágio de sessão parcial.
- Também ficam para depois: alerta de login em dispositivo novo e a tela de sessões ativas.
