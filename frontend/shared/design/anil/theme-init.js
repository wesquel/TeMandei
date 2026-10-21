/* Aplica o tema escolhido antes de a página aparecer (evita piscar o tema errado). Escuro é o padrão do Anil. */
(function () {
  var theme = 'dark';
  try {
    var saved = localStorage.getItem('temandei-tema');
    if (saved === 'light' || saved === 'dark') theme = saved;
  } catch (e) {
    // sem armazenamento: fica o padrão
  }
  document.documentElement.setAttribute('data-theme', theme);
})();
