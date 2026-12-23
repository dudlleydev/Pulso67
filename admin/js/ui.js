'use strict';
/* UI helpers. Global: UI */
(function () {
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => (v === null || v === undefined ? '' : String(v)).replace(/[&<>"']/g, (c) => ESC[c]);

  const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const money = (cents) => (cents === null || cents === undefined || isNaN(cents) ? '—' : BRL.format(Number(cents) / 100));
  const num = (n) => new Intl.NumberFormat('pt-BR').format(Number(n) || 0);

  /** "59,90" / "1.234,56" / "59.90" / "-5,5" -> integer cents. '' -> null. Invalid -> NaN. No floats. */
  function parseMoney(str) {
    let s = String(str === null || str === undefined ? '' : str).replace(/R\$|\s/g, '');
    if (s === '') return null;
    let neg = false;
    if (s[0] === '-') { neg = true; s = s.slice(1); } else if (s[0] === '+') s = s.slice(1);
    if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return NaN;
    let intPart = s, dec = '';
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (lc !== -1) {
      intPart = s.slice(0, lc); dec = s.slice(lc + 1);
      if (intPart.indexOf(',') !== -1) return NaN;
      if (!/^(\d{1,3}(\.\d{3})*|\d*)$/.test(intPart)) return NaN;
    } else if (ld !== -1) {
      const after = s.slice(ld + 1);
      if (/^\d{3}$/.test(after) && /^\d{1,3}(\.\d{3})+$/.test(s)) { intPart = s; dec = ''; }
      else { intPart = s.slice(0, ld); dec = after; if (intPart.indexOf('.') !== -1) return NaN; }
    }
    intPart = intPart.replace(/\./g, '');
    if (!/^\d*$/.test(dec) || dec.length > 2) return NaN;
    if (intPart === '' && dec === '') return NaN;
    const cents = parseInt(intPart || '0', 10) * 100 + parseInt((dec + '00').slice(0, 2), 10);
    if (!Number.isSafeInteger(cents)) return NaN;
    return neg ? -cents : cents;
  }
  /** cents -> "59,90" for inputs */
  function centsToInput(c) {
    if (c === null || c === undefined || c === '') return '';
    const n = Number(c), neg = n < 0, a = Math.abs(n);
    return (neg ? '-' : '') + Math.floor(a / 100) + ',' + String(a % 100).padStart(2, '0');
  }

  function date(iso, withTime) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return esc(iso);
    return withTime ? d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : d.toLocaleDateString('pt-BR');
  }
  const pad = (n) => String(n).padStart(2, '0');
  function toLocalInput(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function fromLocalInput(v) {
    if (!v) return null;
    const d = new Date(v);
    return isNaN(d) ? null : d.toISOString();
  }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  const LABELS = {
    order: { pending_payment: 'Aguardando pagamento', paid: 'Pago', preparing: 'Em separação', shipped: 'Enviado', delivered: 'Entregue', cancelled: 'Cancelado' },
    payment: { pending: 'Pendente', approved: 'Aprovado', rejected: 'Recusado', cancelled: 'Cancelado', refunded: 'Estornado', expired: 'Expirado' },
    shipment: { pending: 'Pendente', in_transit: 'Em trânsito', delivered: 'Entregue' },
    method: { pix: 'PIX', credit_card: 'Cartão de crédito', debit_card: 'Cartão de débito' }
  };
  const TONES = {
    order: { pending_payment: 'warn', paid: 'ok', preparing: 'pink', shipped: 'pink', delivered: 'ok', cancelled: 'danger' },
    payment: { pending: 'warn', approved: 'ok', rejected: 'danger', cancelled: 'muted', refunded: 'pink', expired: 'muted' },
    shipment: { pending: 'warn', in_transit: 'pink', delivered: 'ok' },
    method: {}
  };
  const label = (kind, code) => (code === null || code === undefined ? '—' : (LABELS[kind] && LABELS[kind][code]) || String(code));
  const badge = (kind, code) => code ? '<span class="badge ' + esc((TONES[kind] && TONES[kind][code]) || 'muted') + '">' + esc(label(kind, code)) + '</span>' : '—';
  const flag = (on, yes, no, noTone) => '<span class="badge ' + (on ? 'ok' : (noTone || 'muted')) + '">' + esc(on ? yes : no) + '</span>';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  function toast(msg, type) {
    const root = document.getElementById('toasts');
    if (!root) return;
    const t = document.createElement('div');
    t.className = 'toast ' + (type || 'info');
    t.textContent = msg;
    root.appendChild(t);
    setTimeout(() => t.remove(), type === 'error' ? 7000 : 3800);
  }
  const errMsg = (e) => (e && e.message) || 'Erro inesperado.';
  const toastErr = (e) => toast(errMsg(e), 'error');

  const loading = (msg) => '<div class="loading"><div class="spinner"></div>' + esc(msg || 'Carregando…') + '</div>';
  const empty = (msg) => '<div class="empty">' + esc(msg || 'Nada para mostrar.') + '</div>';
  const errorBox = (e) => '<div class="alert error" role="alert">' + esc(errMsg(e)) + '</div>';

  /* ---------- modal ---------- */
  const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  function modal(opts) {
    const root = document.getElementById('modal-root');
    const prev = document.activeElement;
    const back = document.createElement('div');
    back.className = 'modal-back';
    const id = 'm' + Math.random().toString(36).slice(2, 8);
    back.innerHTML = '<div class="modal' + (opts.wide ? ' wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="' + id + '-t">' +
      '<div class="modal-h"><h2 id="' + id + '-t">' + esc(opts.title || '') + '</h2><button type="button" class="icon-btn" data-close aria-label="Fechar">✕</button></div>' +
      '<div class="modal-b"></div>' + (opts.footer === false ? '' : '<div class="modal-f"></div>') + '</div>';
    const box = back.firstChild, body = $('.modal-b', box), foot = $('.modal-f', box);
    if (typeof opts.body === 'string') body.innerHTML = opts.body; else if (opts.body) body.appendChild(opts.body);
    let closed = false;
    const api = { root: box, body, foot };
    function close(result) {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      back.remove();
      if (prev && prev.focus) { try { prev.focus(); } catch (e) { /* ignore */ } }
      if (opts.onClose) opts.onClose(result);
    }
    function onKey(ev) {
      // only the top-most modal handles keys
      if (root.lastElementChild !== back) return;
      if (ev.key === 'Escape') { ev.stopPropagation(); close(); return; }
      if (ev.key === 'Tab') {
        const f = $$(FOCUSABLE, box).filter((x) => x.offsetParent !== null);
        if (!f.length) { ev.preventDefault(); return; }
        const first = f[0], last = f[f.length - 1];
        if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
        else if (!ev.shiftKey && (document.activeElement === last || !box.contains(document.activeElement))) { ev.preventDefault(); first.focus(); }
      }
    }
    back.addEventListener('mousedown', (ev) => { if (ev.target === back && !opts.static) close(); });
    box.addEventListener('click', (ev) => { if (ev.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', onKey, true);
    root.appendChild(back);
    api.close = close;
    api.addButton = (text, cls, handler) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn ' + (cls || ''); b.textContent = text;
      if (handler) b.addEventListener('click', () => handler(b));
      foot.appendChild(b);
      return b;
    };
    setTimeout(() => {
      const f = $(opts.focus || 'input:not([type=hidden]),select,textarea', body) || $('button', foot) || $('[data-close]', box);
      if (f) f.focus();
    }, 0);
    return api;
  }

  function confirm(opts) {
    return new Promise((resolve) => {
      let answer = false;
      const m = modal({
        title: opts.title || 'Confirmar',
        body: '<p>' + esc(opts.message || '') + '</p>',
        focus: '.none',
        onClose: () => resolve(answer)
      });
      m.addButton(opts.cancelText || 'Cancelar', 'btn-outline', () => m.close());
      const ok = m.addButton(opts.okText || 'Confirmar', opts.danger ? 'btn-danger' : '', () => { answer = true; m.close(); });
      ok.focus();
    });
  }

  /* ---------- forms ---------- */
  function clearErrors(form) {
    $$('.f.invalid', form).forEach((f) => f.classList.remove('invalid'));
    $$('.f .err', form).forEach((e) => e.remove());
    $$('.form-alert', form).forEach((e) => e.remove());
  }
  /** Shows error.fields next to inputs ([data-field] wrappers). Returns messages that found no field. */
  function showErrors(form, err, aliases) {
    clearErrors(form);
    const fields = (err && err.fields) || {};
    const orphan = [];
    Object.keys(fields).forEach((key) => {
      let k = (aliases && aliases[key]) || key;
      k = k.replace(/\[(\d+)\]/g, '.$1');
      let wrap = form.querySelector('[data-field="' + k.replace(/"/g, '') + '"]');
      if (!wrap && /_cents$/.test(k)) wrap = form.querySelector('[data-field="' + k.replace(/_cents$/, '') + '"]');
      if (!wrap) {
        const m = /^variants?\.(\d+)\.(\w+)$/.exec(k);
        if (m) wrap = form.querySelector('[data-field="variants.' + m[1] + '.' + m[2].replace(/_cents$/, '') + '"]');
      }
      if (wrap) {
        wrap.classList.add('invalid');
        const s = document.createElement('span');
        s.className = 'err'; s.textContent = fields[key];
        wrap.appendChild(s);
      } else orphan.push(fields[key]);
    });
    const top = (err && err.message) || '';
    const msgs = Object.keys(fields).length ? orphan : (top ? [top] : []);
    if (msgs.length || (top && Object.keys(fields).length)) {
      const a = document.createElement('div');
      a.className = 'alert error form-alert'; a.setAttribute('role', 'alert');
      a.textContent = (top && Object.keys(fields).length ? top + (orphan.length ? ' ' : '') : '') + (Object.keys(fields).length ? orphan.join(' ') : msgs.join(' '));
      form.insertBefore(a, form.firstChild);
    }
    const first = form.querySelector('.f.invalid input,.f.invalid select,.f.invalid textarea');
    if (first) first.focus();
  }
  /** Marks a single field invalid client-side. */
  function fieldError(form, name, msg) {
    const e = { fields: {} }; e.fields[name] = msg;
    const existing = $$('.f.invalid', form).length;
    if (!existing) clearErrors(form);
    showErrors(form, e);
  }
  /** Runs async fn with button disabled. */
  async function busy(btn, fn) {
    const label = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
    try { return await fn(); }
    finally { if (btn) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = label; } }
  }

  function field(name, labelText, control, opts) {
    opts = opts || {};
    return '<div class="f ' + esc(opts.cls || '') + '" data-field="' + esc(name) + '"><label for="' + esc(opts.id || 'f-' + name) + '">' + esc(labelText) + '</label>' + control +
      (opts.hint ? '<span class="hint">' + esc(opts.hint) + '</span>' : '') + '</div>';
  }
  const input = (name, value, attrs, type) => '<input type="' + (type || 'text') + '" id="f-' + esc(name) + '" name="' + esc(name) + '" value="' + esc(value === null || value === undefined ? '' : value) + '" ' + (attrs || '') + '>';
  function select(name, options, value, attrs) {
    return '<select id="f-' + esc(name) + '" name="' + esc(name) + '" ' + (attrs || '') + '>' + options.map((o) =>
      '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(value === null || value === undefined ? '' : value) ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>';
  }
  const check = (name, text, on) => '<label class="check"><input type="checkbox" name="' + esc(name) + '"' + (on ? ' checked' : '') + '> ' + esc(text) + '</label>';

  /* ---------- pagination ---------- */
  function pager(el, data, cb) {
    if (!el) return;
    const pages = data.pages || 1, page = data.page || 1;
    el.innerHTML = '<span>' + num(data.total) + ' registro(s) · página ' + page + ' de ' + pages + '</span>' +
      '<span class="btns"><button type="button" class="btn btn-outline btn-sm" data-p="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + '>‹ Anterior</button>' +
      '<button type="button" class="btn btn-outline btn-sm" data-p="' + (page + 1) + '"' + (page >= pages ? ' disabled' : '') + '>Próxima ›</button></span>';
    el.onclick = (ev) => {
      const b = ev.target.closest('[data-p]');
      if (b && !b.disabled) cb(Number(b.dataset.p));
    };
  }

  function table(headers, rowsHtml, opts) {
    opts = opts || {};
    return '<div class="table-wrap"><table><thead><tr>' + headers.map((h) => {
      const isObj = typeof h === 'object';
      return '<th' + (isObj && h.num ? ' class="num"' : '') + '>' + esc(isObj ? h.t : h) + '</th>';
    }).join('') + '</tr></thead><tbody>' + rowsHtml + '</tbody></table></div>';
  }

  function head(title, actionsHtml, crumbs) {
    return '<div class="page-head"><div style="flex:1;min-width:160px">' + (crumbs ? '<div class="crumbs">' + crumbs + '</div>' : '') + '<h1>' + esc(title) + '</h1></div>' +
      (actionsHtml ? '<div class="actions">' + actionsHtml + '</div>' : '') + '</div>';
  }

  /** category tree flatten with depth, from flat admin list. */
  function categoryTree(items) {
    const by = {};
    items.forEach((c) => { const k = c.parent_id || 0; (by[k] = by[k] || []).push(c); });
    Object.keys(by).forEach((k) => by[k].sort((a, b) => (a.position - b.position) || String(a.name).localeCompare(b.name, 'pt-BR')));
    const out = [], seen = new Set();
    (function walk(pid, depth) {
      (by[pid] || []).forEach((c) => { if (seen.has(c.id)) return; seen.add(c.id); out.push({ c, depth }); walk(c.id, depth + 1); });
    })(0, 0);
    items.forEach((c) => { if (!seen.has(c.id)) out.push({ c, depth: 0 }); }); // orphans
    return out;
  }
  const indent = (name, depth) => (depth ? '  '.repeat(depth) + '└ ' : '') + name;

  window.UI = {
    esc, money, num, parseMoney, centsToInput, date, toLocalInput, fromLocalInput, ymd, label, badge, flag, $, $$, debounce,
    toast, toastErr, errMsg, loading, empty, errorBox, modal, confirm, clearErrors, showErrors, fieldError, busy,
    field, input, select, check, pager, table, head, categoryTree, indent
  };
})();
