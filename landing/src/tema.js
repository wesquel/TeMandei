/* Tema da landing: sempre o do aparelho (claro ou escuro) e acompanha a mudança enquanto a página está aberta. Roda no <head>, antes de a página
   aparecer, para não piscar o tema errado. Não guarda escolha nenhuma. O painel do escritório tem o seu próprio seletor de tema. */
(function () {
  var consulta = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  function aplicar() {
    document.documentElement.setAttribute('data-theme', consulta && consulta.matches ? 'light' : 'dark');
  }
  aplicar();
  if (consulta) {
    if (consulta.addEventListener) consulta.addEventListener('change', aplicar);
    else if (consulta.addListener) consulta.addListener(aplicar);
  }
})();
