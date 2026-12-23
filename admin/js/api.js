'use strict';
/* API wrapper: JSON + CSRF + normalized errors. Global: Api */
(function () {
  class ApiError extends Error {
    constructor(status, code, message, fields) {
      super(message || 'Erro inesperado.');
      this.name = 'ApiError';
      this.status = status;
      this.code = code || 'ERROR';
      this.fields = fields || null;
    }
  }

  const Api = {
    ApiError,
    csrf: null,
    user: null,
    onUnauthorized: null,

    async session() {
      const res = await fetch('/api/session', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const data = await Api._parse(res);
      if (!res.ok) throw Api._err(res, data);
      Api.csrf = data.csrfToken || null;
      Api.user = data.user || null;
      return data;
    },

    async _parse(res) {
      const text = await res.text();
      if (!text) return null;
      try { return JSON.parse(text); } catch (e) { return { _raw: text }; }
    },

    _err(res, data) {
      const e = data && data.error;
      if (e && typeof e === 'object') return new ApiError(res.status, e.code, e.message, e.fields);
      const fallback = {
        401: 'Sessão expirada. Entre novamente.', 403: 'Sem permissão para esta ação.', 404: 'Não encontrado.',
        413: 'Arquivo grande demais.', 429: 'Muitas requisições. Aguarde um instante.',
        502: 'Falha em serviço externo.', 503: 'Serviço indisponível.'
      };
      return new ApiError(res.status, 'HTTP_' + res.status, fallback[res.status] || ('Erro ' + res.status + '.'), null);
    },

    async _send(method, path, body, headers, retried) {
      const h = Object.assign({ Accept: 'application/json' }, headers || {});
      if (method !== 'GET') {
        if (!Api.csrf) { try { await Api.session(); } catch (e) { /* ignore */ } }
        if (Api.csrf) h['X-CSRF-Token'] = Api.csrf;
      }
      let res;
      try {
        res = await fetch(path, { method, headers: h, body, credentials: 'same-origin' });
      } catch (e) {
        throw new ApiError(0, 'NETWORK', 'Não foi possível conectar ao servidor.', null);
      }
      const data = await Api._parse(res);
      if (!res.ok) {
        const err = Api._err(res, data);
        if (err.code === 'CSRF_INVALID' && !retried) {
          await Api.session().catch(() => {});
          return Api._send(method, path, body, headers, true);
        }
        if (err.status === 401 && Api.onUnauthorized) Api.onUnauthorized(err);
        throw err;
      }
      return data;
    },

    request(method, path, body) {
      const headers = {};
      let payload;
      if (body !== undefined && body !== null) {
        headers['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
      }
      return Api._send(method, path, payload, headers);
    },
    get(path) { return Api.request('GET', path); },
    post(path, body) { return Api.request('POST', path, body === undefined ? {} : body); },
    put(path, body) { return Api.request('PUT', path, body === undefined ? {} : body); },
    del(path) { return Api.request('DELETE', path); },

    /** Raw binary upload (images). */
    upload(path, file) {
      return Api._send('POST', path, file, { 'Content-Type': file.type });
    },

    /** Build query string skipping empty values. */
    qs(obj) {
      const p = new URLSearchParams();
      Object.keys(obj || {}).forEach((k) => {
        const v = obj[k];
        if (v !== undefined && v !== null && v !== '' && v !== false) p.set(k, v === true ? '1' : String(v));
      });
      const s = p.toString();
      return s ? '?' + s : '';
    }
  };

  window.Api = Api;
})();
