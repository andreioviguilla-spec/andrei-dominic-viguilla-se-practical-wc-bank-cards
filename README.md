# WC Bank Cards: Lock/Unlock and Spending Controls

A small Node.js service that lets a customer view a card, lock or unlock it, and change its spending controls. It talks to a stub of the bank's Cards Management System (CMS) that is slow, sometimes silent, and applies changes late.

## 1. Run it

Requires Node.js 20 or later.

```bash
npm install
npm start      # http://localhost:3000
npm test
```

Try it:

```bash
curl -H "X-Customer-Id: cust-1" localhost:3000/cards/card-1
curl -X POST -H "X-Customer-Id: cust-1" localhost:3000/cards/card-1/lock
curl -X PUT -H "X-Customer-Id: cust-1" -H "Content-Type: application/json" \
  -d '{"online":true,"overseas":false,"atm":false,"perTransactionLimit":5000}' \
  localhost:3000/cards/card-1/controls
```

`cust-1` owns `card-1` and `card-2`. `cust-2` owns `card-3`, which starts locked. Calls take 1-3 seconds because the stub is slow on purpose.

| Response | Meaning |
|---|---|
| `200` | Read succeeded, or the requested change is already in effect |
| `202` | The CMS accepted the change, but it is not in effect yet |
| `400` / `401` / `404` | Invalid input / no customer ID / card doesn't exist or isn't yours |
| `503 CARD_STATUS_UNAVAILABLE` | We could not read the card, so we show no status |
| `504 CHANGE_UNCONFIRMED` | We don't know whether the change went through |

## 2. Key decisions

**The CMS is the only source of truth.** `GET` always asks the CMS, and we store no copy of the status. The trade-off is that every read takes 1-3 seconds and fails when the CMS is down. I preferred no answer to a wrong one.

**Current and pending are separate.** `status` and `controls` are what applies to transactions now. `pending` is what was requested but isn't in effect. A lock returns `202` and warns that the card may still work for up to a minute.

**Timeouts: 4 seconds, one retry.** Normal calls take up to 3 seconds. In the worst case a customer waits about 8 seconds, or longer if another change to the same card is ahead of theirs.

**A write timeout is not a failure.** The CMS may have done the work before the response was lost. Both attempts carry the same request ID so a repeat isn't applied twice. If both time out, we say the result is unconfirmed instead of claiming success or failure. *Assumption: the real CMS supports a request ID like this. The brief doesn't say so.*

**Writes to one card run in order.** Otherwise a retried unlock could land after a newer lock and undo it. This works within one server process only.

**Ownership is checked before any CMS call.** Someone else's card and a missing card return the same `404`. CMS references are never returned, and only the last four digits of a card are stored.

**`PUT` needs all four controls.** Missing fields are refused, not guessed. Limits are whole pesos from 1 to 500,000, which avoids decimal rounding. The maximum is my placeholder.

## 3. Left out, and what I'd do next

- **Real authentication.** The `X-Customer-Id` header stands in for it and must only be set by a trusted gateway.
- **Audit log** of who changed what and when. This is my first priority for a regulated app.
- **Durable storage and ordering across several servers**, using a database or queue.
- **Following up on unconfirmed or long-pending changes**, with a notification to the customer.
- **Circuit breaker, rate limits, metrics and alerts** for when the CMS is struggling.
- **Contract tests** against the real CMS in SIT.

## 4. Questions before production

For the Product Owner:
1. If the bank locked a card for fraud, how do we stop the customer unlocking it? The brief has only one kind of lock.
2. Does a lock stop recurring payments, refunds, and transactions already authorised?
3. What are the real minimum and maximum limits, and do they differ by card type?
4. Should unlocking or raising a limit need extra verification, such as an OTP?
5. How does the peso limit apply to overseas purchases in other currencies?

For the Tech Lead:
1. Does the CMS support request IDs, and can we look up a change by that ID?
2. Can a change be rejected after it was accepted, or stay `PENDING` beyond 60 seconds?
3. If two changes are pending, does the newest always win?
4. Does the Cards Tribe also write to these controls?

## 5. AI usage notes

I used Claude to explain the brief and generate the first version of the code, tests and this README.

Codex helped me interpret the Postman responses. I used Postman to turn off online purchases and lower the limit on card-1 from ₱10,000 to ₱2,500. On my first GET, the current limit was still ₱10,000 and the new settings appeared under `pending.controls`. On a later GET, I saw `online: false` and the ₱2,500 limit under `controls`, with `pending.controls` set to `null`.

## Part 3: How I would operate

I'd start by tracing how the app reads a card's status and asking the Cards Tribe which parts of that flow we both maintain. I'd request test cards early because they can take several days to arrive.

If a requirement was unclear, I'd give the Product Owner a concrete example, such as “Can a customer unlock a card the bank locked for fraud?” While waiting for an answer, I'd work with the Quality Engineers to test the cases we already understand, including a second lock request and a timeout after the bank accepted a change.

If the Product Owner wanted instant feedback, I'd show “Lock requested” as soon as the bank accepts it and show “Locked” once the bank confirms it has taken effect.
