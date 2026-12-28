import { AppError, CmsUnavailableError } from './errors.js';

const MESSAGES = {
  LOCKED: {
    PENDING: 'Your lock is in progress. Your card may still work for up to a minute from the original request.',
    APPLIED: 'Your card is locked.',
  },
  ACTIVE: {
    PENDING: 'Unlock requested. It can take up to a minute before you can use your card.',
    APPLIED: 'Your card is unlocked.',
  },
  CONTROLS: {
    PENDING: 'Update requested. Your previous settings may still apply for up to a minute.',
    APPLIED: 'Your card settings are up to date.',
  },
};

export class CardService {
  constructor(cards, cmsClient) {
    this.cards = new Map(cards.map((card) => [card.cardId, card]));
    this.cms = cmsClient;
    this.lastWrite = new Map(); // cardId -> promise of the latest write
  }

  // Always asks the CMS. We keep no copy of the status, so we can't show a stale one.
  async getCard(customerId, cardId) {
    const card = this.#findOwnedCard(customerId, cardId);
    try {
      const { status, controls, pending } = await this.cms.getCard(card.cmsRef);
      return { cardId, type: card.type, last4: card.last4, status, controls, pending };
    } catch (error) {
      if (!(error instanceof CmsUnavailableError)) throw error;
      throw new AppError(
        503,
        'CARD_STATUS_UNAVAILABLE',
        "We can't get your card's status right now. Please try again shortly.",
      );
    }
  }

  lock(customerId, cardId) {
    return this.#change(customerId, cardId, 'status', 'LOCKED', MESSAGES.LOCKED);
  }

  unlock(customerId, cardId) {
    return this.#change(customerId, cardId, 'status', 'ACTIVE', MESSAGES.ACTIVE);
  }

  updateControls(customerId, cardId, controls) {
    return this.#change(customerId, cardId, 'controls', controls, MESSAGES.CONTROLS);
  }

  async #change(customerId, cardId, field, value, messages) {
    const card = this.#findOwnedCard(customerId, cardId);
    try {
      const { changeId, state } = await this.#oneAtATime(cardId, () =>
        this.cms.submitChange(card.cmsRef, field, value),
      );
      // Anything other than a clear APPLIED is reported as still pending.
      const safeState = state === 'APPLIED' ? 'APPLIED' : 'PENDING';
      return { cardId, changeId, state: safeState, requested: { [field]: value }, message: messages[safeState] };
    } catch (error) {
      if (!(error instanceof CmsUnavailableError)) throw error;
      throw new AppError(
        504,
        'CHANGE_UNCONFIRMED',
        "We couldn't confirm your change. It may or may not have gone through. " +
          'Check your card status before relying on it. If your card is missing, contact the bank.',
      );
    }
  }

  // Finishes one write (and its retry) before starting the next for the same card.
  // Otherwise a retried "unlock" could land after a newer "lock" and undo it.
  #oneAtATime(cardId, work) {
    const previous = this.lastWrite.get(cardId) ?? Promise.resolve();
    const current = previous.catch(() => {}).then(work);
    this.lastWrite.set(cardId, current);
    return current;
  }

  // Same answer for "doesn't exist" and "not yours", so card IDs can't be probed.
  #findOwnedCard(customerId, cardId) {
    const card = this.cards.get(cardId);
    if (!card || card.customerId !== customerId) {
      throw new AppError(404, 'CARD_NOT_FOUND', 'Card not found.');
    }
    return card;
  }
}
