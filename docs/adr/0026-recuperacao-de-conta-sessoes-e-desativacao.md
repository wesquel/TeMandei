# 0026. Recuperação de conta, e-mail confirmado, sessões e desativação de usuário

Status: aceita

## Esqueci a senha

- `POST /api/auth/senha/esqueci` responde **202 sempre** (mesmo corpo, exista a conta ou não). O e-mail sai fora da thread da
  requisição, para o tempo de resposta também não contar a história.
- O link carrega 32 bytes aleatórios; no banco fica o SHA-256 (`token_conta`, com RLS e busca por hash, como o convite). Vale **1 hora**,
  é de **uso único**, e um pedido novo fecha o anterior. No máximo **um por minuto e cinco por hora** por conta, mais o limite por IP.
- Senha fraca recusa **sem gastar o link** (dá para tentar de novo). Ao salvar: tira todas as sessões, zera as tentativas e o bloqueio,
  confirma o e-mail (quem abriu o link é dono dele) e avisa o dono por e-mail.
- **O 2FA continua valendo** depois da senha nova, e não há recuperação de 2FA por e-mail: senão o e-mail desfaria o segundo fator.
  Quem perdeu o celular usa os códigos de recuperação; sem eles, o operador (runbook).
- Trocar a senha logado exige a atual (conta nos bloqueios, como as outras confirmações), encerra as outras sessões e avisa por e-mail.

## E-mail confirmado

- `usuario.email_verificado_em`. O cadastro envia o link (3 dias); contas anteriores à migração e quem aceita convite ou redefine a
  senha pelo link já nascem confirmadas.
- **Não bloqueia o uso**, só o que a plataforma manda por conta própria para aquele endereço: onboarding, resumo das 8h e aviso de
  "cliente terminou". Evita que alguém cadastre o e-mail de um terceiro e o encha de mensagens, sem travar um teste grátis. Avisos
  críticos (retenção, cancelamento) e os e-mails que o escritório manda a clientes não dependem disso.

## Sessões

- A tela lista as sessões do usuário (Spring Session `findByPrincipalName`, e o nome na sessão é o id do usuário) com navegador/sistema
  e IP guardados no login. O identificador real é o valor do cookie e **nunca sai da API**: a tela recebe um derivado (SHA-256
  cortado) que só serve para pedir o encerramento de uma sessão **do próprio usuário** (outro usuário recebe 404).
- A sessão atual sai por "Sair"; trocar a senha, redefinir e desativar encerram as demais.

## Desativar usuário

- `usuario.desativado_em`, não exclusão: solicitações e convites apontam para a pessoa. Desativar derruba as sessões na hora, bloqueia
  o login, tira do envio de avisos e **libera a vaga do plano**; reativar confere a vaga outra vez. Só administrador; nunca a si mesmo
  nem o último administrador ativo.
- A mensagem "conta desativada" só aparece depois de a senha estar certa: errar a senha continua devolvendo o erro genérico.

## Consequências

- Rotas novas entram no catálogo do acesso cruzado (desativar/reativar de outro escritório e encerrar sessão alheia dão 404).
- `TestOffices.newOffice` confirma o e-mail no banco para os testes que dependem dos avisos; `newUnverifiedOffice` cobre o caminho real.
- Ainda não há: troca de e-mail pela tela, nem "sair de todos" que inclua o aparelho atual (é o próprio "Sair").
