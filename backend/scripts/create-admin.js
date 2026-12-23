'use strict';
/**
 * Cria um administrador, ou redefine a senha de um usuário.
 *   Interativo:       npm run admin:create
 *   Sem interação:    ADMIN_NAME="Maria Silva" ADMIN_EMAIL=maria@exemplo.com ADMIN_PASSWORD='SenhaForte123' npm run admin:create
 *   Redefinir senha:  npm run admin:reset -- email@dologin.com     (pede a nova senha; ou ADMIN_PASSWORD=...)
 * A senha nunca é impressa nem gravada em texto puro (hash scrypt).
 */
const readline = require('node:readline');
const db = require('../lib/db');
const users = require('../repositories/userRepository');
const { Fields } = require('../lib/validators');
const { hashPassword } = require('../lib/security');
const { HttpError } = require('../lib/errors');

function ask(rl, question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    if (!hidden) return rl.question(question, resolve);
    const out = rl.output;
    const orig = rl._writeToOutput;
    process.stdout.write(question);
    rl._writeToOutput = () => {};
    rl.question('', (a) => { rl._writeToOutput = orig; out.write('\n'); resolve(a); });
  });
}

async function main() {
  db.init();
    const r = process.argv.indexOf('--reset-password');
  if (r !== -1) {
    const email = String(process.argv[r + 1] || '').trim().toLowerCase();
    const u = users.findByEmail(email);
    if (!u) throw new Error(`Nenhum usuário com o e-mail ${email}. Confira o e-mail digitado.`);
    let pwd = process.env.ADMIN_PASSWORD;
    if (!pwd) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
      pwd = await ask(rl, 'Nova senha (mín. 8, letras e números): ', { hidden: true });
      const again = await ask(rl, 'Repita a nova senha: ', { hidden: true });
      rl.close();
      if (pwd !== again) throw new Error('As senhas não conferem. Nada foi alterado.');
    }
    const f = new Fields({ password: pwd });
    f.password();
    const v = f.done();
    users.setPassword(u.id, await hashPassword(v.password)); // também zera tentativas erradas e desbloqueia
    users.deleteSessionsOfUser(u.id);
    users.audit(null, 'password_reset_cli', 'user', u.id);
    console.log(`Senha de ${u.email} redefinida. Conta desbloqueada.`);
    return;
  }

  const env = process.env;
  let input;
  if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
    input = { name: env.ADMIN_NAME, email: env.ADMIN_EMAIL, phone: env.ADMIN_PHONE, password: env.ADMIN_PASSWORD };
  } else {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    input = {
      name: await ask(rl, 'Nome completo: '),
      email: await ask(rl, 'E-mail (será o login): '),
      password: await ask(rl, 'Senha (mín. 8, letras e números): ', { hidden: true }),
    };
    rl.close();
  }
  const f = new Fields(input);
  f.str('name', 'Nome', { min: 2, max: 100 });
  f.email();
  f.password();
  const v = f.done();
  if (users.findByEmail(v.email)) throw new Error('Já existe um usuário com este e-mail. Para trocar a senha use: npm run admin:reset -- ' + v.email);
  const id = users.create({ name: v.name, email: v.email, phone: null, passwordHash: await hashPassword(v.password), role: 'admin' });
  users.audit(null, 'admin.create', 'user', id);
  console.log(`Administrador criado: ${v.email}. Acesse /admin/ para entrar.`);
}

main().catch((e) => {
  if (e instanceof HttpError && e.fields) { console.error('Dados inválidos:'); Object.entries(e.fields).forEach(([k, m]) => console.error(`  - ${k}: ${m}`)); }
  else console.error(e.message || e);
  process.exitCode = 1;
}).finally(() => db.close());
