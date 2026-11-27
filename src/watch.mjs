// Alerts from two reads of the same crew: a new pitch, a pitch that became ready to run after its cool-off, a pitch that ran,
// and a pitch about to expire with signatures missing. State is kept by the caller (a JSON file in the CLI).
export function alerts(before, after, {now = Math.floor(Date.now() / 1000), expiringWithinS = 6 * 3600} = {}) {
  const old = new Map((before?.pitches?.list || []).map(p => [p.id, p])), out = [];
  for (const p of after.pitches.list) {
    const was = old.get(p.id);
    if (!was) out.push({type: 'new-pitch', id: p.id, kind: p.kind, what: p.what, note: p.note, expiresAt: p.expiresAt});
    else if (was.state !== p.state) out.push({type: p.state === 'can run' ? 'can-run' : p.state === 'in cool-off' ? 'ready-cool-off' : 'state', id: p.id, from: was.state, to: p.state, runsFrom: p.runsFrom});
    if (p.state === 'collecting signatures' && p.expiresAt - now < expiringWithinS && !(was && was.expiresAt - now < expiringWithinS))
      out.push({type: 'expiring', id: p.id, expiresAt: p.expiresAt, signatures: p.signatures});
  }
  for (const [id, p] of old) if (!after.pitches.list.some(q => q.id === id)) out.push({type: 'gone', id, kind: p.kind, note: 'ran, was cancelled or expired'});
  return out.map(a => ({crew: after.crew, ...a}));
}
const at = s => new Date(s * 1000).toISOString();
const LINES = {
  'new-pitch': a => `New pitch #${a.id} in crew ${a.crew}: ${a.kind}${a.what?.sell ? ` (sell ${a.what.sell}, buy at least ${a.what.buyAtLeast})` : ''}. Expires ${at(a.expiresAt)}.`,
  'ready-cool-off': a => `Pitch #${a.id} in crew ${a.crew} has enough signatures; it can run from ${at(a.runsFrom)}. Anyone who disagrees can leave before then.`,
  'can-run': a => `Pitch #${a.id} in crew ${a.crew} can run now.`,
  expiring: a => `Pitch #${a.id} in crew ${a.crew} expires ${at(a.expiresAt)} with ${a.signatures?.yes} of ${a.signatures?.needed} signed weight.`,
  gone: a => `Pitch #${a.id} in crew ${a.crew} is no longer open (${a.note}).`,
};
export const line = a => (LINES[a.type] || (x => `Pitch #${x.id} in crew ${x.crew}: ${x.from} -> ${x.to}.`))(a);
