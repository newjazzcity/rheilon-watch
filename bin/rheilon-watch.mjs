#!/usr/bin/env node
// rheilon-watch crew <crew>          one crew: members, holdings, open pitches and when each can run (JSON)
// rheilon-watch member <wallet>      the crews a wallet is in
// rheilon-watch watch <crew> [--state file] [--every 300]   prints an alert line per change; with TELEGRAM_BOT_TOKEN and
//                                    TELEGRAM_CHAT_ID set, also sends each line to that Telegram chat
import fs from 'node:fs';
import {readCrew, crewsOf, client} from '../src/crew.mjs';
import {alerts, line} from '../src/watch.mjs';
const [cmd, arg, ...rest] = process.argv.slice(2), opt = k => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
const c = client(process.env.RHEILON_RPC || undefined), show = o => console.log(JSON.stringify(o, null, 2));
if (cmd === 'crew' && arg) show(await readCrew(arg, {c}));
else if (cmd === 'member' && arg) show(await crewsOf(arg, c));
else if (cmd === 'watch' && arg) {
  const state = opt('--state') || `.rheilon-watch-${arg.toLowerCase()}.json`, every = Number(opt('--every') || 300) * 1000;
  const tg = process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID;
  for (;;) {
    const before = fs.existsSync(state) ? JSON.parse(fs.readFileSync(state, 'utf8')) : null, after = await readCrew(arg, {c});
    for (const a of before ? alerts(before, after) : []) { const t = line(a); console.log(t);
      if (tg) await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({chat_id: process.env.TELEGRAM_CHAT_ID, text: t})}).catch(e => console.error('telegram:', e.message)); }
    fs.writeFileSync(state, JSON.stringify(after));
    if (rest.includes('--once')) break;
    await new Promise(r => setTimeout(r, every));
  }
} else { console.error('usage: rheilon-watch crew <crew> | member <wallet> | watch <crew> [--state file] [--every seconds] [--once]'); process.exit(2); }
