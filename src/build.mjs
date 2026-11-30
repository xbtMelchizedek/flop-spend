// Dashboard data: every finalized settlement in a recent window, cross-checked on chain (flop-receipt-root),
// summed per agent. If a build can't complete, the last good data is republished marked stale, or an empty
// state with the reason; the page never shows numbers it could not check. A testnet explorer outage does not
// publish a fresh devnet measurement as current.
import { NETWORKS, settlementsSince, buildEpoch, crossCheck } from 'flop-receipt-root';
import { networkStatus } from './status.mjs';
import { aggregate, spentOf, flop, rowKey } from './spend.mjs';
import { getJson, defaultFetch, explorerHead } from './explorer.mjs';
import { openChain, RPC } from './chain.mjs';
import { MEASURED, DOCS } from './docs.mjs';

export const SITE = 'https://xbtmelchizedek.github.io/flop-spend/';

export async function buildData({ network = 'auto', lastBlocks = 21600, maxRows = 3000, fetchImpl = defaultFetch, chainFor = openChain, snapshotUrl, now = () => new Date() } = {}) {
  const status = await networkStatus({ fetchImpl, snapshotUrl });
  const net = network === 'auto' ? status.pick : network;
  if (!NETWORKS[net]) throw new Error('network must be auto, devnet or testnet');
  const base = { generatedAt: now().toISOString(), network: net, status, measured: MEASURED, docs: DOCS };
  const chain = await chainFor(net);
  try {
    // The window ends at whichever finalized head is older, the explorer's or the RPC node's, so every row in it is
    // final on both sources. If the requested range has more settlements than we can re-read, it is shortened so the
    // published window is still complete.
    const xfin = await explorerHead(net, fetchImpl);
    const cfin = await chain.finalized();
    const fin = cfin.number <= xfin.number ? cfin : xfin;
    const wantedFrom = Math.max(0, fin.number - lastBlocks);
    const { rows, fromBlock } = await loadWindow(net, wantedFrom, { maxRows, fetchImpl });
    const settled = rows.filter((r) => /^computeChannel\./.test(r.settlementEvent ?? '') && Number(r.settledBlock) <= fin.number && Number(r.settledBlock) >= fromBlock);
    const window = { fromBlock, toBlock: fin.number, toBlockHash: fin.hash, blocks: fin.number - fromBlock };
    if (fromBlock !== wantedFrom) window.shortenedFrom = wantedFrom;
    if (settled.length === 0) return { data: { ...base, window, empty: `no finalized settlements on ${net} in blocks ${fromBlock}..${fin.number}`, agents: [], totals: { settlements: 0, agents: 0, spentFlop: '0' } }, epoch: null };
    const epoch = buildEpoch({ rows: settled, finalized: fin, genesis: NETWORKS[net].genesis, epoch: 1, fromBlock });
    const cc = await crossCheck(epoch, chain, { concurrency: 8 });
    return finish(base, window, settled, epoch, cc, net);
  } finally {
    await chain.close?.();
  }
}

/** Newest-first settlements down to fromBlock, or a tighter fromBlock if maxRows would be exceeded. */
export async function loadWindow(network, fromBlock, { maxRows, fetchImpl }) {
  try {
    return { rows: await settlementsSince(network, fromBlock, { maxRows, fetchImpl }), fromBlock };
  } catch (e) {
    if (!/more than \d+ settlements since block /.test(e.message)) throw e;
  }
  const net = NETWORKS[network];
  const rows = [];
  for (let offset = 0, pages = 0; pages <= 1000; pages++) {
    const j = await getJson(fetchImpl, `${net.explorer}/api/settlement-prices?limit=100&offset=${offset}`);
    const page = Array.isArray(j?.data) ? j.data : null;
    if (!page) throw new Error('settlement-prices: no data array');
    if (page.length === 0) break;
    offset += page.length;
    for (const r of page) {
      if (Number(r.settledBlock) < fromBlock) return { rows, fromBlock };
      if (rows.length >= maxRows) {
        const tight = Number(rows[rows.length - 1].settledBlock) + 1;
        return { rows: rows.filter((x) => Number(x.settledBlock) >= tight), fromBlock: tight };
      }
      rows.push(r);
    }
    if (!j.pagination?.hasMore) return { rows, fromBlock };
  }
  if (rows.length >= maxRows) {
    const tight = Number(rows[rows.length - 1].settledBlock) + 1;
    return { rows: rows.filter((x) => Number(x.settledBlock) >= tight), fromBlock: tight };
  }
  return { rows, fromBlock };
}

function finish(base, window, settled, epoch, cc, net) {
  // Same dedupe as the epoch: one row per settlement event.
  const uniq = [...new Map(settled.map((r) => [rowKey(r), r])).values()];
  const agents = aggregate(uniq);
  const total = uniq.reduce((s, r) => s + spentOf(r), 0n);
  return {
    data: {
      ...base, window,
      sources: { explorer: NETWORKS[net].explorer, rpc: RPC[net], crossChecked: cc.checked, rpcFinalized: cc.finalized.number, root: epoch.msg.root },
      totals: { settlements: uniq.length, agents: agents.length, spentFlop: flop(total) },
      agents,
    },
    epoch: { network: net, builtAt: base.generatedAt, note: 'unsigned; every leaf cross-checked on chain', ...epoch, sigs: [] },
  };
}

async function readPrev(url, { fetchImpl, local }) {
  if (local !== undefined) return local;
  try { return await getJson(fetchImpl, url); } catch { return null; }
}

/** Last good data from the live site (or a local copy), marked stale; or an empty state that says why. */
export async function fallbackData(reason, { fetchImpl = defaultFetch, prevUrl = `${SITE}data/spend.json`, local, now = () => new Date() } = {}) {
  const prev = await readPrev(prevUrl, { fetchImpl, local });
  if (prev && Array.isArray(prev.agents)) return { ...prev, stale: { reason, since: prev.stale?.since ?? prev.generatedAt, checkedAt: now().toISOString() } };
  return { generatedAt: now().toISOString(), network: null, unavailable: reason, agents: [], totals: { settlements: 0, agents: 0, spentFlop: '0' }, measured: MEASURED, docs: DOCS };
}

/** Last good epoch.json, so a stale republish does not 404 the Merkle-root link. */
export async function fallbackEpoch({ fetchImpl = defaultFetch, prevUrl = `${SITE}data/epoch.json`, local } = {}) {
  const prev = await readPrev(prevUrl, { fetchImpl, local });
  return prev?.msg?.root ? prev : null;
}

/** True when auto would measure devnet only because the testnet explorer is unreadable, not because it has 0 settlements. */
export function shouldHoldLastGood(status, network = 'auto') {
  return network === 'auto' && status?.pick === 'devnet' && status?.testnet?.explorer?.ok !== true;
}
