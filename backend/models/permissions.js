'use strict';
/** Perfis: 'admin' acessa tudo (fontes RSS, configurações, usuários, backup). 'staff' (editor) cuida de denúncias, mensagens e notícias. */
const STAFF_MODULES = new Set(['denuncias', 'mensagens', 'noticias']);
const canAccess = (role, mod) => role === 'admin' || STAFF_MODULES.has(mod);
module.exports = { STAFF_MODULES, canAccess };
