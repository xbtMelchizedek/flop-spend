const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const et = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET' : '');
const short = (a) => `${a.slice(0, 6)}…${a.slice(-6)}`;
const safe = (u) => (/^https:\/\//.test(u ?? '') ? u : null);
let data = null;

function alertHtml(tone, title, body) {
  return `<div class="alert ${esc(tone)}"><span class="alert-icon" aria-hidden="true"></span><div class="alert-copy"><span class="alert-title">${title}</span>${body ? `<p class="alert-description">${body}</p>` : ''}</div></div>`;
}

function mode(d) {
  const t = d.status?.testnet;
  const watch = t?.watch?.stage ? `justweight's testnet watcher: <span class="badge">${esc(t.watch.stage)}</span> ${esc(t.watch.detail ?? '')}` : '';
  const lines = [];
  const net = d.network ?? 'unknown';
  const built = d.generatedAt ? ` Built ${esc(et(d.generatedAt))}.` : '';
  if (d.stale) lines.push(alertHtml('warning', `Showing the last good ${esc(net)} build from ${esc(et(d.stale.since))}`, `The latest build failed: ${esc(d.stale.reason)}. This data is ${esc(net)}, generated ${esc(et(d.stale.since))}, last checked ${esc(et(d.stale.checkedAt))}.`));
  else if (d.network === 'testnet') lines.push(alertHtml('info', 'Testnet', `Testnet has settlements, so this page measures testnet.${built}`));
  else if (d.network === 'devnet') lines.push(alertHtml('warning', "Devnet demo: testnet isn't measurable yet", `${esc(d.status?.reason ?? '')}. Until testnet has settlements, this page shows devnet so you can see how it works. Devnet FLOP has no value and devnet activity is not scored. The page switches to testnet on its own once testnet settlements appear.${built}`));
  else if (!d.unavailable) lines.push(alertHtml('neutral', 'No data right now', built.trim()));
  if (d.unavailable) lines.push(alertHtml('danger', "The last build couldn't read the network", `${esc(d.unavailable)}. Nothing is shown rather than numbers that weren't checked.${built}`));
  if (d.empty && !d.stale) lines.push(alertHtml('neutral', 'No settlements in this window', `${esc(d.empty)}.`));
  if (watch) lines.push(`<p class="muted">${watch}</p>`);
  $('mode').innerHTML = lines.join('');
}

function table(d) {
  const a = d.agents ?? [];
  const stale = d.stale ? ` Last good ${esc(d.network ?? '')} snapshot from ${esc(et(d.stale.since))}; latest check ${esc(et(d.stale.checkedAt))} failed.` : '';
  if (d.window) $('meta').innerHTML = `${esc(d.network)} · generated ${esc(et(d.generatedAt))}: blocks ${d.window.fromBlock.toLocaleString()}–${d.window.toBlock.toLocaleString()} (about the last ${Math.round(d.window.blocks / 3600)} h at 1 block per second). ${d.totals.settlements} settlements from ${d.totals.agents} addresses, ${esc(d.totals.spentFlop)} FLOP spent. ${d.sources ? `All ${d.sources.crossChecked} re-read on chain via <code>${esc(d.sources.rpc)}</code>.` : ''}${stale}`;
  else $('meta').textContent = d.generatedAt ? `${d.network ? `${d.network} · ` : ''}generated ${et(d.generatedAt)}.${d.stale ? ` Last checked ${et(d.stale.checkedAt)}.` : ''}` : '';
  const copy = $('empty').querySelector('.empty-state-copy');
  if (a.length) {
    $('empty').hidden = true;
    $('tbl').hidden = false;
    $('tbl').innerHTML = `<thead><tr><th>Address</th><th>Settlements</th><th>Spent (FLOP)</th><th>Models</th><th>Last settled</th></tr></thead><tbody>${a.map((r) => `<tr><td><code title="${esc(r.address)}">${esc(short(r.address))}</code></td><td class="num">${r.settlements}</td><td class="num">${esc(r.spentFlop)}</td><td class="num">${r.models}</td><td class="num">${esc(et(r.lastAt))}</td></tr>`).join('')}</tbody>`;
  } else {
    $('tbl').hidden = true;
    $('tbl').innerHTML = '';
    $('empty').hidden = false;
    if (copy) {
      if (d.unavailable) { copy.innerHTML = '<h3>No settled spend to show</h3><p>The latest build could not read the network, and there is no last good snapshot to display.</p>'; }
      else if (d.stale) { copy.innerHTML = `<h3>No settled spend in the last good ${esc(d.network ?? '')} snapshot</h3><p>Generated ${esc(et(d.generatedAt))}. The latest build failed (${esc(d.stale.reason)}).</p>`; }
      else { copy.innerHTML = '<h3>No settled spend to show</h3><p>This window has no finalized inference settlements yet.</p>'; }
    }
  }
}

function lookup() {
  const q = $('q').value.trim();
  if (!q || !data) { $('hit').innerHTML = ''; return; }
  const r = (data.agents ?? []).find((x) => x.address === q);
  const cmd = `npx -y github:xbtMelchizedek/flop-spend has-spent ${esc(q)}`;
  $('hit').innerHTML = r
    ? `<p class="ok">Yes. ${esc(short(q))} spent ${esc(r.spentFlop)} FLOP on ${esc(data.network)} in ${r.settlements} settlement(s) in this window, last at block ${r.lastBlock.toLocaleString()} (${esc(et(r.lastAt))}).</p>`
    : `<p>Not in this page's window${data.network ? ` (${esc(data.network)}, last ~${Math.round((data.window?.blocks ?? 0) / 3600)} h)` : ''}. For the full history run:</p><pre>${cmd}</pre>`;
}

function docs(d) {
  $('measured').textContent = d.measured ?? '';
  $('docs').innerHTML = (d.docs ?? []).map((x) => `<blockquote>${x.quotes.map((q) => `<p>“${esc(q)}”</p>`).join('')}<p class="muted">${safe(x.url) ? `<a href="${esc(x.url)}" rel="noopener">${esc(x.page)}</a>` : esc(x.page)}, last updated ${esc(x.updated)}, read ${esc(x.read)}.</p></blockquote>`).join('');
}

$('q').addEventListener('input', lookup);
try {
  const r = await fetch('data/spend.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  data = await r.json();
  mode(data); table(data); docs(data);
} catch (e) {
  $('mode').innerHTML = alertHtml('danger', 'No data right now', `Could not load spend.json: ${esc(e.message)}`);
}
lookup();
