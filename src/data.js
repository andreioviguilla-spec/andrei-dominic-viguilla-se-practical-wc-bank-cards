// Made-up sample data. No full card numbers are stored anywhere in this service.

// The app's own records: who owns each card, and the CMS's reference for it.
export const cards = [
  { cardId: 'card-1', customerId: 'cust-1', cmsRef: 'CMS-9001', type: 'CREDIT', last4: '4242' },
  { cardId: 'card-2', customerId: 'cust-1', cmsRef: 'CMS-9002', type: 'DEBIT', last4: '1111' },
  { cardId: 'card-3', customerId: 'cust-2', cmsRef: 'CMS-9003', type: 'DEBIT', last4: '7777' },
];

const controls = { online: true, overseas: false, atm: true, perTransactionLimit: 10000 };

// What the CMS starts with, keyed by its own reference.
export const cmsCards = {
  'CMS-9001': { status: 'ACTIVE', controls },
  'CMS-9002': { status: 'ACTIVE', controls },
  'CMS-9003': { status: 'LOCKED', controls },
};
