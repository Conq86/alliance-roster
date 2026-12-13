/* POW gift codes and the weekly Lucky Rose, from POW's Discord (see tools/discord_feed.js).
   POWGifts.fill(el) draws both cards on the Events page; POWGifts.strip(el) draws the short HQ strip.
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
    if (!found) return '<section class="panel gf-rose"><div class="eyebrow">Lucky Rose</div><h3>Not posted yet.</h3><p>The lucky number shows here once it’s posted in POW’s Discord.</p></section>';
    const w = found.week, earlier = d.weeks.filter(x => x !== w && x.from < w.from).slice(0, 6);
    return `<section class="panel gf-rose${found.current ? '' : ' gf-old'}"><div class="eyebrow">Lucky Rose · ${esc(range(w.from, w.to))}</div>`
      + `<div class="gf-rose-main"><strong class="gf-num">${esc(w.number)}</strong><div><b>${esc(roseName(w))}</b><small>${found.current ? 'This week’s lucky number' : 'Last week’s lucky number'}</small></div></div>`
      + (w.buffs.length || w.duration ? `<ul class="gf-buffs">${w.buffs.map(b => `<li><span>${esc(b.name)}</span><b>${esc(b.value)}</b></li>`).join('')}${w.duration ? `<li><span>Buff lasts</span><b>${esc(w.duration)}</b></li>` : ''}</ul>` : '')
      + (found.current ? '' : `<p class="notice gf-wait">This week’s number isn’t posted yet. It usually goes up in POW’s Discord when the new week starts.</p>`)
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
  function stripHtml(d, now) {
    const found = d.weeks && Core.currentRose(d.weeks, now, d.offset), fresh = d.codes ? Core.splitCodes(d.codes, now, FRESH_DAYS).fresh : [];
    if (!(found && found.current) && !fresh.length) return '';
    const w = found && found.current ? found.week : null, c = fresh[0];
    return '<section class="panel gf-strip">'
      + (w ? `<div class="gf-strip-part"><span class="ev-label">Lucky Rose</span><b>${esc(w.number)} ${esc(roseName(w))}</b><small>Until ${esc(shortDay(w.to))}${w.buffs[0] ? ' · ' + esc(w.buffs[0].name) + ' ' + esc(w.buffs[0].value) : ''}</small></div>` : '')
      + (c ? `<div class="gf-strip-part"><span class="ev-label">Newest gift code</span><span class="gf-strip-code"><code class="gf-code">${esc(c.code)}</code><button class="btn" data-copy="${esc(c.code)}" aria-label="Copy code ${esc(c.code)}">Copy</button></span>${fresh.length > 1 ? `<small>${fresh.length - 1} more this week</small>` : ''}</div>` : '')
      + '<button class="btn" data-go="events">Codes and roses →</button></section>';
  }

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
    btn.textContent = ok ? 'Copied' : 'Press and hold the code to copy';
    clearTimeout(btn._t);
    btn._t = setTimeout(() => { btn.textContent = 'Copy'; }, 2500);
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
  async function strip(el) {
    if (!el) return;
    const d = await load();
    if (!el.isConnected) return;
    el.innerHTML = stripHtml(d, Date.now());
    listen(el);
  }

  window.POWGifts = { fill, strip };
})();
