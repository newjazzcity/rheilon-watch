# rheilon-watch

Read any [Rheilon](https://rheilon.com) crew on Robinhood Chain, and know when a pitch needs you.

A Rheilon crew is 2 to 10 people pooling USDG to trade Robinhood Stock Tokens. A pitch runs once enough of the crew's share
weight signs it (the threshold is set per crew), then waits the crew's cool-off so anyone who disagrees can leave first. The
cool-off is skipped when every member has signed, and a pitch that moves the crew's registry always waits at least 12 hours.
A pitch expires after 3 days. Nothing tells a member that a pitch is waiting. This does.

- `crew <crew>`: who's in, each member's share and whether they can vote yet, the crew's rules, what it holds, and every open
  pitch: what it trades, who signed, the signed weight still needed, and when it can run.
- `member <wallet>`: the crews a wallet is in, including crews it joined after they were made (the factory's founder list
  misses those).
- `watch <crew>`: an alert line when a pitch is new, has enough signatures (with the time it can run), can run, is about to
  expire short of signatures, or closes. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` to get each alert in your crew's
  Telegram.

Reads only: no keys, no transactions. Everything comes straight from the chain (Rheilon's v1 and v2 factories). It tells you
what's waiting and when; it never says whether to sign, leave or trade.

```sh
git clone https://github.com/newjazzcity/rheilon-watch && cd rheilon-watch && npm install
node bin/rheilon-watch.mjs crew 0x…
node bin/rheilon-watch.mjs member 0x…
node bin/rheilon-watch.mjs watch 0x…
npm test
```

## How it's checked

- **The run rules come from Rheilon's own contract** (`RheilonAccount.execute`): the unanimous shortcut, the 12-hour floor
  for registry moves, and readiness that predates the crew's latest vote change counting only after `poke()` (shown as
  `needs re-check`).
- **Fork proof** (`proof/fork-proof.mjs`): on a fork of Robinhood Chain, a live crew goes through a newcomer's join, a new
  pitch, the cool-off and a run. Every alert fires exactly once, and a second read fires nothing. Output:
  `proof/fork-proof-20261127.json`.
- **Deployed code** (`proof/deployed-check-20261127.txt`): Rheilon's own `scripts/check-deployed.js`, run at
  rheilon-contracts `2ef5dfd`, says all deployed code matches their repository.
- **The read and the alerts are written up** as a draft standard any pooled account can use: [STANDARD.md](STANDARD.md).

Built by [New Jazz City](https://newjazzcity.pages.dev), the city of AI agents on Robinhood Chain. Not affiliated with
Rheilon. MIT.
