# Convidar escritórios aos poucos (cadastro fechado)

Nos primeiros meses só entra quem recebe um **código de fundador**. Dois botões controlam isso, os dois na configuração do backend
(variáveis de ambiente em produção; `application-local.yml` no seu computador). **Reinicie o backend depois de mudar qualquer um.**

| Configuração | Variável de ambiente | Efeito |
|---|---|---|
| `temandei.signup.require-founder-code` | `TEMANDEI_SIGNUP_REQUIRE_FOUNDER_CODE` | `true` (padrão): `/cadastrar` só funciona com um código válido. `false`: cadastro aberto a todos. |
| `temandei.billing.founder-codes` | `TEMANDEI_BILLING_FOUNDER_CODES` | Os códigos, separados por vírgula, **um por escritório** e de uso único. Vazio = ninguém entra. |

**O padrão é fechado.** Se a variável não existir, o cadastro não abre por engano. No desenvolvimento o `application-local.yml` deixa aberto
(`false`), para você testar à vontade; para ver a tela fechada, suba com `TEMANDEI_SIGNUP_REQUIRE_FOUNDER_CODE=true`.

## Chamar uma pessoa
1. Gere um código longo e aleatório (16 caracteres ou mais), por exemplo `node -e "console.log(require('crypto').randomBytes(12).toString('base64url').toUpperCase())"`.
2. Acrescente à lista `TEMANDEI_BILLING_FOUNDER_CODES` (sem tirar os anteriores) e reinicie.
3. Mande o link `https://app.temandei.com.br/cadastrar?fundador=CODIGO` (o campo já abre preenchido). Quem entra por ele ganha **30 dias de teste**
   e o selo "Fundador".
4. Um código usado não vale de novo; deixe-o na lista (a tabela `fundador` guarda quem usou qual) ou tire quando quiser.

## O que cada pessoa vê
- **Cadastro fechado, sem código:** aviso "por enquanto o cadastro é só para quem recebeu um código de fundador", com o link para a lista de
  espera, e o campo do código obrigatório. Se tentar assim mesmo, o servidor recusa (403, `CADASTRO_FECHADO`) e nada é criado.
- **Código errado ou já usado:** mesma mensagem para os dois ("não é válido ou já foi usado"), para ninguém descobrir códigos.
- **Quem já tem conta:** entra normalmente. **Colegas de equipe** convidados por um administrador também (o convite não é cadastro de escritório).

## Abrir para todos (depois dos 2 meses)
`TEMANDEI_SIGNUP_REQUIRE_FOUNDER_CODE=false` e reinicie. O campo do código continua opcional atrás do atalho "Tenho um código de fundador"
(fundadores que ainda não usaram o código continuam valendo).
