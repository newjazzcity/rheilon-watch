---
title: Pitch Notices for Pooled Accounts
description: One read of a pooled on-chain account's open proposals, with the times they can run, and the notices a member needs before they do
author: Department of Jazz
status: Draft
type: Standards Track
category: Interface
created: 2026-11-27
requires: 20
---

# Department of Jazz Standard No. 2 (draft): Pitch Notices

## Abstract

A pooled account holds several people's funds. Any member can propose a move ("a pitch"), and the move runs once enough
weight signs and a cool-off ends. A pitch can expire unseen, and a member who disagrees can only act (leave, or sign
against it) before it runs.

This standard defines:
- **one read** of a pooled account's open pitches. For each pitch it states what the pitch does, who signed, how much
  signed weight is still needed, and three times from chain: `readyAt`, `runsFrom` and `expiresAt`;
- **a state machine** that every reader derives the same way from those fields;
- **five notices** that a watcher emits on state changes, deduplicated by `(account, pitch, type)`.

Rheilon crews (rheilonfinance/rheilon-contracts, MIT) on Robinhood Chain are the reference case. The shape fits any
proposal-and-threshold account with a cool-off.

## Motivation

These facts were read from Rheilon's contracts, docs and chain on 2026-11-27.
- A pitch runs only once the crew's threshold of share weight approves (66.66%, with a 12-hour cool-off, on the crew we read),
  and it expires after 3 days.
- Nothing on chain or in the product tells a member that a pitch is waiting. Members find out by opening the site.
- From outside, a crew shows one address and no history, so a newcomer can't read what they would join.
- The factory's `accountsOf` lists founding members only. "Which crews is this wallet in" means walking every crew the
  factories made and asking each one `isMember`. A reader that uses `accountsOf` misses everyone who joined later.

## Specification

The key words MUST, SHOULD and MAY are as in RFC 2119.

### 1. The read
A conforming reader returns, for one account at one block:

| Field | Meaning |
|---|---|
| `account`, `chainId`, `readAt` | Which account, on which chain, at what time |
| `open`, `seats`, `minJoin` | Whether strangers can join, the seat count and the minimum deposit |
| `signThreshold`, `coolOff` | The share of signed weight a pitch needs, and the wait after it gets it |
| `holdings[]` | Each asset with a nonzero balance in the account |
| `members[]` | Each member's address, share of the account, and whether it can vote yet |
| `pitches[]` | The open pitches (below); `pitches.total` is the account's real proposal count |

Each pitch carries `id`, `kind`, the decoded `what` (for a trade: the amount sold and the minimum bought), `proposer`,
`createdAt`, `expiresAt`, `readyAt` (the chain's first-ready time, or null), `runsFrom`, `state` and `signatures`
`{yes, needed, signed[]}`.

- `runsFrom` MUST follow the account's own execute rule. For Rheilon (RheilonAccount.execute):
  - it is `readyAt` when every member signed (unanimous);
  - otherwise it is `readyAt + coolOff`, with a 12-hour floor for a MoveRegistry pitch;
  - readiness from before the account's `latestVoteStart()` (a member gaining a vote, or new rules) doesn't count until `poke()` re-checks it, except for SetJoins. `runsFrom` is then null.
- A reader MUST read the newest pitches first and MUST state how many it read. It MUST NOT present a partial list as
  complete.
- Membership MUST come from the account (`isMember`), never from a factory's founder list.

### 2. States
`collecting signatures` → `in cool-off` → `can run` → `ran`. `cancelled` and `expired` can follow any open state. `needs re-check` replaces `in cool-off` / `can run` when readiness predates `latestVoteStart()` (see §1).
- `expired` once `expiresAt` has passed and the pitch neither ran nor was cancelled.
- `in cool-off` while `readyAt` is set, `runsFrom` is ahead, and not every member signed.

### 3. Notices
A watcher compares two reads of the same account and emits:

| Type | When | Must say |
|---|---|---|
| `new-pitch` | A pitch id it hasn't seen | kind, what, `expiresAt` |
| `ready-cool-off` | The state becomes `in cool-off` | `runsFrom`, and that a member who disagrees can still leave before then |
| `can-run` | The state becomes `can run` | the pitch id |
| `expiring` | Still `collecting signatures` within 6 h of `expiresAt` (once) | signed weight vs needed |
| `gone` | A pitch drops out of the open list | that it ran, was cancelled or expired |

- Each notice MUST be sent at most once per `(account, pitch, type)`.
- Notices MUST carry chain times in ISO 8601 UTC.
- A failed read MUST NOT produce a notice.

### 4. Safety
- A reader holds no keys and sends no transactions.
- A notice is information, never a recommendation: it MUST NOT say whether to sign, leave or trade.

## Reference implementation
`newjazzcity/rheilon-watch` (MIT), with three parts:
- `src/crew.mjs`: the read;
- `src/watch.mjs`: the notices;
- `bin/rheilon-watch.mjs`: `crew` / `member` / `watch`, with optional Telegram delivery.


## Proofs
- Unit tests: `test/crew.test.mjs` (the notice derivation, and the lazy line templates).
- Live: JazzCat #1, an agent with its own wallet, joined crew `0xF4251D5D1668c082053aAEd0ABF39b96e32f470e` (join tx
  `0x6ba7e9b7d4542b95d1e162212a537183ea27c9df89b30d97c8c5d21ba359e4bf`); `member` finds it although `accountsOf` doesn't. It left
  when a trade was pitched (tx `0xa8fe3084fa24eb8531c749fa8d9b289d6a217700b072cbe826762b60ab15b2e5`): its own trades go elsewhere.
- **Fork run (2026-11-27, `proof/fork-proof.mjs`, output `proof/fork-proof-20261127.json`).** On an anvil fork of Robinhood
  Chain, the live crew `0xF4251D5D1668c082053aAEd0ABF39b96e32f470e` went through five steps:
  1. A newcomer joined. A ready trade that every member had signed was no longer unanimous, so it went back into its
     cool-off: `ready-cool-off` #0.
  2. A SetJoins pitch was proposed: `new-pitch` #1.
  3. Twelve hours passed: `can-run` #0 and #1. A simulated `execute(0)` succeeds then.
  4. #1 ran: `gone` #1.
  5. A second read fired nothing.
  Each notice fired exactly once, across all four notice types seen.
- **Deployed-code check (2026-11-27, `proof/deployed-check-20261127.txt`).** Rheilon's own `scripts/check-deployed.js`
  ran at rheilon-contracts `2ef5dfd` against Robinhood Chain. **All deployed code matches the repository**,
  ignoring only immutables and metadata hashes:
  - the registry, oracle and adapter;
  - the v2 factory and account deployer, and every v2 crew;
  - the v1 launch contract and factory, and every v1 crew.
