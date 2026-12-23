'use strict';
/* Configurações, Usuários, Backup e atividade. */
(function () {
  const { esc, $ } = UI;
  window.AdminViews = window.AdminViews || {};
  const then = (m, fn) => { const o = m.close; m.close = (r) => { o(r); if (r && fn) fn(r); }; return m; };
  const fmtPhone = (d) => { d = String(d || ''); return d.length === 11 ? '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7) : d.length === 10 ? '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6) : d; };

  AdminViews.config = {
    async render(root) {
      const s = await Api.get('/api/admin/settings');
      root.innerHTML = UI.head('Configurações do site') + '<div class="card"><form id="cf" novalidate>' +
        '<div class="row">' + UI.field('site_name', 'Nome do site', UI.input('site_name', s.site_name, 'maxlength="40"')) + UI.field('tagline', 'Frase de apoio', UI.input('tagline', s.tagline, 'maxlength="120"')) + '</div>' +
        '<div class="row">' + UI.field('whatsapp', 'WhatsApp da redação (com DDD)', UI.input('whatsapp', fmtPhone(s.whatsapp), 'inputmode="tel" placeholder="(67) 99999-9999"'), { hint: 'Vazio = o botão de WhatsApp não aparece no site.' }) + UI.field('contact_email', 'E-mail de contato', UI.input('contact_email', s.contact_email, 'inputmode="email"')) + '</div>' +
        '<div class="row">' + UI.field('instagram', 'Instagram (só o nome do perfil)', UI.input('instagram', s.instagram, 'maxlength="40" placeholder="pulso67"')) + UI.field('facebook', 'Facebook (link)', UI.input('facebook', s.facebook, 'inputmode="url" placeholder="https://www.facebook.com/..."')) + '</div>' +
        UI.field('contact_text', 'Texto da página de contato', '<textarea id="f-contact_text" name="contact_text" maxlength="400">' + esc(s.contact_text) + '</textarea>') +
        UI.field('footer_note', 'Texto do rodapé', UI.input('footer_note', s.footer_note, 'maxlength="240"')) +
        '<button class="btn" type="submit">Salvar configurações</button></form></div>';
      const form = $('#cf', root);
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault(); UI.clearErrors(form);
        await UI.busy($('button', form), async () => { try { await Api.put('/api/admin/settings', K.read(form)); K.toastOk('Configurações salvas.'); } catch (e) { UI.showErrors(form, e); } });
      });
    },
  };

  function userForm(u) {
    u = u || {};
    return K.formModal({
      title: u.id ? 'Editar usuário' : 'Novo usuário',
      html: UI.field('name', 'Nome', UI.input('name', u.name, 'maxlength="100"')) + UI.field('email', 'E-mail (login)', UI.input('email', u.email, 'inputmode="email" autocomplete="off"')) +
        UI.field('role', 'Perfil', UI.select('role', [['staff', 'Editor — cuida de denúncias, mensagens e notícias'], ['admin', 'Administrador — acesso total']], u.role || 'staff')) +
        UI.field('password', u.id ? 'Nova senha (deixe vazio para manter)' : 'Senha', UI.input('password', '', 'autocomplete="new-password"', 'password'), { hint: 'Mínimo 8 caracteres, com letra e número.' }) + UI.check('active', 'Ativo', u.id ? u.active : true),
      onSubmit: async (d) => { if (!d.password) delete d.password; const r = u.id ? await Api.put('/api/admin/users/' + u.id, d) : await Api.post('/api/admin/users', d); K.toastOk('Usuário salvo.'); return r; },
    });
  }
  AdminViews.usuarios = {
    async render(root) {
      async function load() {
        const r = await Api.get('/api/admin/users');
        root.innerHTML = UI.head('Usuários do painel', '<button class="btn" id="nu">+ Novo usuário</button>') + '<div class="card">' + UI.table(['Nome', 'E-mail', 'Perfil', 'Situação', ''], r.items.map((u) => '<tr><td><b>' + esc(u.name) + '</b></td><td>' + esc(u.email) + '</td><td>' + (u.role === 'admin' ? 'Administrador' : 'Editor') + '</td><td><span class="badge ' + (u.active ? 'ok' : 'muted') + '">' + (u.active ? 'Ativo' : 'Inativo') + '</span>' + (u.locked ? ' <span class="badge danger">Bloqueado</span>' : '') + '</td><td class="num"><button class="btn btn-sm btn-outline" data-e="' + u.id + '">Editar</button></td></tr>').join('')) + '</div>';
        $('#nu', root).onclick = () => then(userForm(), load);
        root.onclick = (ev) => { const b = ev.target.closest('[data-e]'); if (b) then(userForm(r.items.find((x) => x.id === +b.dataset.e)), load); };
      }
      await load();
    },
  };

  AdminViews.sistema = {
    async render(root) {
      const a = await Api.get('/api/admin/audit');
      root.innerHTML = UI.head('Backup e atividade') +
        '<div class="card"><h2>Backup</h2><p class="sub" style="margin-top:0">Baixa uma cópia do banco de dados (denúncias, mensagens, notícias, usuários e configurações). Guarde em local seguro: contém dados pessoais.</p><button class="btn" id="bk">Baixar backup do banco</button></div>' +
        '<div class="card"><h2>Atividade recente</h2>' + (a.items.length ? UI.table(['Quando', 'Quem', 'Ação'], a.items.map((i) => '<tr><td>' + esc(UI.date(i.created_at.replace(' ', 'T') + 'Z', true)) + '</td><td>' + esc(i.user_name || '—') + '</td><td>' + esc(i.action) + (i.entity ? ' <span class="muted">' + esc(i.entity) + (i.entity_id ? ' #' + esc(i.entity_id) : '') + '</span>' : '') + '</td></tr>').join('')) : UI.empty('Sem atividade.')) + '</div>';
      $('#bk', root).onclick = async (ev) => {
        await UI.busy(ev.currentTarget, async () => {
          try { const r = await fetch('/api/admin/backup', { credentials: 'same-origin' }); if (!r.ok) throw new Error('Não foi possível gerar o backup.'); K.dl('pulso67-backup.db', await r.blob()); } catch (e) { UI.toastErr(e); }
        });
      };
    },
  };
})();
