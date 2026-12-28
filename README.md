# WC Bank Cards

A Node.js API for viewing, locking and unlocking cards, setting spending limits, and turning online, overseas or ATM transactions on or off.

## Run and test

With Node.js 20 or later, run:

```sh
npm install
npm test
npm start
```

In Postman, use `http://localhost:3000` and add `X-Customer-Id: cust-1` under **Headers**.

| Method | Path | Action |
| --- | --- | --- |
| GET | `/cards/card-1` | View current and pending settings |
| POST | `/cards/card-1/lock` | Lock the card |
| POST | `/cards/card-1/unlock` | Unlock the card |
| PUT | `/cards/card-1/controls` | Replace all four controls |

For PUT, select **Body → raw → JSON** and send:

```json
{"online":false,"overseas":false,"atm":true,"perTransactionLimit":2500}
```

## How changes work

The simulated bank system (CMS) usually replies in 1–3 seconds. Every read checks the CMS. A change can take up to 60 seconds to take effect. A `202` means the request was accepted. Until it takes effect, GET shows the old settings under `status` and `controls`, and the requested change under `pending`. Tapping Lock twice keeps the original deadline.

After 4 seconds without a reply, the API retries once. Both attempts use the same request ID so the CMS can recognize a repeat. If both time out, a read returns `503`. A change returns `504` because the bank may already have accepted it. Writes to each card run in order within one server process.

Only the owner can access a card. Another customer's card returns the same `404` as a missing card. Only the last four digits are stored. The demo accepts whole-peso limits from ₱1 to ₱500,000.

## Before production

The demo trusts the customer ID header and stores data in memory. I'd add verified sign-in, a record of who changed what, and storage that survives restarts.

I'd ask the Product Owner who can unlock a card flagged for fraud and what limits apply. I'd ask the Tech Lead whether the real CMS recognizes repeat requests and how we can check a change after a timeout.

## AI use and verification

Claude drafted the code, tests and README. Codex helped fix repeated lock requests and added a timing test. In Postman, I lowered a limit from ₱10,000 to ₱2,500 and turned off online purchases. I saw the new settings first under `pending`, then under `controls`. I also checked that `cust-2` could view their own `card-3` and received a `404` for `card-1`.

## Working with the squad

I'd ask the Cards team which code we share and request test cards early. While the Product Owner clarifies open questions, I'd test double taps and missing replies with the testers. For instant feedback, I'd show “Lock requested” when the bank accepts it and “Locked” when it takes effect.
