'use strict';
/* Casca do painel do Pulso67: login, menu e roteador por hash (#/modulo/...). */
(function () {
  const { esc, $ } = UI;
  const appEl = $('#app'), authEl = $('#auth'), viewEl = $('#view'), sideEl = $('#sidebar');
  const ico = (d) => '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  // [rota, rótulo, ícone, somente administrador]
  const NAV = [
    ['inicio', 'Início', ico('<path d="M3 12l9-9 9 9"/><path d="M5 10v10h14V10"/>'), false],
    ['denuncias', 'Denúncias', ico('<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>'), false],
    ['mensagens', 'Mensagens', ico('<path d="M4 4h16v12H7l-3 3z"/>'), false],
    ['materias', 'Matérias (escrever)', ico('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'), false],
    ['noticias', 'Notícias (RSS)', ico('<path d="M4 4h12a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4z"/><path d="M8 8h8M8 12h8"/>'), false],
    ['fontes', 'Fontes RSS', ico('<path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1.5"/>'), true],
    ['config', 'Configurações', ico('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>'), true],
    ['usuarios', 'Usuários', ico('<circle cx="9" cy="8" r="4"/><path d="M1 21a8 8 0 0 1 16 0"/><path d="M17 4a4 4 0 0 1 0 8M23 21a8 8 0 0 0-5-7"/>'), true],
    ['sistema', 'Backup e atividade', ico('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>'), true],
  ];
  let cleanup = null, navSeq = 0, started = false;
  const views = () => window.AdminViews || {};
  const allowed = (n) => !n[3] || (Api.user && Api.user.role === 'admin');

  function runCleanup() { if (typeof cleanup === 'function') { try { cleanup(); } catch (e) { /* ignora */ } } cleanup = null; }

  /* ---------------- login ---------------- */
  function authShell(inner) {
    runCleanup(); appEl.hidden = true; authEl.hidden = false; document.body.classList.remove('nav-open');
    authEl.innerHTML = '<div class="auth-card"><div class="brand"><img src="/assets/img/logo.jpg" alt="Pulso67" style="height:54px;background:#fff;border-radius:8px;padding:4px 8px"></div>' + inner + '</div>';
  }
  function showLogin(msg) {
    authShell('<p class="sub">Acesso restrito à equipe do Pulso67.</p><form id="login-form" novalidate>' + (msg ? '<div class="alert error form-alert" role="alert">' + esc(msg) + '</div>' : '') +
      UI.field('email', 'E-mail', UI.input('email', '', 'autocomplete="username" required', 'email')) +
      UI.field('password', 'Senha', UI.input('password', '', 'autocomplete="current-password" required', 'password')) +
      '<button type="submit" class="btn" style="width:100%">Entrar</button></form>' +
      '<p class="sub" style="margin:14px 0 0">Esqueceu a senha? Peça ao administrador do site para redefinir. · <a href="../index.html">Voltar ao site</a></p>');
    const form = $('#login-form', authEl);
    form.elements.email.focus();
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      UI.clearErrors(form);
      const email = form.elements.email.value.trim(), password = form.elements.password.value;
      if (!email || !password) { UI.showErrors(form, { message: 'Informe e-mail e senha.' }); return; }
      await UI.busy($('button', form), async () => {
        try {
          await Api.post('/api/auth/login', { email, password });
          await Api.session();
          if (!Api.user) throw new Error('Não foi possível iniciar a sessão.');
          start();
        } catch (e) { UI.showErrors(form, e); }
      });
    });
  }
  function changePassword() {
    K.formModal({
      title: 'Minha senha',
      html: UI.field('current_password', 'Senha atual', UI.input('current_password', '', 'autocomplete="current-password"', 'password')) +
        UI.field('new_password', 'Nova senha', UI.input('new_password', '', 'autocomplete="new-password"', 'password'), { hint: 'Mínimo 8 caracteres, com letra e número.' }) +
        UI.field('new_password_confirm', 'Repita a nova senha', UI.input('new_password_confirm', '', 'autocomplete="new-password"', 'password')),
      onSubmit: async (d) => { await Api.post('/api/auth/change-password', d); K.toastOk('Senha alterada.'); },
    });
  }

  /* ---------------- casca ---------------- */
  function buildNav() {
    sideEl.innerHTML = NAV.filter(allowed).map((n) => '<a href="#/' + n[0] + '" data-route="' + n[0] + '">' + n[2] + '<span>' + esc(n[1]) + '</span></a>').join('');
  }
  function setNavOpen(open) { document.body.classList.toggle('nav-open', open); $('#menu-btn').setAttribute('aria-expanded', open ? 'true' : 'false'); }
  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, '');
    const qi = raw.indexOf('?');
    const path = qi === -1 ? raw : raw.slice(0, qi);
    const query = {};
    new URLSearchParams(qi === -1 ? '' : raw.slice(qi + 1)).forEach((v, k) => { query[k] = v; });
    const seg = path.split('/').filter(Boolean);
    return { route: seg[0] || 'inicio', segments: seg, id: seg[1] || null, query };
  }
  async function navigate() {
    if (!Api.user) return;
    const p = parseHash();
    const item = NAV.filter((n) => n[0] === p.route && allowed(n))[0];
    if (!item || !views()[p.route]) { location.replace('#/inicio'); return; }
    const view = views()[p.route];
    const my = ++navSeq;
    runCleanup(); setNavOpen(false);
    sideEl.querySelectorAll('a').forEach((a) => { const on = a.dataset.route === p.route; a.classList.toggle('active', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    document.title = item[1] + ' · Pulso67';
    const box = document.createElement('div');
    viewEl.innerHTML = ''; viewEl.appendChild(box);
    box.innerHTML = UI.loading();
    try {
      const c = await view.render(box, { segments: p.segments, id: p.id, query: p.query });
      if (my !== navSeq) { if (typeof c === 'function') try { c(); } catch (e) { /* ignora */ } return; }
      cleanup = typeof c === 'function' ? c : null;
    } catch (e) { if (my === navSeq) box.innerHTML = UI.errorBox(e); }
    if (my === navSeq) { window.scrollTo(0, 0); viewEl.focus({ preventScroll: true }); }
  }
  function start() {
    authEl.hidden = true; authEl.innerHTML = ''; appEl.hidden = false;
    $('#topbar-user').textContent = (Api.user.name || Api.user.email) + (Api.user.role === 'admin' ? ' · administrador' : ' · editor');
    buildNav();
    if (!started) {
      started = true;
      window.addEventListener('hashchange', navigate);
      $('#menu-btn').addEventListener('click', () => setNavOpen(!document.body.classList.contains('nav-open')));
      $('#scrim').addEventListener('click', () => setNavOpen(false));
      sideEl.addEventListener('click', (ev) => { if (ev.target.closest('a')) setNavOpen(false); });
      document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') setNavOpen(false); });
      $('#pw-btn').addEventListener('click', changePassword);
      $('#logout-btn').addEventListener('click', async () => {
        try { await Api.post('/api/auth/logout'); } catch (e) { /* ignora */ }
        Api.user = null; Api.csrf = null;
        try { await Api.session(); } catch (e) { /* ignora */ }
        location.hash = ''; showLogin();
      });
    }
    if (!location.hash || location.hash === '#' || location.hash === '#/') location.replace('#/inicio');
    navigate();
  }
  Api.onUnauthorized = () => { if (authEl.hidden) { Api.user = null; showLogin('Sua sessão expirou. Entre novamente.'); } };

  (async function init() {
    try { await Api.session(); } catch (e) { showLogin('Não foi possível conectar ao servidor. Verifique se ele está em execução.'); return; }
    if (Api.user) start(); else showLogin();
  })();
})();
