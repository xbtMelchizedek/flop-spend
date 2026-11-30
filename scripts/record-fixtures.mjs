// Re-record a replay fixture from the live explorer and RPC (read-only, public endpoints).
// Every HTTP response and chain read made by one `build` and two `has-spent` calls is saved and replayed in tests.
// Run: node scripts/record-fixtures.mjs
//      node scripts/record-fixtures.mjs --network testnet
import { writeFileSync } from 'node:fs';
import { buildData } from '../src/build.mjs';
import { hasSpent } from '../src/hasSpent.mjs';
import { openChain } from '../src/chain.mjs';
import { withRetry } from '../src/explorer.mjs';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const network = arg('network', 'devnet');
if (network !== 'devnet' && network !== 'testnet') throw new Error('--network must be devnet or testnet');
// Testnet is dense (~one settlement every couple of blocks); keep the recording small.
const lastBlocks = Number(arg('last-blocks', network === 'testnet' ? '60' : '1800'));
const maxRows = Number(arg('max-rows', network === 'testnet' ? '50' : '100'));
const live = withRetry(globalThis.fetch);

const http = {};
let freezeHttp = false;
const requestKey = (url, init = {}) => {
  const m = (init.method ?? 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD') return String(url);
  return `${m} ${url} ${init.body ?? ''}`;
};
const fetchImpl = async (url, init) => {
  const r = await live(url, init);
  let body = await r.text();
  // The justweight snapshot is large; keep only the fields this tool reads.
  if (String(url).includes('justweight/data/snapshot.json') && r.ok) { const j = JSON.parse(body); body = JSON.stringify({ generatedAt: j.generatedAt, flop: { watch: j.flop?.watch }, _trimmed: 'only generatedAt and flop.watch kept' }); }
  const k = requestKey(url, init);
  // After the build, keep the first response for already-seen URLs so a later has-spent poll
  // cannot move /api/stats and change the replayed window.
  if (!(k in http) || !freezeHttp) http[k] = { status: r.status, body };
  return new Response((http[k] ?? { body }).body, { status: (http[k] ?? { status: r.status }).status, headers: { 'content-type': 'application/json' } });
};
const chain = { finalized: null, hashAt: {}, facts: {} };
const key = (f) => `${f.channelId}:${f.settledBlock}:${f.eventIndex}`;
const chainFor = async (net) => {
  const c = await openChain(net);
  return {
    finalized: async () => (chain.finalized ??= await c.finalized()),
    hashAt: async (n) => (chain.hashAt[n] ??= await c.hashAt(n)),
    readFacts: async (f) => (chain.facts[key(f)] ??= await c.readFacts(f)),
    close: () => c.close(),
  };
};

const built = await buildData({ network, lastBlocks, maxRows: Math.max(maxRows, 200), fetchImpl, chainFor });
freezeHttp = true;
if (!built.data.agents.length) throw new Error(`no agents in the ${network} window; raise --last-blocks`);
const top = built.data.agents[0].address;
const newest = await (await fetchImpl(`${built.data.sources.explorer}/api/settlement-prices?limit=20&offset=0`)).json();
let nonSpender = null;
for (const row of newest.data ?? []) {
  const r = await hasSpent(row.miner, { network, maxRows, fetchImpl, chainFor });
  if (!r.spent) { nonSpender = row.miner; break; }
}
if (!nonSpender) throw new Error('could not find an address with no agent spend in this window to record as the no-case');
const yes = await hasSpent(top, { network, maxRows, fetchImpl, chainFor });
const no = await hasSpent(nonSpender, { network, maxRows, fetchImpl, chainFor });
const file = network === 'testnet' ? 'testnet_replay.json' : 'devnet_replay.json';
writeFileSync(new URL(`../test/fixtures/${file}`, import.meta.url), JSON.stringify({
  recordedAt: new Date().toISOString(), network, lastBlocks, spender: top, nonSpender, http, chain,
  expect: { totals: built.data.totals, window: built.data.window, root: built.data.sources.root, yes: { spentFlop: yes.spentFlop, settlements: yes.settlements }, no: { spent: no.spent } },
}, null, 1) + '\n');
console.log(JSON.stringify({ file, network: built.data.network, totals: built.data.totals, window: built.data.window, yes: [yes.spent, yes.verified, yes.spentFlop, yes.settlements], no: [no.spent, no.settlements], urls: Object.keys(http).length, facts: Object.keys(chain.facts).length }));
