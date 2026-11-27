// rheilon-watch: read a Rheilon crew on Robinhood Chain (chain 4663). Rheilon (rheilonfinance/rheilon-contracts, MIT) is a
// shared stock account for 2 to 10 people: members pool USDG, pitch trades in Robinhood Stock Tokens, sign, and can leave
// with their share at any time. Reads only; no keys.
import {createPublicClient, http, parseAbi, decodeAbiParameters, formatUnits} from 'viem';

export const RHEILON = {
  chainId: 4663, rpc: 'https://rpc.mainnet.chain.robinhood.com',
  factories: {v2: '0xAfb187494ebb15aD8CC51A1e350747AB8021Fa41', v1: '0x62306E1C55AE3CA8D6CE874c275eeB3C16c349A8'},
};
export const KINDS = ['trade', 'add-member', 'set-rules', 'move-registry', 'set-joins'];
const FACTORY = parseAbi(['function accountCount() view returns (uint256)', 'function allAccounts(uint256) view returns (address)']);
const CREW = parseAbi([
  'function members() view returns (address[])', 'function assets() view returns (address[])', 'function open() view returns (bool)', 'function seats() view returns (uint8)',
  'function minJoin() view returns (uint256)', 'function thresholdBps() view returns (uint16)', 'function coolOff() view returns (uint32)', 'function totalShares() view returns (uint256)',
  'function sharesOf(address) view returns (uint256)', 'function isMember(address) view returns (bool)', 'function canVote(address) view returns (bool)', 'function accountValue() view returns (uint256)',
  'function proposalCount() view returns (uint256)', 'function tally(uint256 id) view returns (uint256 yes, uint256 needed)', 'function hasApproved(uint256 id, address member) view returns (bool)',
  'function getProposal(uint256 id) view returns ((uint8 kind, address proposer, uint64 createdAt, uint64 expiresAt, uint64 readyAt, bool executed, bool cancelled, bytes data, string note))',
  'function latestVoteStart() view returns (uint256)']);
const MIN_MOVE_COOL_OFF = 12 * 3600; // RheilonAccount.execute: a MoveRegistry pitch waits at least 12 h unless unanimous
const ERC20 = parseAbi(['function balanceOf(address) view returns (uint256)', 'function symbol() view returns (string)', 'function decimals() view returns (uint8)']);
const PAYLOAD = {
  trade: [{type: 'address', name: 'tokenIn'}, {type: 'address', name: 'tokenOut'}, {type: 'uint256', name: 'amountIn'}, {type: 'uint256', name: 'minOut'}],
  'add-member': [{type: 'address', name: 'member'}], 'set-rules': [{type: 'uint16', name: 'thresholdBps'}, {type: 'uint32', name: 'coolOff'}],
  'move-registry': [{type: 'address', name: 'newRegistry'}], 'set-joins': [{type: 'bool', name: 'open'}],
};
export const client = (rpc = RHEILON.rpc) => createPublicClient({transport: http(rpc)});

const MAX_CREWS = 500, MAX_PITCHES = 100;
const tokenCache = new Map();
async function token(c, address) {
  const k = address.toLowerCase(); if (tokenCache.has(k)) return tokenCache.get(k);
  const [symbol, decimals] = await Promise.all([c.readContract({address, abi: ERC20, functionName: 'symbol'}).catch(() => '?'), c.readContract({address, abi: ERC20, functionName: 'decimals'}).catch(() => 18)]);
  const t = {address, symbol, decimals: Number(decimals)}; tokenCache.set(k, t); return t;
}

// Every crew both factories made. (A factory's accountsOf lists founding members only, so membership is asked of each crew.)
export async function allCrews(c = client()) {
  const out = [];
  for (const [version, address] of Object.entries(RHEILON.factories)) {
    const n = Math.min(Number(await c.readContract({address, abi: FACTORY, functionName: 'accountCount'})), MAX_CREWS);
    for (let i = 0n; i < BigInt(n); i++) out.push({version, crew: await c.readContract({address, abi: FACTORY, functionName: 'allAccounts', args: [i]})});
  }
  return out;
}
export async function crewsOf(wallet, c = client()) {
  const all = await allCrews(c), mine = [];
  for (const x of all) if (await c.readContract({address: x.crew, abi: CREW, functionName: 'isMember', args: [wallet]})) mine.push(x);
  return mine;
}

