import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeAbiParameters} from 'viem';
import {readCrew} from '../src/crew.mjs';
import {alerts, line} from '../src/watch.mjs';

const A = '0x00000000000000000000000000000000000000a1', B = '0x00000000000000000000000000000000000000b2', USDG = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168', NVDA = '0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC';
const NOW = 1_800_000_000, H = 3600;
const trade = encodeAbiParameters([{type: 'address'}, {type: 'address'}, {type: 'uint256'}, {type: 'uint256'}], [USDG, NVDA, 3_000_000n, 10n ** 16n]);
// a fake crew: A (2/3) and B; pitch 0 ready 2 h ago (in a 12 h cool-off), pitch 1 collecting signatures and expiring in 3 h, pitch 2 ran
function fake({p0ready = NOW - 2 * H} = {}) {
  const P = [
    {kind: 0, proposer: A, createdAt: BigInt(NOW - 5 * H), expiresAt: BigInt(NOW + 60 * H), readyAt: BigInt(p0ready), executed: false, cancelled: false, data: trade, note: 'NVDA'},
    {kind: 1, proposer: B, createdAt: BigInt(NOW - 69 * H), expiresAt: BigInt(NOW + 3 * H), readyAt: 0n, executed: false, cancelled: false, data: encodeAbiParameters([{type: 'address'}], [B]), note: ''},
    {kind: 0, proposer: A, createdAt: BigInt(NOW - 90 * H), expiresAt: BigInt(NOW - 18 * H), readyAt: BigInt(NOW - 80 * H), executed: true, cancelled: false, data: trade, note: 'old'},
  ];
  const v = {members: [A, B], assets: [USDG, NVDA], open: true, seats: 10, minJoin: 5_000_000n, thresholdBps: 6666, coolOff: 12 * H, totalShares: 3n, accountValue: 15_000_000n, proposalCount: 3n, latestVoteStart: 0n};
  return {readContract: async ({address, functionName: f, args = []}) => {
    if (f in v) return v[f];
    if (f === 'symbol') return address === USDG ? 'USDG' : 'NVDA';
    if (f === 'decimals') return address === USDG ? 6 : 18;
    if (f === 'balanceOf') return address === USDG ? 15_000_000n : 0n;
    if (f === 'sharesOf') return args[0] === A ? 2n : 1n;
    if (f === 'canVote') return args[0] === A;
    if (f === 'getProposal') return P[Number(args[0])];
    if (f === 'tally') return Number(args[0]) === 0 ? [2n, 2n] : [0n, 2n];
    if (f === 'hasApproved') return Number(args[0]) === 0 && args[1] === A;
    throw new Error('unexpected ' + f);
  }};
}

test('reads members, holdings and open pitches with when each can run', async () => {
  const r = await readCrew('0xcrew', {c: fake(), now: NOW});
  assert.deepEqual(r.members.map(m => [m.sharePct, m.canVote]), [[66.66, true], [33.33, false]]);
  assert.deepEqual(r.holdings.map(h => [h.symbol, h.amount]), [['USDG', '15']]); // zero balances are left out
  assert.equal(r.pitches.total, 3); assert.equal(r.pitches.shown, 2); // the pitch that ran is not shown by default
  const [p0, p1] = r.pitches.list;
  assert.equal(p0.state, 'in cool-off'); assert.equal(p0.runsFrom, NOW - 2 * H + 12 * H); assert.equal(p0.what.sell, '3 USDG'); assert.equal(p0.what.buyAtLeast, '0.01 NVDA');
  assert.deepEqual(p0.signatures.signed, [A]);
  assert.equal(p1.kind, 'add-member'); assert.equal(p1.state, 'collecting signatures'); assert.equal(p1.what.member.toLowerCase(), B);
});

test('alerts: new pitch, cool-off over, expiring with signatures missing, gone', async () => {
  const t0 = await readCrew('0xcrew', {c: fake(), now: NOW});
  assert.deepEqual(alerts(null, t0, {now: NOW}).map(a => a.type).sort(), ['expiring', 'new-pitch', 'new-pitch']);
  const later = NOW + 11 * H, t1 = await readCrew('0xcrew', {c: fake(), now: later});
  const a = alerts(t0, t1, {now: later});
  assert.ok(a.some(x => x.type === 'can-run' && x.id === 0), JSON.stringify(a));
  assert.ok(a.some(x => x.type === 'gone' && x.id === 1)); // expired at NOW + 3 h
  assert.match(line(a.find(x => x.type === 'can-run')), /Pitch #0 .* can run now/);
});
