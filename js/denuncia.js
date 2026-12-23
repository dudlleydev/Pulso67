'use strict';
(async function () {
  const site = await P.init();
  if (site) Forms.denuncia(P.$('#den-form'), site.categories, { id: 'dp' });
  else P.$('#den-form').innerHTML = '<div class="alert error">Não foi possível carregar o formulário agora. Tente novamente em instantes.</div>';
})();
