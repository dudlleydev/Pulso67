'use strict';
/**
 * Validação de entrada no servidor. `Fields` acumula erros por campo e lança
 * VALIDATION_ERROR (422) com { fields } quando há problemas.
 */
const { E } = require('./errors');

const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[A-Za-z]{2,}$/;
const UFS = new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));

const digits = (v) => String(v == null ? '' : v).replace(/\D/g, '');

function cleanText(v, { multiline = false } = {}) {
  let s = String(v == null ? '' : v).normalize('NFC').replace(CTRL, '');
  if (!multiline) s = s.replace(/[\r\n\t]+/g, ' ');
  return s.trim();
}

function isValidCpf(input) {
  const cpf = digits(input);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  for (let t = 9; t < 11; t++) {
    let sum = 0;
    for (let i = 0; i < t; i++) sum += Number(cpf[i]) * (t + 1 - i);
    const dv = ((sum * 10) % 11) % 10;
    if (dv !== Number(cpf[t])) return false;
  }
  return true;
}

function maskCpf(cpf) {
  const d = digits(cpf);
  if (d.length !== 11) return '***.***.***-**';
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

const isValidEmail = (e) => typeof e === 'string' && e.length <= 254 && EMAIL_RE.test(e);
const isValidPhone = (p) => { const d = digits(p); return d.length === 10 || d.length === 11; };
const isValidCep = (c) => /^\d{8}$/.test(digits(c)) && digits(c) !== '00000000';

/** 8–128 caracteres com pelo menos 1 letra e 1 número. */
function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
  if (pw.length > 128) return 'A senha deve ter no máximo 128 caracteres.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'A senha deve conter pelo menos uma letra e um número.';
  return null;
}

class Fields {
  constructor(body) {
    this.src = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
    this.errors = {};
    this.values = {};
  }
  fail(name, msg) { if (!this.errors[name]) this.errors[name] = msg; return this; }
  has(name) { return this.src[name] !== undefined; }

  str(name, label, { min = 1, max = 255, required = true, multiline = false, pattern, patternMsg, upper = false, lower = false } = {}) {
    let v = this.src[name];
    if (v === undefined || v === null || v === '') {
      if (required) this.fail(name, `${label} é obrigatório.`);
      this.values[name] = required ? '' : null;
      return this.values[name];
    }
    if (typeof v !== 'string' && typeof v !== 'number') { this.fail(name, `${label} inválido.`); return null; }
    v = cleanText(v, { multiline });
    if (upper) v = v.toUpperCase();
    if (lower) v = v.toLowerCase();
    if (v.length < min) this.fail(name, `${label} deve ter pelo menos ${min} caractere${min > 1 ? 's' : ''}.`);
    else if (v.length > max) this.fail(name, `${label} deve ter no máximo ${max} caracteres.`);
    else if (pattern && !pattern.test(v)) this.fail(name, patternMsg || `${label} inválido.`);
    this.values[name] = v;
    return v;
  }

  int(name, label, { min = -Infinity, max = Infinity, required = true, nullable = false } = {}) {
    let v = this.src[name];
    if (v === undefined || v === null || v === '') {
      if (required && !nullable) this.fail(name, `${label} é obrigatório.`);
      this.values[name] = null;
      return null;
    }
    if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) v = Number(v);
    if (typeof v !== 'number' || !Number.isInteger(v)) { this.fail(name, `${label} deve ser um número inteiro.`); return null; }
    if (v < min) this.fail(name, `${label} deve ser no mínimo ${min}.`);
    else if (v > max) this.fail(name, `${label} deve ser no máximo ${max}.`);
    this.values[name] = v;
    return v;
  }

  bool(name, { def = false } = {}) {
    const v = this.src[name];
    let r = def;
    if (v === true || v === 1 || v === '1' || v === 'true') r = true;
    else if (v === false || v === 0 || v === '0' || v === 'false') r = false;
    this.values[name] = r;
    return r;
  }

  email(name = 'email', label = 'E-mail') {
    const v = this.str(name, label, { max: 254, lower: true });
    if (v && !isValidEmail(v)) this.fail(name, 'Informe um e-mail válido.');
    return v;
  }
  cpf(name = 'cpf') {
    const v = this.str(name, 'CPF', { max: 20 });
    if (v) {
      if (!isValidCpf(v)) this.fail(name, 'CPF inválido.');
      else this.values[name] = digits(v);
    }
    return this.values[name];
  }
  phone(name = 'phone') {
    const v = this.str(name, 'Telefone', { max: 25 });
    if (v) {
      if (!isValidPhone(v)) this.fail(name, 'Informe um telefone com DDD (10 ou 11 dígitos).');
      else this.values[name] = digits(v);
    }
    return this.values[name];
  }
  cep(name = 'cep') {
    const v = this.str(name, 'CEP', { max: 12 });
    if (v) {
      if (!isValidCep(v)) this.fail(name, 'CEP inválido (8 dígitos).');
      else this.values[name] = digits(v);
    }
    return this.values[name];
  }
  uf(name = 'state') {
    const v = this.str(name, 'Estado (UF)', { max: 2, min: 2, upper: true });
    if (v && !UFS.has(v)) this.fail(name, 'UF inválida.');
    return v;
  }
  password(name = 'password') {
    const v = this.src[name];
    const p = passwordProblem(v);
    if (p) this.fail(name, p);
    this.values[name] = typeof v === 'string' ? v : '';
    return this.values[name];
  }

  done() {
    if (Object.keys(this.errors).length) throw E.validation(this.errors);
    return this.values;
  }
}

/** Valor inteiro de query string com limites; devolve `def` se ausente/ inválido. */
function qInt(v, def, min, max) {
  const n = Number.parseInt(v, 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

/** Escapa curingas de LIKE (usar com ESCAPE '\'). */
const likeEscape = (s) => String(s).replace(/[\\%_]/g, (c) => '\\' + c);

module.exports = {
  Fields, cleanText, digits, isValidCpf, maskCpf, isValidEmail, isValidPhone, isValidCep,
  passwordProblem, qInt, likeEscape, UFS,
};
