// Replays a recorded fixture: every explorer response and chain read from one real recording.
import { readFileSync } from 'node:fs';

export function loadFixture(name) {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
}

export const fx = loadFixture('devnet_replay.json');
const key = (f) => `${f.channelId}:${f.settledBlock}:${f.eventIndex}`;

export function requestKey(url, init = {}) {
  const m = (init.method ?? 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD') return String(url);
  return `${m} ${url} ${init.body ?? ''}`;
}

/** fetch from the recording; `over` maps url (or url substring) to {status, body} or a function(row) edit. */
export function replayFetch(over = {}, fixture = fx) {
  return async (url, init = {}) => {
    const k = requestKey(url, init);
    const hit = Object.entries(over).find(([p]) => k === p || url === p || String(k).includes(p) || String(url).includes(p));
    const raw = fixture.http[k] ?? fixture.http[String(url)];
    const rec = hit ? (typeof hit[1] === 'function' ? hit[1](raw ? structuredClone(raw) : raw) : hit[1]) : raw;
    if (!rec) throw new Error(`not in recording: ${k}`);
    return new Response(rec.body, { status: rec.status, headers: { 'content-type': 'application/json' } });
  };
}

export function replayChain({ edit = (x) => x, finalized, hashes = {} } = {}, fixture = fx) {
  return async () => ({
    finalized: async () => structuredClone(finalized ?? fixture.chain.finalized),
    hashAt: async (n) => hashes[n] ?? fixture.chain.hashAt[n] ?? null,
    readFacts: async (f) => edit(structuredClone(fixture.chain.facts[key(f)] ?? null), f),
    close: async () => {},
  });
}

export const rowsOf = (url, fixture = fx) => JSON.parse(fixture.http[url].body).data;
