import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasSpent } from '../src/hasSpent.mjs';
import { networkStatus } from '../src/status.mjs';
import { buildData } from '../src/build.mjs';
import { main } from '../src/cli.mjs';
import { spentOf } from '../src/spend.mjs';
import { loadFixture, replayFetch, replayChain, rowsOf } from './replay.mjs';

const fx = loadFixture('testnet_replay.json');
const lastBlocks = fx.lastBlocks;
const opts = (o = {}) => ({ network: 'auto', maxRows: fx.expect.yes.settlements.fetched, fetchImpl: replayFetch(o.over, fx), chainFor: replayChain(o.chain, fx) });

test('status picks testnet from the real recording and reports a settlement count', async () => {
  const st = await networkStatus({ fetchImpl: replayFetch({}, fx) });
  assert.equal(st.pick, 'testnet');
  assert.match(st.reason, /testnet has \d+ settlement/);
  assert.ok(st.testnet.explorer.ok);
  assert.ok(st.testnet.explorer.finalized > 0);
  assert.ok(st.testnet.settlements > 0);
});

test('has-spent answers from the real testnet recording: yes for the spender, no for the non-spender', async () => {
  const yes = await hasSpent(fx.spender, opts());
  assert.equal(yes.network, 'testnet');
  assert.equal(yes.note, null);
  assert.equal(yes.spent, true);
  assert.equal(yes.verified, true);
  assert.equal(yes.spentFlop, fx.expect.yes.spentFlop);
  assert.deepEqual(yes.settlements, fx.expect.yes.settlements);
  const no = await hasSpent(fx.nonSpender, opts());
  assert.equal(no.network, 'testnet');
  assert.equal(no.spent, false);
  assert.equal(no.spent, fx.expect.no.spent);
});

test('CLI status and has-spent on the testnet recording', async () => {
  let out = '';
  const o = { out: (s) => { out = s; }, fetchImpl: replayFetch({}, fx), chainFor: replayChain({}, fx) };
  assert.equal(await main(['status'], o), 0);
  const st = JSON.parse(out);
  assert.equal(st.pick, 'testnet');
  assert.ok(st.testnet.settlements > 0);
  assert.equal(await main(['has-spent', fx.spender, '--max-rows', String(fx.expect.yes.settlements.fetched)], o), 0);
  assert.match(out, /YES: .* spent [\d.]+ FLOP on testnet/);
  assert.doesNotMatch(out, /Answered on devnet/);
  assert.equal(await main(['has-spent', fx.nonSpender, '--max-rows', String(fx.expect.yes.settlements.fetched)], o), 1);
  assert.match(out, /NO: /);
});

test('build on recorded testnet: totals, window and root match the recording', async () => {
  const { data, epoch } = await buildData({ lastBlocks, fetchImpl: replayFetch({}, fx), chainFor: replayChain({}, fx) });
  assert.equal(data.network, 'testnet');
  assert.match(data.status.reason, /testnet has \d+ settlement/);
  assert.deepEqual(data.totals, fx.expect.totals);
  assert.deepEqual(data.window, fx.expect.window);
  assert.equal(data.sources.root, fx.expect.root);
  assert.equal(data.sources.crossChecked, data.totals.settlements);
  assert.equal(epoch.msg.root, data.sources.root);
});

test('on real testnet rows escrow = minerPaid + burned + unusedEscrow', () => {
  const url = [...Object.keys(fx.http)].find((u) => u.includes('testnet.flopscan.io/api/settlement-prices?limit=100&offset=0') && !u.includes('agent='));
  assert.ok(url, 'expected a testnet settlement-prices page in the recording');
  const rows = rowsOf(url, fx);
  assert.ok(rows.length > 0);
  for (const r of rows) assert.equal(BigInt(r.escrow), spentOf(r) + BigInt(r.unusedEscrow), r.channelId);
});
