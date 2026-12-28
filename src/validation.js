import { AppError } from './errors.js';

export const MAX_LIMIT_PESOS = 500000; // Assumption: the real maximum must come from the bank.

const TOGGLES = ['online', 'overseas', 'atm'];
const FIELDS = [...TOGGLES, 'perTransactionLimit'];

const invalid = (message) => new AppError(400, 'INVALID_CONTROLS', message);

// PUT replaces all controls, so every field is required and nothing is guessed.
export function parseControls(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw invalid('Send a JSON object with online, overseas, atm and perTransactionLimit.');
  }

  if (Object.keys(body).some((key) => !FIELDS.includes(key))) {
    throw invalid(`Only these fields are allowed: ${FIELDS.join(', ')}.`);
  }

  for (const field of TOGGLES) {
    if (typeof body[field] !== 'boolean') throw invalid(`${field} must be true or false.`);
  }

  const limit = body.perTransactionLimit;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT_PESOS) {
    throw invalid(`perTransactionLimit must be a whole peso amount from 1 to ${MAX_LIMIT_PESOS}.`);
  }

  return { online: body.online, overseas: body.overseas, atm: body.atm, perTransactionLimit: limit };
}
