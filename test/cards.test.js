import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { CardService } from '../src/cardService.js';
import { CmsClient } from '../src/cmsClient.js';
import { CmsStub } from '../src/cmsStub.js';
import { cards, cmsCards } from '../src/data.js';

const newControls = { online: false, overseas: true, atm: false, perTransactionLimit: 2500 };

// Starts the real HTTP app with a predictable CMS: no delay, a clock we control,
// and a list of faults to use for the next calls (then none).
async function setup(t, faults = []) {
  const clock = { now: 0 };
  const cms = new CmsStub(cmsCards, {
    latency: () => 0,
    applyDelay: () => 60_000,
    now: () => clock.now,
    fault: () => faults.shift() ?? 'NONE',
  });
  const service = new CardService(cards, new CmsClient(cms, { timeoutMs: 50 }));
  const server = createApp(service).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());

  const request = async (method, path, { customer = 'cust-1', body } = {}) => {
    const response = await fetch(`http://localhost:${server.address().port}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(customer && { 'X-Customer-Id': customer }),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  return { request, clock, cms, faults };
}

test('shows status and controls without exposing the CMS reference', async (t) => {
  const { request } = await setup(t);
  const { status, body } = await request('GET', '/cards/card-1');
  assert.equal(status, 200);
  assert.equal(body.status, 'ACTIVE');
  assert.equal(body.controls.perTransactionLimit, 10000);
  assert.ok(!JSON.stringify(body).includes('CMS-'));
});

test('a lock is shown as pending until the CMS applies it', async (t) => {
  const { request, clock } = await setup(t);

  const lock = await request('POST', '/cards/card-1/lock');
  assert.equal(lock.status, 202);
  assert.equal(lock.body.state, 'PENDING');

  clock.now = 59_999;
  const before = await request('GET', '/cards/card-1');
  assert.equal(before.body.status, 'ACTIVE');
  assert.equal(before.body.pending.status, 'LOCKED');

  clock.now = 60_000;
  const after = await request('GET', '/cards/card-1');
  assert.equal(after.body.status, 'LOCKED');
  assert.equal(after.body.pending.status, null);
});

test('a second lock at 59 seconds keeps the original deadline', async (t) => {
  const { request, clock } = await setup(t);
  const first = await request('POST', '/cards/card-1/lock');
  clock.now = 59_000;
  const second = await request('POST', '/cards/card-1/lock');
  assert.equal(second.status, 202);
  assert.equal(second.body.state, 'PENDING');
  assert.equal(second.body.changeId, first.body.changeId);
  clock.now = 60_000;
  const card = await request('GET', '/cards/card-1');
  assert.equal(card.body.status, 'LOCKED');
  assert.equal(card.body.pending.status, null);
});

test('locking a card that is already locked reports it as applied', async (t) => {
  const { request } = await setup(t);
  const { status, body } = await request('POST', '/cards/card-3/lock', { customer: 'cust-2' });
  assert.equal(status, 200);
  assert.equal(body.state, 'APPLIED');
});

test('unlock takes effect after the delay', async (t) => {
  const { request, clock } = await setup(t);
  const unlock = await request('POST', '/cards/card-3/unlock', { customer: 'cust-2' });
  assert.equal(unlock.status, 202);
  clock.now = 60_000;
  const { body } = await request('GET', '/cards/card-3', { customer: 'cust-2' });
  assert.equal(body.status, 'ACTIVE');
});

test('the newest request wins when a lock and unlock are both pending', async (t) => {
  const { request, clock } = await setup(t);
  await request('POST', '/cards/card-3/unlock', { customer: 'cust-2' });
  await request('POST', '/cards/card-3/lock', { customer: 'cust-2' });
  clock.now = 60_000;
  const { body } = await request('GET', '/cards/card-3', { customer: 'cust-2' });
  assert.equal(body.status, 'LOCKED');
});

test('control changes are pending, then applied together', async (t) => {
  const { request, clock } = await setup(t);
  const update = await request('PUT', '/cards/card-1/controls', { body: newControls });
  assert.equal(update.status, 202);

  const before = await request('GET', '/cards/card-1');
  assert.equal(before.body.controls.perTransactionLimit, 10000);
  assert.deepEqual(before.body.pending.controls, newControls);

  clock.now = 60_000;
  const after = await request('GET', '/cards/card-1');
  assert.deepEqual(after.body.controls, newControls);
});

for (const fault of ['LOST_REQUEST', 'LOST_RESPONSE']) {
  test(`recovers from one timeout without submitting twice (${fault})`, async (t) => {
    const { request, cms } = await setup(t, [fault]);
    const { status } = await request('POST', '/cards/card-1/lock');
    assert.equal(status, 202);
    assert.equal(cms.changesByRequestId.size, 1);
  });
}

test('a write that keeps timing out is reported as unconfirmed, not as success or failure', async (t) => {
  // The CMS does accept this lock, but we never hear back.
  const { request } = await setup(t, ['LOST_RESPONSE', 'LOST_RESPONSE']);
  const { status, body } = await request('POST', '/cards/card-1/lock');
  assert.equal(status, 504);
  assert.equal(body.error.code, 'CHANGE_UNCONFIRMED');

  const card = await request('GET', '/cards/card-1');
  assert.equal(card.body.pending.status, 'LOCKED');
});

test('a read that keeps timing out gives an error, not a guessed status', async (t) => {
  const { request } = await setup(t, ['LOST_REQUEST', 'LOST_REQUEST']);
  const { status, body } = await request('GET', '/cards/card-1');
  assert.equal(status, 503);
  assert.equal(body.error.code, 'CARD_STATUS_UNAVAILABLE');
  assert.equal(body.status, undefined);
});

test('a retried unlock cannot overtake a newer lock', async (t) => {
  const { request, clock, faults } = await setup(t, ['LOST_REQUEST']);
  const unlock = request('POST', '/cards/card-3/unlock', { customer: 'cust-2' });
  // Wait until the unlock has reached the CMS (and been lost) before sending the lock.
  while (faults.length > 0) await new Promise((resolve) => setTimeout(resolve, 1));
  const lock = request('POST', '/cards/card-3/lock', { customer: 'cust-2' });
  await Promise.all([unlock, lock]);

  clock.now = 60_000;
  const { body } = await request('GET', '/cards/card-3', { customer: 'cust-2' });
  assert.equal(body.status, 'LOCKED');
});

test("a customer cannot see or change another customer's card", async (t) => {
  const { request, cms } = await setup(t);
  const attempts = [
    await request('GET', '/cards/card-3'),
    await request('POST', '/cards/card-3/lock'),
    await request('POST', '/cards/card-3/unlock'),
    await request('PUT', '/cards/card-3/controls', { body: newControls }),
  ];
  const missing = await request('GET', '/cards/does-not-exist');
  for (const attempt of attempts) assert.deepEqual(attempt, missing);
  assert.equal(missing.status, 404);
  assert.equal(cms.changesByRequestId.size, 0);
});

test('requests without a customer ID are refused', async (t) => {
  const { request } = await setup(t);
  assert.equal((await request('GET', '/cards/card-1', { customer: null })).status, 401);
});

test('invalid controls are refused and never reach the CMS', async (t) => {
  const { request, cms } = await setup(t);
  const { atm, ...missingField } = newControls;
  const invalidBodies = [
    missingField,
    { ...newControls, online: 'false' },
    { ...newControls, perTransactionLimit: 0 },
    { ...newControls, perTransactionLimit: -5 },
    { ...newControls, perTransactionLimit: 10.5 },
    { ...newControls, perTransactionLimit: '2500' },
    { ...newControls, perTransactionLimit: 500_001 },
    { ...newControls, extra: true },
    [],
    '{broken json',
  ];
  for (const body of invalidBodies) {
    const { status } = await request('PUT', '/cards/card-1/controls', { body });
    assert.equal(status, 400, `expected 400 for ${JSON.stringify(body)}`);
  }
  assert.equal(cms.changesByRequestId.size, 0);
});
