'use strict';
/**
 * Roteador mínimo com parâmetros (:id). Opções por rota:
 *   auth: 'user' | 'admin'     exige login / administrador
 *   rate: 'auth'|'backup'|'upload'  balde extra de limite de taxa
 *   raw: <bytes>               aceita corpo binário (upload) com esse limite
 *   csrf: false                dispensa CSRF (webhooks, autenticados por assinatura)
 *   session: 'create'          cria sessão anônima se não houver
 */
class Router {
  constructor() { this.routes = []; }

  add(method, pattern, opts, handler) {
    if (typeof opts === 'function') { handler = opts; opts = {}; }
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/\/+$/, '').split('/').map((seg) => {
      if (seg.startsWith(':')) { keys.push(seg.slice(1)); return '([^/]+)'; }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('/') + '/?$');
    this.routes.push({ method, pattern, re, keys, opts: opts || {}, handler });
  }

  get(p, o, h) { this.add('GET', p, o, h); }
  post(p, o, h) { this.add('POST', p, o, h); }
  put(p, o, h) { this.add('PUT', p, o, h); }
  patch(p, o, h) { this.add('PATCH', p, o, h); }
  del(p, o, h) { this.add('DELETE', p, o, h); }

  match(method, pathname) {
    let pathMatched = false;
    for (const r of this.routes) {
      const m = r.re.exec(pathname);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== method && !(method === 'HEAD' && r.method === 'GET')) continue;
      const params = {};
      r.keys.forEach((k, i) => {
        try { params[k] = decodeURIComponent(m[i + 1]); } catch (e) { params[k] = m[i + 1]; }
      });
      return { route: r, params };
    }
    return { route: null, pathMatched };
  }
}

module.exports = { Router };
