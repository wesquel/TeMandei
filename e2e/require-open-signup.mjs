// Os fluxos de e2e cadastram escritórios novos, e o cadastro fechado (temandei.signup.require-founder-code=true, o padrão de produção)
// só aceita quem tem código de fundador. Importe este arquivo no começo de um fluxo que cadastra: se o cadastro estiver fechado, ele para
// com a instrução certa em vez de falhar no meio com um erro confuso.
const base = process.env.BASE ?? 'http://localhost:4200';
try {
  const response = await fetch(`${base}/api/public/cadastro`);
  if (response.ok && (await response.json()).exigeCodigoFundador === true) {
    console.error('O cadastro está FECHADO neste backend (só com código de fundador), e este fluxo cadastra escritórios.\n'
      + 'Suba o backend com o cadastro aberto: temandei.signup.require-founder-code: false em application-local.yml (ou TEMANDEI_SIGNUP_REQUIRE_FOUNDER_CODE=false) e rode `make backend`.');
    process.exit(2);
  }
} catch {
  // sem o endereço no ar, o próprio fluxo avisa
}
