/* Landing page do TeMandei: cabeçalho, entrada suave, calculadora e formulário de contato. Sem bibliotecas. */
(function () {
  'use strict';

  document.documentElement.classList.add('js');

  // ------------------------------------------------------------------ cabeçalho
  var header = document.querySelector('.site-header');
  function onScroll() {
    header.classList.toggle('is-scrolled', window.scrollY > 8);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // ------------------------------------------------------------------------- tema
  // Escuro é o padrão do Anil; o claro existe para ambientes claros. O theme-init.js já aplicou o tema guardado.
  var toggle = document.getElementById('theme-toggle');
  function syncToggle() {
    var dark = document.documentElement.getAttribute('data-theme') !== 'light';
    toggle.setAttribute('aria-label', dark ? 'Usar tema claro' : 'Usar tema escuro');
  }
  toggle.addEventListener('click', function () {
    var next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem('temandei-tema', next);
    } catch (e) {
      // sem armazenamento: vale só nesta visita
    }
    syncToggle();
  });
  syncToggle();

  // --------------------------------------------------------------- entrada suave
  var revealed = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );
    revealed.forEach(function (el) {
      observer.observe(el);
    });
  } else {
    revealed.forEach(function (el) {
      el.classList.add('is-visible');
    });
  }

  // ------------------------------------------------- quem já está logado vai para o painel
  // A raiz do site é a landing; o painel mora em /hoje. Quem já tem sessão completa não precisa ler a landing de novo.
  fetch('/api/auth/me', { credentials: 'same-origin' })
    .then(function (response) {
      return response.ok ? response.json() : null;
    })
    .then(function (session) {
      if (session && session.status === 'OK') {
        window.location.replace('/hoje');
      }
    })
    .catch(function () {
      // sem backend ou sem sessão: a landing segue normal
    });

  // ------------------------------------------------------- modo da página: cadastro aberto (planos) ou fundador; o preço e os textos seguem o servidor
  // O modo BASE é o cadastro aberto com planos (preços da tabela, /api/public/planos). A oferta de fundador só aparece quando o servidor
  // (temandei.signup.require-founder-code, decidido pelo dono do produto) diz que exige código. Se o servidor não responder, fica o modo base.
  // Para forçar daqui: data-precos="fundador|planos" na seção #preco, ou ?precos=fundador na URL. O teste grátis do cadastro aberto é de 14 dias; o do fundador, 30.
  var preco = document.getElementById('preco');
  if (preco) {
    var forcado = new URLSearchParams(window.location.search).get('precos') || preco.getAttribute('data-precos') || 'auto';
    var blocoFundador = preco.querySelector('[data-preco-modo="fundador"]');
    var blocoPlanos = preco.querySelector('[data-preco-modo="planos"]');
    var diasGratis = document.querySelectorAll('[data-dias-gratis]');

    var mostrarPreco = function (modo) {
      blocoFundador.hidden = modo !== 'fundador';
      blocoPlanos.hidden = modo !== 'planos';
      diasGratis.forEach(function (el) {
        el.textContent = modo === 'planos' ? '14' : '30';
      });
      preco.removeAttribute('data-estado');
    };

    // A página inteira segue o mesmo modo do preço. O HTML vem escrito para o cadastro ABERTO (é o que buscadores e quem está sem JavaScript
    // leem); no modo fundador, aparecem os blocos data-so="fundador", somem os data-so="aberto" e os links com data-href-fundador trocam de destino.
    var aplicarModo = function (modo) {
      document.querySelectorAll('[data-so]').forEach(function (el) {
        el.hidden = el.getAttribute('data-so') !== modo;
      });
      document.querySelectorAll('[data-href-fundador]').forEach(function (el) {
        if (!el.hasAttribute('data-href-aberto')) el.setAttribute('data-href-aberto', el.getAttribute('href'));
        el.setAttribute('href', el.getAttribute(modo === 'fundador' ? 'data-href-fundador' : 'data-href-aberto'));
      });
    };

    var elemento = function (tag, classe, texto) {
      var el = document.createElement(tag);
      if (classe) el.className = classe;
      if (texto !== undefined) el.textContent = texto;
      return el;
    };

    var desenharPlanos = function (planos) {
      var lista = document.getElementById('planos-lista');
      var reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
      var numero = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
      lista.textContent = '';
      planos.forEach(function (p) {
        var card = elemento('article', 'an-card plan-card');
        card.setAttribute('role', 'listitem');
        card.appendChild(elemento('h3', null, p.nome));
        var valor = elemento('p', 'plan-card__price');
        valor.appendChild(elemento('b', null, reais.format(p.precoCentavos / 100)));
        valor.appendChild(document.createTextNode(' por mês'));
        card.appendChild(valor);
        var itens = elemento('ul', 'plan-card__list');
        itens.appendChild(elemento('li', null, 'Até ' + numero.format(p.clientesAtivos) + ' clientes ativos por mês'));
        itens.appendChild(elemento('li', null, 'Até ' + numero.format(p.usuarios) + ' usuários'));
        itens.appendChild(elemento('li', null, numero.format(p.armazenamentoMb / 1024) + ' GB de armazenamento'));
        card.appendChild(itens);
        var cta = elemento('a', 'an-btn an-btn-md an-btn-primary', 'Começar teste grátis');
        cta.href = '/cadastrar';
        card.appendChild(cta);
        lista.appendChild(card);
      });
    };

    var decidir = function () {
      if (forcado === 'fundador' || forcado === 'planos') return Promise.resolve(forcado);
      return fetch('/api/public/cadastro', { credentials: 'same-origin' })
        .then(function (response) {
          return response.ok ? response.json() : null;
        })
        .then(function (estado) {
          // o padrão é o cadastro aberto com planos; só o servidor dizendo que exige código muda para a oferta de fundador
          return estado && estado.exigeCodigoFundador === true ? 'fundador' : 'planos';
        })
        .catch(function () {
          return 'planos';
        });
    };

    // se o servidor demorar, mostra os planos (o texto de espera já está no HTML) e corrige quando a resposta chegar
    window.setTimeout(function () {
      if (preco.getAttribute('data-estado') === 'carregando') mostrarPreco('planos');
    }, 1500);

    decidir().then(function (modo) {
      aplicarModo(modo === 'planos' ? 'aberto' : 'fundador');
      if (modo !== 'planos') {
        mostrarPreco('fundador');
        return;
      }
      fetch('/api/public/planos', { credentials: 'same-origin' })
        .then(function (response) {
          return response.ok ? response.json() : Promise.reject(new Error('planos'));
        })
        .then(function (planos) {
          if (!Array.isArray(planos) || planos.length === 0) throw new Error('planos vazios');
          desenharPlanos(planos);
          mostrarPreco('planos');
        })
        .catch(function () {
          // sem a tabela de preços a página continua no cadastro aberto, com um aviso no lugar dos planos
          var lista = document.getElementById('planos-lista');
          lista.textContent = '';
          var aviso = elemento('p', null, 'Não conseguimos carregar os planos agora. ');
          var link = elemento('a', null, 'Fale com a gente');
          link.href = '#lista';
          aviso.appendChild(link);
          aviso.appendChild(document.createTextNode(' e passamos os valores.'));
          lista.appendChild(aviso);
          mostrarPreco('planos');
        });
    });
  }

  // ------------------------------------------------------------------ calculadora
  var calc = document.getElementById('calc');
  var hours = document.getElementById('calc-horas');
  var money = document.getElementById('calc-reais');
  var note = document.getElementById('calc-nota');
  var number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
  var currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

  // Cada controle é um slider: o valor aparece ao lado do título, a trilha se preenche até o ponto escolhido e o leitor de tela ouve
  // o valor com a unidade ("80 clientes"), não só o número.
  var formatters = {
    'calc-clientes': function (n) { return n + (n === 1 ? ' cliente' : ' clientes'); },
    'calc-cobrancas': function (n) { return n === 0 ? 'nenhuma' : n + (n === 1 ? ' vez' : ' vezes'); },
    'calc-minutos': function (n) { return n + ' min'; },
    'calc-organizar': function (n) { return n + ' min'; },
    'calc-hora': function (n) { return currency.format(n); }
  };

  function paint(slider) {
    var min = Number(slider.min);
    var max = Number(slider.max);
    var n = Number(slider.value);
    var text = formatters[slider.id](n);
    document.getElementById(slider.id + '-valor').textContent = text;
    slider.setAttribute('aria-valuetext', text);
    slider.style.setProperty('--fill', ((n - min) / (max - min)) * 100 + '%');
  }

  function value(id) {
    var n = Number(document.getElementById(id).value);
    return isFinite(n) && n > 0 ? n : 0;
  }

  function recalc() {
    calc.querySelectorAll('input[type=range]').forEach(paint);
    var clients = value('calc-clientes');
    var requests = value('calc-cobrancas');
    var minutes = value('calc-minutos');
    var organize = value('calc-organizar');
    var rate = value('calc-hora');
    var monthly = (clients * (requests * minutes + organize)) / 60;
    var rounded = Math.round(monthly);
    hours.textContent = number.format(rounded) + (rounded === 1 ? ' hora por mês' : ' horas por mês');
    money.textContent = currency.format(Math.round(monthly * rate * 12));
    if (monthly >= 30) {
      note.textContent = 'É perto de uma semana de trabalho de uma pessoa, todo mês.';
    } else if (monthly >= 8) {
      note.textContent = 'São dias de trabalho por mês que não viram honorário.';
    } else {
      note.textContent = 'Mesmo pouco, ao longo do ano é tempo que volta para você.';
    }
  }
  calc.addEventListener('input', recalc);
  calc.addEventListener('submit', function (event) {
    event.preventDefault();
  });
  recalc();

  // ------------------------------------------------------------ formulário "Fale com a gente" (a tabela segue se chamando lista_espera)
  var form = document.getElementById('waitlist');
  var errorBox = document.getElementById('waitlist-erro');
  var okBox = document.getElementById('waitlist-ok');
  var submit = document.getElementById('waitlist-enviar');

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
    errorBox.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function source() {
    var params = new URLSearchParams(window.location.search);
    var utm = params.get('utm_source') || params.get('origem');
    if (utm) {
      return utm.slice(0, 60);
    }
    try {
      return document.referrer ? new URL(document.referrer).hostname.slice(0, 60) : null;
    } catch (e) {
      return null;
    }
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    errorBox.hidden = true;
    var data = new FormData(form);
    var payload = {
      nome: String(data.get('nome') || '').trim(),
      email: String(data.get('email') || '').trim(),
      whatsapp: String(data.get('whatsapp') || '').trim(),
      equipe: String(data.get('equipe') || ''),
      clientes: String(data.get('clientes') || ''),
      comoCobra: data.getAll('comoCobra'),
      ferramenta: String(data.get('ferramenta') || '').trim(),
      origem: source(),
      website: String(data.get('website') || ''),
      consentimento: data.get('consentimento') === 'on',
    };
    if (!payload.nome) return showError('Informe o seu nome.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) return showError('Informe um e-mail válido.');
    if (!payload.equipe) return showError('Conte o tamanho da sua equipe.');
    if (!payload.clientes) return showError('Conte quantos clientes você atende.');
    if (!payload.consentimento) return showError('Para enviar, aceite que usemos seus dados para falar com você.');

    submit.disabled = true;
    fetch('/api/public/lista-de-espera', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
      .then(function (response) {
        if (response.ok) {
          form.hidden = true;
          okBox.hidden = false;
          okBox.focus();
          return;
        }
        return response
          .json()
          .catch(function () {
            return {};
          })
          .then(function (problem) {
            var fields = problem && problem.campos ? Object.values(problem.campos) : [];
            showError(fields[0] || (problem && problem.detail) || 'Não conseguimos enviar agora. Tente de novo em instantes.');
          });
      })
      .catch(function () {
        showError('Sem conexão. Verifique a internet e tente de novo.');
      })
      .then(function () {
        submit.disabled = false;
      });
  });
})();
