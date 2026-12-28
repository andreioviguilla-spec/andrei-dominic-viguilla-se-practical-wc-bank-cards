import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const noResponse = () => new Promise(() => {}); // never settles

// Real behaviour from Appendix D: about 1 in 10 calls gets no response.
// Half are lost before the CMS sees them, half after it has done the work.
function randomFault() {
  const roll = Math.random();
  if (roll < 0.05) return 'LOST_REQUEST';
  if (roll < 0.1) return 'LOST_RESPONSE';
  return 'NONE';
}

/**
 * Pretend Cards Management System. The options let tests remove the randomness.
 */
export class CmsStub {
  constructor(initialCards, options = {}) {
    this.latency = options.latency ?? (() => 1000 + Math.random() * 2000);
    this.fault = options.fault ?? randomFault;
    this.applyDelay = options.applyDelay ?? (() => 5000 + Math.random() * 55000);
    this.now = options.now ?? Date.now;

    this.changesByRequestId = new Map();
    this.cards = new Map(
      Object.entries(initialCards).map(([ref, card]) => [
        ref,
        { status: card.status, controls: { ...card.controls }, pending: {} },
      ]),
    );
  }

  getCard(cmsRef) {
    return this.#call(() => {
      const card = this.#load(cmsRef);
      return {
        status: card.status,
        controls: card.controls,
        pending: {
          status: card.pending.status?.value ?? null,
          controls: card.pending.controls?.value ?? null,
        },
      };
    });
  }

  /** field is 'status' or 'controls'. Repeating a requestId never applies a change twice. */
  submitChange(cmsRef, { requestId, field, value }) {
    return this.#call(() => {
      const card = this.#load(cmsRef);

      const existing = this.changesByRequestId.get(requestId);
      if (existing) return { changeId: existing.changeId, state: existing.state };

      const pending = card.pending[field];
      if (field === 'status' && value === 'LOCKED' && pending?.value === value) {
        this.changesByRequestId.set(requestId, pending);
        return { changeId: pending.changeId, state: pending.state };
      }

      const change = { changeId: randomUUID(), field, value: structuredClone(value) };
      const alreadyInEffect = !card.pending[field] && isDeepStrictEqual(card[field], value);

      if (alreadyInEffect) {
        change.state = 'APPLIED';
      } else {
        change.state = 'PENDING';
        change.appliesAt = this.now() + this.applyDelay();
        // A newer change to the same field replaces one still waiting.
        if (card.pending[field]) card.pending[field].state = 'SUPERSEDED';
        card.pending[field] = change;
      }

      this.changesByRequestId.set(requestId, change);
      return { changeId: change.changeId, state: change.state };
    });
  }

  async #call(work) {
    const fault = this.fault();
    await sleep(this.latency());
    if (fault === 'LOST_REQUEST') return noResponse();
    const result = structuredClone(work());
    if (fault === 'LOST_RESPONSE') return noResponse();
    return result;
  }

  // Applies any change whose waiting time is over, then returns the card.
  #load(cmsRef) {
    const card = this.cards.get(cmsRef);
    if (!card) throw new Error('CMS: unknown card reference');
    for (const [field, change] of Object.entries(card.pending)) {
      if (change.appliesAt <= this.now()) {
        card[field] = change.value;
        change.state = 'APPLIED';
        delete card.pending[field];
      }
    }
    return card;
  }
}
