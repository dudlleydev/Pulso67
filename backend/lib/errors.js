'use strict';
/** Erros de negócio/HTTP. O app converte HttpError em { error: { code, message, fields } }. */
class HttpError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.fields = fields || null;
  }
}

const E = {
  badRequest: (m = 'Requisição inválida.', code = 'BAD_REQUEST') => new HttpError(400, code, m),
  unauthenticated: (m = 'Faça login para continuar.', code = 'UNAUTHENTICATED') => new HttpError(401, code, m),
  forbidden: (m = 'Você não tem permissão para esta ação.', code = 'FORBIDDEN') => new HttpError(403, code, m),
  notFound: (m = 'Não encontrado.') => new HttpError(404, 'NOT_FOUND', m),
  conflict: (m, code = 'CONFLICT', fields) => new HttpError(409, code, m, fields),
  tooLarge: (m = 'Conteúdo grande demais.') => new HttpError(413, 'PAYLOAD_TOO_LARGE', m),
  validation: (fields, m = 'Verifique os campos informados.') => new HttpError(422, 'VALIDATION_ERROR', m, fields),
  unprocessable: (m, code = 'UNPROCESSABLE') => new HttpError(422, code, m),
  locked: (m) => new HttpError(423, 'ACCOUNT_LOCKED', m),
  rateLimited: (m = 'Muitas requisições. Aguarde um instante e tente novamente.') => new HttpError(429, 'RATE_LIMITED', m),
  provider: (m = 'Falha ao comunicar com o serviço externo. Tente novamente em instantes.') => new HttpError(502, 'PROVIDER_ERROR', m),
  unavailable: (code, m) => new HttpError(503, code, m),
};

module.exports = { HttpError, E };
