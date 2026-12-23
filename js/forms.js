'use strict';
/* Formulários públicos: denúncia e contato. Enviam para o painel (Admin > Denúncias / Mensagens). */
(function () {
  const { esc, $, post } = P;

  function clearErrs(form) { form.querySelectorAll('.err').forEach((e) => e.remove()); form.querySelectorAll('.invalid').forEach((e) => e.classList.remove('invalid')); const a = $('.alert.error', form); if (a) a.remove(); }
  function showErrs(form, e) {
    clearErrs(form);
    const f = (e && e.fields) || {};
    Object.keys(f).forEach((k) => {
      const el = form.elements[k]; if (!el) return;
      el.classList.add('invalid');
      const host = el.closest('.check') || el;
      host.insertAdjacentHTML('afterend', '<div class="err" role="alert">' + esc(f[k]) + '</div>');
    });
    const msg = e && e.fields ? 'Confira os campos destacados.' : (e && e.message) || 'Não foi possível enviar.';
    form.insertAdjacentHTML('afterbegin', '<div class="alert error" role="alert">' + esc(msg) + '</div>');
    const first = form.querySelector('.invalid'); if (first) first.focus(); else form.scrollIntoView({ block: 'nearest' });
  }
  const read = (form) => {
    const o = {};
    Array.from(form.elements).forEach((el) => { if (!el.name) return; o[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
    return o;
  };
  const consent = '<label class="check"><input type="checkbox" name="consent" value="1"><span>Li e concordo com a <a href="/privacidade.html" target="_blank">Política de Privacidade</a>.</span></label>';
  const honeypot = '<div class="hp" aria-hidden="true"><label>Não preencha este campo<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>';

  function denuncia(box, categories, opts) {
    opts = opts || {};
    const id = opts.id || 'd';
    box.innerHTML = '<form class="form" novalidate>' +
      '<div class="emergency"><b>Emergência?</b> Ligue 190 (Polícia), 192 (SAMU) ou 193 (Bombeiros). Violência contra a mulher: 180. Este formulário não substitui o boletim de ocorrência.</div>' +
      '<label for="' + id + '-cat">Tipo de denúncia</label><select id="' + id + '-cat" name="category"><option value="">Escolha…</option>' + categories.map((c) => '<option value="' + esc(c.value) + '">' + esc(c.label) + '</option>').join('') + '</select>' +
      '<label for="' + id + '-sub">Assunto</label><input id="' + id + '-sub" type="text" name="subject" maxlength="120" placeholder="Resuma em uma frase">' +
      '<label for="' + id + '-desc">O que aconteceu?</label><textarea id="' + id + '-desc" name="description" maxlength="4000" placeholder="Conte com detalhes: o que, quando, quem e onde."></textarea>' +
      '<label for="' + id + '-loc">Local <span class="opt">(cidade, bairro ou endereço)</span></label><input id="' + id + '-loc" type="text" name="location" maxlength="160">' +
      '<label for="' + id + '-dt">Data do fato <span class="opt">(opcional)</span></label><input id="' + id + '-dt" type="date" name="occurred_on">' +
      '<label class="check"><input type="checkbox" name="anonymous" checked><span>Quero enviar de forma <b>anônima</b>.</span></label>' +
      '<div class="ident" hidden><label for="' + id + '-nm">Seu nome <span class="opt">(opcional)</span></label><input id="' + id + '-nm" type="text" name="reporter_name" maxlength="100" autocomplete="name">' +
      '<label for="' + id + '-ct">E-mail ou telefone para retorno <span class="opt">(opcional)</span></label><input id="' + id + '-ct" type="text" name="reporter_contact" maxlength="120" autocomplete="off"></div>' +
      honeypot + consent +
      '<div class="actions"><button class="btn orange block" type="submit">Enviar denúncia</button></div></form>';
    const form = $('form', box), ident = $('.ident', box);
    form.elements.anonymous.addEventListener('change', () => { ident.hidden = form.elements.anonymous.checked; });
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault(); clearErrs(form);
      const btn = $('button[type=submit]', form); btn.disabled = true; btn.textContent = 'Enviando…';
      try {
        const out = await post('/api/reports', read(form));
        box.innerHTML = '<div class="alert ok" role="status"><b>Denúncia enviada. Obrigado por colaborar!</b><div class="protocol">' + esc(out.protocol) + '</div>' +
          '<p style="margin:0">Guarde este número de protocolo. Nossa equipe vai analisar o relato. ' + (form.elements.anonymous.checked ? 'Como você escolheu o anonimato, não guardamos seus dados pessoais.' : 'Se você deixou um contato, podemos procurá-lo.') + '</p></div>' +
          '<button class="btn block" type="button" id="again">Enviar outra denúncia</button>';
        $('#again', box).onclick = () => denuncia(box, categories, opts);
        box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } catch (e) { showErrs(form, e); btn.disabled = false; btn.textContent = 'Enviar denúncia'; }
    });
  }

  function contato(box) {
    box.innerHTML = '<form class="form" novalidate>' +
      '<label for="c-nm">Seu nome</label><input id="c-nm" type="text" name="name" maxlength="100" autocomplete="name">' +
      '<label for="c-em">E-mail</label><input id="c-em" type="email" name="email" maxlength="120" autocomplete="email">' +
      '<label for="c-ph">Telefone / WhatsApp <span class="opt">(com DDD)</span></label><input id="c-ph" type="tel" name="phone" maxlength="25" autocomplete="tel">' +
      '<label for="c-su">Assunto</label><input id="c-su" type="text" name="subject" maxlength="120">' +
      '<label for="c-ms">Mensagem</label><textarea id="c-ms" name="message" maxlength="3000"></textarea>' +
      honeypot + consent + '<div class="actions"><button class="btn orange" type="submit">Enviar mensagem</button></div></form>';
    const form = $('form', box);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault(); clearErrs(form);
      const btn = $('button[type=submit]', form); btn.disabled = true; btn.textContent = 'Enviando…';
      try {
        await post('/api/contact', read(form));
        box.innerHTML = '<div class="alert ok" role="status"><b>Mensagem enviada!</b> Obrigado pelo contato. Responderemos assim que possível.</div>';
        box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } catch (e) { showErrs(form, e); btn.disabled = false; btn.textContent = 'Enviar mensagem'; }
    });
  }
  window.Forms = { denuncia, contato };
})();
