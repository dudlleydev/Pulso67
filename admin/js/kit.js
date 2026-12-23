'use strict';
/* Utilitários do painel (datas locais, selos de situação, WhatsApp, gráficos, formulários). Global: K */
(function () {
  const { esc } = UI;
  const pad = (n) => String(n).padStart(2, '0');
  const DOW = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const DOW_LONG = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  const utc = (ymd) => new Date(ymd + 'T00:00:00Z');
  const ymdOf = (d) => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  const addDays = (ymd, n) => ymdOf(new Date(utc(ymd).getTime() + n * 86400000));
  const weekday = (ymd) => utc(ymd).getUTCDay();
  const fmtYmd = (s) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '—');
  const fmtShort = (s) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '—');
  const hm = (min) => pad(Math.floor(min / 60)) + ':' + pad(min % 60);
  const toMin = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
  const monthStart = (ymd) => ymd.slice(0, 7) + '-01';
  const monthEnd = (ymd) => { const d = utc(monthStart(ymd)); return ymdOf(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))); };
  const addMonths = (ymd, n) => { const d = utc(monthStart(ymd)); return ymdOf(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1))); };
  const dayName = (ymd) => DOW_LONG[weekday(ymd)] + ', ' + fmtShort(ymd);
  const fmtPhone = (d) => { d = String(d || ''); return d.length === 11 ? '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7) : d.length === 10 ? '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6) : d; };
  const waLink = (phone, text) => (phone ? 'https://wa.me/55' + String(phone).replace(/\D/g, '') + (text ? '?text=' + encodeURIComponent(text) : '') : '');

  const APPT = { scheduled: ['Aguardando confirmação', 'warn'], confirmed: ['Confirmado', 'gold'], completed: ['Concluído', 'ok'], cancelled: ['Cancelado', 'muted'], no_show: ['Faltou', 'danger'] };
  const CMD = { open: ['Aberta', 'warn'], awaiting_payment: ['A receber', 'danger'], paid: ['Paga', 'ok'], cancelled: ['Cancelada', 'muted'] };
  const METHOD = { cash: 'Dinheiro', pix: 'PIX', credit_card: 'Cartão de crédito', debit_card: 'Cartão de débito', transfer: 'Transferência', other: 'Outro' };
  const EXP = { paid: ['Paga', 'ok'], pending: ['A pagar', 'warn'], overdue: ['Vencida', 'danger'] };
  const MSG = { confirmation: 'Confirmação', reminder: 'Lembrete', thanks: 'Agradecimento', birthday: 'Aniversário', return: 'Retorno', cancellation: 'Cancelamento' };
  const badge = (map, k) => (map[k] ? '<span class="badge ' + map[k][1] + '">' + esc(map[k][0]) + '</span>' : esc(k));

  const money = UI.money;
  const methodOptions = Object.keys(METHOD).map((k) => [k, METHOD[k]]);

  /** Gráfico de barras simples. items: [{label, v, v2?}] */
  function bars(items, opts) {
    opts = opts || {};
    const max = Math.max(1, ...items.map((i) => Math.max(i.v || 0, i.v2 || 0)));
    const fmt = opts.fmt || money;
    const cols = items.map((i) => {
      const h = (x) => Math.max(x ? 2 : 0, Math.round((x / max) * 100)) + '%';
      const tip = esc(i.label + ': ' + fmt(i.v || 0) + (i.v2 !== undefined ? ' · ' + (opts.name2 || 'Saídas') + ': ' + fmt(i.v2 || 0) : ''));
      return '<div class="b" title="' + tip + '" aria-label="' + tip + '">' + (i.v2 !== undefined ? '<div class="pair"><span style="height:' + h(i.v) + '"></span><span class="exp" style="height:' + h(i.v2) + '"></span></div>' : '<span style="height:' + h(i.v) + '"></span>') + '</div>';
    }).join('');
    const first = items[0] && items[0].label, last = items.length > 1 && items[items.length - 1].label;
    return '<div class="bars" role="img" aria-label="' + esc(opts.title || 'Gráfico') + '">' + cols + '</div><div class="bars-x"><span>' + esc(first || '') + '</span><span>' + esc(last || '') + '</span></div>';
  }
  function hbars(items, fmt) {
    const max = Math.max(1, ...items.map((i) => i.v));
    fmt = fmt || money;
    return items.map((i) => '<div class="hbar"><span title="' + esc(i.label) + '">' + esc(i.label) + '</span><span class="t"><i style="width:' + Math.round((i.v / max) * 100) + '%"></i></span><b>' + esc(fmt(i.v)) + '</b></div>').join('') || UI.empty('Sem dados no período.');
  }

  /** Lê um <form> em objeto simples (checkbox → boolean). Campos de dinheiro: data-money → centavos. */
  function read(form) {
    const o = {};
    Array.from(form.elements).forEach((el) => {
      if (!el.name || el.disabled) return;
      if (el.type === 'checkbox') { o[el.name] = el.checked; return; }
      if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; return; }
      let v = el.value;
      if (el.dataset.money !== undefined) { const c = UI.parseMoney(v); o[el.name.replace(/_cents$/, '') + '_cents'] = v === '' ? null : c; if (Number.isNaN(c)) o.__bad = (o.__bad || []).concat(el.name); return; }
      o[el.name] = v;
    });
    return o;
  }
  const moneyInput = (name, cents, attrs) => '<input type="text" inputmode="decimal" id="f-' + name + '" name="' + name + '" data-money value="' + esc(UI.centsToInput(cents)) + '" placeholder="0,00" ' + (attrs || '') + '>';
  const strip = (o) => { delete o.__bad; return o; };
  const toastOk = (m) => UI.toast(m, 'success');

  /** Modal com formulário: onSubmit(dados) deve retornar Promise; erros da API aparecem nos campos. */
  function formModal(opts) {
    const m = UI.modal({ title: opts.title, wide: opts.wide, body: '<form novalidate id="mf">' + opts.html + '</form>' });
    const form = UI.$('#mf', m.root);
    if (opts.afterRender) opts.afterRender(form, m);
    const save = m.addButton(opts.okText || 'Salvar', '', () => form.requestSubmit());
    m.addButton('Cancelar', 'btn-outline', () => m.close());
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const data = read(form);
      if (data.__bad) { UI.showErrors(form, { fields: data.__bad.reduce((a, k) => { a[k] = 'Valor inválido.'; return a; }, {}) }); return; }
      await UI.busy(save, async () => {
        try { const r = await opts.onSubmit(strip(data), form); m.close(r); } catch (e) { UI.showErrors(form, e, opts.aliases); }
      });
    });
    return m;
  }
  function tabs(root, defs, current, onPick) {
    root.innerHTML = '<div class="tabs" role="tablist">' + defs.map((d) => '<button type="button" role="tab" data-t="' + d[0] + '" class="' + (d[0] === current ? 'on' : '') + '">' + esc(d[1]) + '</button>').join('') + '</div>';
    root.onclick = (ev) => { const b = ev.target.closest('[data-t]'); if (b) onPick(b.dataset.t); };
  }
  const isAdmin = () => Api.user && Api.user.role === 'admin';
  const dl = (name, blob) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); };
  const periodBar = (from, to) => '<div class="toolbar"><div class="f"><label for="p-from">De</label><input type="date" id="p-from" value="' + from + '"></div><div class="f"><label for="p-to">Até</label><input type="date" id="p-to" value="' + to + '"></div>' +
    '<button type="button" class="btn btn-outline" data-p="this">Este mês</button><button type="button" class="btn btn-outline" data-p="last">Mês passado</button><button type="button" class="btn btn-outline" data-p="30">30 dias</button><button type="button" class="btn" id="p-go">Aplicar</button></div>';
  function bindPeriod(root, today, go) {
    const f = UI.$('#p-from', root), t = UI.$('#p-to', root);
    root.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-p],#p-go'); if (!b) return;
      if (b.dataset.p === 'this') { f.value = monthStart(today); t.value = monthEnd(today); }
      else if (b.dataset.p === 'last') { const m = addMonths(today, -1); f.value = monthStart(m); t.value = monthEnd(m); }
      else if (b.dataset.p === '30') { f.value = addDays(today, -29); t.value = today; }
      go(f.value, t.value);
    });
  }

  window.K = { pad, DOW, DOW_LONG, MONTHS, utc, ymdOf, addDays, weekday, fmtYmd, fmtShort, hm, toMin, monthStart, monthEnd, addMonths, dayName, fmtPhone, waLink,
    APPT, CMD, METHOD, EXP, MSG, badge, money, methodOptions, bars, hbars, read, moneyInput, toastOk, formModal, tabs, isAdmin, dl, periodBar, bindPeriod };
})();
