import { randomUUID } from 'node:crypto';
import { CmsUnavailableError } from './errors.js';

/**
 * The only code that talks to the CMS. Adds a time limit and one retry.
 */
export class CmsClient {
  // Normal calls take up to 3s, so 4s means "probably never coming back".
  constructor(cms, { timeoutMs = 4000, attempts = 2 } = {}) {
    this.cms = cms;
    this.timeoutMs = timeoutMs;
    this.attempts = attempts;
  }

  getCard(cmsRef) {
    return this.#withRetry(() => this.cms.getCard(cmsRef));
  }

  submitChange(cmsRef, field, value) {
    // Created once, outside the retry, so the CMS can recognise a repeat.
    const requestId = randomUUID();
    return this.#withRetry(() => this.cms.submitChange(cmsRef, { requestId, field, value }));
  }

  async #withRetry(call) {
    let lastError;
    for (let attempt = 1; attempt <= this.attempts; attempt++) {
      try {
        return await this.#withTimeout(call());
      } catch (error) {
        lastError = error;
        console.warn(`CMS call failed (attempt ${attempt}/${this.attempts}): ${error.message}`);
      }
    }
    throw new CmsUnavailableError('CMS did not give a usable response', { cause: lastError });
  }

  async #withTimeout(promise) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timed out')), this.timeoutMs);
    });
    try {
      return await Promise.race([promise, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}