// One pitch, with when it can run, as RheilonAccount.execute decides: ready once signed weight reaches the threshold; then
// unanimous skips the cool-off, otherwise it waits the crew's cool-off (at least 12 h for MoveRegistry); readiness from before
// latestVoteStart() needs poke() first (not SetJoins). Expires at expiresAt.
async function pitch(c, crew, id, coolOff, now, members, lvs = 0) {
  const p = await c.readContract({address: crew, abi: CREW, functionName: 'getProposal', args: [BigInt(id)]});
  const kind = KINDS[p.kind] ?? String(p.kind);
  let what = null;
  try { const v = decodeAbiParameters(PAYLOAD[kind], p.data); what = Object.fromEntries(PAYLOAD[kind].map((f, i) => [f.name, typeof v[i] === 'bigint' ? v[i].toString() : v[i]])); } catch {}
  if (kind === 'trade' && what) { const [a, b] = await Promise.all([token(c, what.tokenIn), token(c, what.tokenOut)]);
    what = {...what, sell: `${formatUnits(BigInt(what.amountIn), a.decimals)} ${a.symbol}`, buyAtLeast: `${formatUnits(BigInt(what.minOut), b.decimals)} ${b.symbol}`}; }
  const live = !p.executed && !p.cancelled && Number(p.expiresAt) > now;
  const [yes, needed] = live ? await c.readContract({address: crew, abi: CREW, functionName: 'tally', args: [BigInt(id)]}) : [0n, 0n];
  const signed = live ? (await Promise.all(members.map(m => c.readContract({address: crew, abi: CREW, functionName: 'hasApproved', args: [BigInt(id), m]})))).map((s, i) => s ? members[i] : null).filter(Boolean) : [];
  const readyAt = Number(p.readyAt) || null, all = members.length > 0 && signed.length === members.length;
  const wait = kind === 'move-registry' ? Math.max(coolOff, MIN_MOVE_COOL_OFF) : coolOff, stale = !!readyAt && !all && kind !== 'set-joins' && readyAt < lvs;
  return {id, kind, what, note: p.note, proposer: p.proposer, createdAt: Number(p.createdAt), expiresAt: Number(p.expiresAt), readyAt,
    runsFrom: !readyAt || stale ? null : all ? readyAt : readyAt + wait,
    state: p.executed ? 'ran' : p.cancelled ? 'cancelled' : !live ? 'expired' : !readyAt ? 'collecting signatures' : stale ? 'needs re-check' : (readyAt + wait > now && !all) ? 'in cool-off' : 'can run',
    signatures: live ? {yes: yes.toString(), needed: needed.toString(), signed} : null};
}

export async function readCrew(crew, {c = client(), now = Math.floor(Date.now() / 1000), pitches = 'live'} = {}) {
  const r = fn => c.readContract({address: crew, abi: CREW, functionName: fn});
  const [members, assets, open, seats, minJoin, thresholdBps, coolOff, totalShares, value, count] =
    await Promise.all(['members', 'assets', 'open', 'seats', 'minJoin', 'thresholdBps', 'coolOff', 'totalShares', 'accountValue', 'proposalCount'].map(r));
  const holdings = [];
  for (const a of assets) { const t = await token(c, a), bal = await c.readContract({address: a, abi: ERC20, functionName: 'balanceOf', args: [crew]}); if (bal > 0n) holdings.push({...t, amount: formatUnits(bal, t.decimals)}); }
  const shares = await Promise.all(members.map(m => c.readContract({address: crew, abi: CREW, functionName: 'sharesOf', args: [m]})));
  const canVote = await Promise.all(members.map(m => c.readContract({address: crew, abi: CREW, functionName: 'canVote', args: [m]})));
  const n = Number(count), list = [];
  const lvs = Number(await c.readContract({address: crew, abi: CREW, functionName: 'latestVoteStart'}));
  for (let i = Math.max(0, n - MAX_PITCHES); i < n; i++) { const p = await pitch(c, crew, i, Number(coolOff), now, members, lvs); if (pitches === 'all' || ['collecting signatures', 'needs re-check', 'in cool-off', 'can run'].includes(p.state)) list.push(p); }
  return {crew, chainId: RHEILON.chainId, open, seats: Number(seats), minJoinUsdg: formatUnits(minJoin, 6), signThresholdPct: Number(thresholdBps) / 100, coolOffHours: Number(coolOff) / 3600,
    valueUsdg: formatUnits(value, 6), holdings,
    members: members.map((m, i) => ({address: m, sharePct: totalShares ? Number(shares[i] * 10000n / totalShares) / 100 : 0, canVote: canVote[i]})),
    pitches: {total: n, shown: list.length, list}, readAt: new Date(now * 1000).toISOString()};
}
