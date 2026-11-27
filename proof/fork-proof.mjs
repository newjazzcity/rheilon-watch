// Fork proof for Department of Jazz Standard No. 2 (Pitch Notices): on an anvil fork of Robinhood Chain, drive the live
// Rheilon crew through a newcomer's join, a new pitch, the cool-off and a run, read it with rheilon-watch after each
// step, and check every notice fires exactly once. Fork only: nothing is sent to the real chain.
// Run: anvil --fork-url https://rpc.mainnet.chain.robinhood.com --port 8573; node proof/fork-proof.mjs [rpc]
import {execFileSync} from 'node:child_process';
import {createPublicClient, http, encodeAbiParameters} from 'viem';
import {readCrew} from '../src/crew.mjs';
import {alerts, line} from '../src/watch.mjs';
const RPC = process.argv[2] || 'http://127.0.0.1:8573';
const CREW = '0xF4251D5D1668c082053aAEd0ABF39b96e32f470e', USDG = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';
const DEPLOYER = '0x64438E23582A85e5f764CdD28AEC4099bC7C7604' /* a voting member */, FUNDER = '0x0C0B48Beba6c89CE591b0092B1F5EA83481D2906' /* any USDG holder, on the fork */, NEW = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const cast = (...a) => execFileSync('cast', [...a, '--rpc-url', RPC], {encoding: 'utf8'}).trim();
const rpc = (m, ...p) => cast('rpc', m, ...p);
const send = (from, to, sig, ...args) => { rpc('anvil_impersonateAccount', from); return cast('send', '--unlocked', '--from', from, to, sig, ...args, '--json'); };
const c = createPublicClient({transport: http(RPC)});
const now = async () => Number((await c.getBlock()).timestamp);
const read = async () => readCrew(CREW, {c, now: await now(), pitches: 'live'});
const fired = [], steps = [];
let prev = await read();
async function step(name) {
  const cur = await read(), t = await now(), got = alerts(prev, cur, {now: t});
  steps.push({step: name, at: new Date(t * 1000).toISOString(), pitches: cur.pitches.list.map(p => ({id: p.id, kind: p.kind, state: p.state, runsFrom: p.runsFrom})), notices: got.map(a => ({type: a.type, id: a.id, line: line(a)}))});
  for (const a of got) fired.push(`${a.crew}:${a.id}:${a.type}`);
  prev = cur;
}
steps.push({step: 'start', pitches: prev.pitches.list.map(p => ({id: p.id, kind: p.kind, state: p.state}))});
// 1. A newcomer joins with 5 USDG (funded on the fork). Its vote starts in 3 days, so the ready pitch is no longer
//    unanimous: it goes back into the 12 h cool-off from its readyAt.
for (const a of [NEW, DEPLOYER, FUNDER]) rpc('anvil_setBalance', a, '0x56BC75E2D63100000');
send(FUNDER, USDG, 'transfer(address,uint256)', NEW, '6000000');
send(NEW, USDG, 'approve(address,uint256)', CREW, '6000000');
const ready = cast('call', CREW, 'readyHash()(bytes32)');
send(NEW, CREW, 'join(uint256,bytes32)', '5000000', ready);
await step('newcomer joins');
// 2. A voting member pitches SetJoins(false): proposing counts as signing, and its weight meets the threshold, so it is ready
//    at once, but not unanimous.
send(DEPLOYER, CREW, 'propose(uint8,bytes,string)', '4', encodeAbiParameters([{type: 'bool'}], [false]), 'fork proof: close joins');
await step('new pitch');
// 3. Twelve hours later both pitches can run.
rpc('evm_increaseTime', String(12 * 3600 + 60)); rpc('evm_mine');
await step('cool-off over');
// 4. The SetJoins pitch runs: it leaves the open list.
const id = prev.pitches.list.find(p => p.kind === 'set-joins').id;
send(DEPLOYER, CREW, 'execute(uint256)', String(id));
await step('pitch ran');
// 5. Reading again changes nothing: no notice fires twice.
await step('read again');
const dupes = fired.filter((k, i) => fired.indexOf(k) !== i);
const want = ['ready-cool-off', 'new-pitch', 'can-run', 'gone'];
const types = new Set(fired.map(k => k.split(':')[2]));
const result = {proof: 'Department of Jazz Standard No. 2 (draft), notices on a Robinhood Chain fork', rpc: RPC, crew: CREW, steps, fired, everyTypeOnce: dupes.length === 0, typesSeen: [...types].sort(),
  ok: dupes.length === 0 && want.every(t => types.has(t)) && steps.at(-1).notices.length === 0};
console.log(JSON.stringify(result, null, 2));
process.exit(result.ok ? 0 : 1);
