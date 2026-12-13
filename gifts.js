/* POW gift codes and the weekly Lucky Rose, gathered by tools/discord_feed.js.
   POWGifts.fill(el) draws both cards on the Events page; POWGifts.live(el) draws the two live cards at the top of HQ.
   Data: data/gifts/codes.json and data/gifts/roses.json; rules in gifts-core.js. */
(() => {
  'use strict';
  const Core = window.POWGiftsCore;
  // The official gift center, where a player enters their player ID and a code.
  const REDEEM = 'https://last-z.com/#/en/order';
  const FRESH_DAYS = 7;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // A server date range, like "Dec 7 to 13" or "Nov 30 to Dec 6".
  const range = (from, to) => {
    const [, m1, d1] = from.split('-').map(Number), [, m2, d2] = to.split('-').map(Number);
    return `${MONTHS[m1 - 1]} ${d1} to ${m1 === m2 ? '' : MONTHS[m2 - 1] + ' '}${d2}`;
  };
  const shortDay = iso => { const [, m, d] = iso.split('-').map(Number); return `${MONTHS[m - 1]} ${d}`; };
  const posted = iso => new Date(iso).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const roseName = w => `${w.rose ? w.rose + ' ' : ''}Rose${w.number === 1 ? '' : 's'}`;

  let loading = null;
  // Both files and the server clock's offset, loaded once. A file that fails gives null for that part.
  function load() {
    if (!loading) {
      const get = f => fetch(f, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);
      const offset = window.POWEvents && window.POWEvents.load
        ? window.POWEvents.load().then(r => r && r.schedule ? r.schedule.serverTime.utcOffsetHours : -2) : Promise.resolve(-2);
      loading = Promise.all([get('data/gifts/codes.json'), get('data/gifts/roses.json'), offset]).then(([c, r, off]) => ({
        codes: c && Array.isArray(c.codes) ? c.codes.filter(x => x && Core.looksLikeCode(x.code) && isFinite(Date.parse(x.postedAt))) : null,
        weeks: r && Array.isArray(r.weeks) ? r.weeks.filter(w => w && /^\d{4}-\d\d-\d\d$/.test(w.from) && /^\d{4}-\d\d-\d\d$/.test(w.to) && Number.isFinite(w.number)) : null,
        offset: off }));
      loading.then(d => { if (!d.codes && !d.weeks) loading = null; }); // try again next time if both failed
    }
    return loading;
  }

  // ---------- the cards ----------
  function roseCard(d, now) {
    if (!d.weeks) return '<section class="panel gf-rose"><div class="eyebrow">Lucky Rose</div><p>The lucky number couldn’t load right now. Try again in a minute.</p></section>';
    const found = Core.currentRose(d.weeks, now, d.offset);
    if (!found) return '<section class="panel gf-rose"><div class="eyebrow">Lucky Rose</div><h3>Not posted yet.</h3><p>The lucky number shows here soon after the new week starts.</p></section>';
    const w = found.week, earlier = d.weeks.filter(x => x !== w && x.from < w.from).slice(0, 6);
    return `<section class="panel gf-rose${found.current ? '' : ' gf-old'}"><div class="eyebrow">Lucky Rose · ${esc(range(w.from, w.to))}</div>`
      + `<div class="gf-rose-main"><strong class="gf-num">${esc(w.number)}</strong><div><b>${esc(roseName(w))}</b><small>${found.current ? 'This week’s lucky number' : 'Last week’s lucky number'}</small></div></div>`
      + (w.buffs.length || w.duration ? `<ul class="gf-buffs">${w.buffs.map(b => `<li><span>${esc(b.name)}</span><b>${esc(b.value)}</b></li>`).join('')}${w.duration ? `<li><span>Buff lasts</span><b>${esc(w.duration)}</b></li>` : ''}</ul>` : '')
      + (found.current ? '' : `<p class="notice gf-wait">This week’s number isn’t in yet. It usually shows up within a few hours of the new week starting.</p>`)
      + (earlier.length ? `<details class="gf-more"><summary>Earlier weeks</summary><ol class="gf-history">${earlier.map(x => `<li><span>${esc(range(x.from, x.to))}</span><b>${esc(x.number)} ${esc(roseName(x))}</b>${x.buffs[0] ? `<small>${esc(x.buffs[0].name)} ${esc(x.buffs[0].value)}</small>` : ''}</li>`).join('')}</ol></details>` : '')
      + '</section>';
  }
  const codeRow = c => `<li><code class="gf-code">${esc(c.code)}</code><small>Posted ${esc(posted(c.postedAt))}</small><button class="btn" data-copy="${esc(c.code)}" aria-label="Copy code ${esc(c.code)}">Copy</button></li>`;
  function codesCard(d, now) {
    if (!d.codes) return '<section class="panel gf-codes"><div class="eyebrow">Gift codes</div><p>The codes couldn’t load right now. Try again in a minute.</p></section>';
    const { fresh, older } = Core.splitCodes(d.codes, now, FRESH_DAYS);
    return `<section class="panel gf-codes"><div class="eyebrow">Gift codes</div><h3>${fresh.length ? `${fresh.length} new code${fresh.length === 1 ? '' : 's'}` : 'No new codes this week.'}</h3>`
      + (fresh.length ? `<ul class="gf-list">${fresh.map(codeRow).join('')}</ul>` : '<p>New official codes show here soon after they drop.</p>')
      + `<a class="btn primary gf-redeem" href="${REDEEM}" target="_blank" rel="noopener">Redeem in the official gift center ↗</a>`
      + '<p class="small muted">You need your player ID: tap your avatar in the game to see it. Codes stop working after a while, so if the game says a code expired, it has run out.</p>'
      + (older.length ? `<details class="gf-more"><summary>Older codes (may have expired)</summary><ul class="gf-list">${older.map(codeRow).join('')}</ul></details>` : '')
      + '</section>';
  }
  // The two live cards at the top of HQ: this week's rose and the newest code, with Copy. They always
  // show, so members never have to open another page to see either; an empty or failed file says so.
  const weekday = iso => { const [y, m, d] = iso.split('-').map(Number); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; };
  function liveRose(d, now) {
    const head = '<span class="gf-live-label">Lucky Rose</span>';
    if (!d.weeks) return `<section class="gf-live gf-live-rose">${head}<p>The lucky number couldn’t load right now.</p></section>`;
    const found = Core.currentRose(d.weeks, now, d.offset);
    if (!found) return `<section class="gf-live gf-live-rose">${head}<p>Not posted yet. It shows here soon after the new week starts.</p></section>`;
    const w = found.week, b = w.buffs[0];
    return `<section class="gf-live gf-live-rose${found.current ? '' : ' gf-old'}">${head}`
      + `<div class="gf-live-num"><strong>${esc(w.number)}</strong><b>${esc(roseName(w))}</b></div>`
      + (b ? `<small>${esc(b.name)} ${esc(b.value)}</small>` : '')
      + `<small>${found.current ? `Until ${esc(weekday(w.to))}, ${esc(shortDay(w.to))}` : 'Last week’s number. This week’s isn’t in yet.'}</small></section>`;
  }
  function liveCode(d, now) {
    const head = '<span class="gf-live-label">Newest code</span>', all = '<button class="gf-live-more" data-events="codes">All codes →</button>';
    if (!d.codes) return `<section class="gf-live gf-live-code">${head}<p>The codes couldn’t load right now.</p></section>`;
    const { fresh, older } = Core.splitCodes(d.codes, now, FRESH_DAYS), c = fresh[0];
    if (!c) return `<section class="gf-live gf-live-code">${head}<p>No new code this week.</p><small>New codes show here as soon as they are posted.</small>${older.length ? all : ''}</section>`;
    return `<section class="gf-live gf-live-code">${head}<code class="gf-code gf-live-box">${esc(c.code)}</code>`
      + `<button class="btn primary gf-live-copy" data-copy="${esc(c.code)}" aria-label="Copy code ${esc(c.code)}">Copy code</button>`
      + `<span class="gf-live-links"><a href="${REDEEM}" target="_blank" rel="noopener">Gift center ↗</a>${fresh.length > 1 ? `<button class="gf-live-more" data-events="codes">${fresh.length - 1} more this week →</button>` : ''}</span></section>`;
  }
  const liveHtml = (d, now) => liveRose(d, now) + liveCode(d, now);

  // Copies a code, with a fallback for browsers without the clipboard API, and says so on the button.
  async function copy(btn) {
    const code = btn.dataset.copy;
    let ok = false;
    try { await navigator.clipboard.writeText(code); ok = true; } catch (e) {
      const t = document.createElement('textarea');
      t.value = code; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.append(t); t.select();
      try { ok = document.execCommand('copy'); } catch (e2) {}
      t.remove();
    }
    const label = btn.dataset.label || (btn.dataset.label = btn.textContent);
    btn.textContent = ok ? 'Copied' : 'Press and hold the code to copy';
    clearTimeout(btn._t);
    btn._t = setTimeout(() => { btn.textContent = label; }, 2500);
  }
  function listen(el) { el.onclick = e => { const b = e.target.closest('button[data-copy]'); if (b && el.contains(b)) copy(b); }; }

  async function fill(el) {
    if (!el) return;
    const d = await load();
    if (!el.isConnected) return;
    const now = Date.now();
    el.innerHTML = `<div class="gf-grid">${roseCard(d, now)}${codesCard(d, now)}</div>`;
    listen(el);
  }
  async function live(el) {
    if (!el) return;
    const d = await load();
    if (!el.isConnected) return;
    el.innerHTML = liveHtml(d, Date.now());
    listen(el);
  }

  window.POWGifts = { fill, live };
})();
