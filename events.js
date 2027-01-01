/* POW Events: the server clock, today's Alliance Duel, the week ahead and the alliance's own events.
   Times come from data/events/schedule.json and events-core.js; everything is shown in the viewer's
   own local time next to the server's Apocalypse Time. */
(() => {
  'use strict';
  const Core = window.POWEventsCore;
  const FILE = 'data/events/schedule.json';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const two = n => String(n).padStart(2, '0');
  const localTime = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const localDay = ms => new Date(ms).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const localWhen = ms => localDay(ms) + ', ' + localTime(ms);
  const zone = () => { try { return new Intl.DateTimeFormat([], { timeZoneName: 'short' }).formatToParts(new Date()).find(p => p.type === 'timeZoneName')?.value || 'your time'; } catch (e) { return 'your time'; } };
  const offsetLabel = h => 'UTC' + (h < 0 ? '−' : '+') + Math.abs(h);

  // Copies text to the clipboard. Resolves false when the browser refuses (some in-app browsers do).
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(() => true, () => fallbackCopy(text));
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    try {
      const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return !!ok;
    } catch (e) { return false; }
  }

  let loading = null;
  // The schedule, loaded once. A broken file gives { error } so the page can say what is wrong.
  function load() {
    if (!loading) loading = fetch(FILE, { cache: 'no-cache' })
      .then(r => { if (!r.ok) throw Error('Could not load the schedule.'); return r.json(); })
      .then(raw => Core.check(raw))
      .catch(e => { loading = null; return { error: e.message }; });
    return loading;
  }

  // Every mounted view. The one timer updates their countdowns each second and redraws a view when the
  // day or the Full Preparedness round changes. Views no longer on the page are dropped.
  const views = new Set();
  let timer = null;
  function track(v) {
    views.add(v);
    if (!timer) timer = setInterval(tick, 1000);
  }
  function tick() {
    const now = Date.now();
    for (const v of views) {
      if (!v.el.isConnected) { views.delete(v); continue; }
      if (v.key(now) !== v.lastKey) { v.draw(now); continue; }
      for (const n of v.el.querySelectorAll('[data-until]')) n.textContent = Core.countdown(Number(n.dataset.until) - now);
      const clock = v.el.querySelector('[data-clock]');
      if (clock) clock.textContent = serverClock(v.s, now);
    }
    if (!views.size) { clearInterval(timer); timer = null; }
  }
  const until = ms => `<span data-until="${ms}">${Core.countdown(ms - Date.now())}</span>`;
  function serverClock(s, now) { const p = Core.serverParts(now, s.serverTime.utcOffsetHours); return `${two(p.hour)}:${two(p.minute)}:${two(p.second)}`; }
  const dayKey = (s, now) => Core.serverParts(now, s.serverTime.utcOffsetHours).dayStart;
  const nextUpcomingChange = (s, now) => { const u = Core.upcoming(s, now); return u.length ? (u[0].live ? u[0].end : u[0].start) : 0; };

  function problem(el, message) {
    el.innerHTML = `<section class="panel load-error" role="status"><h3>The calendar could not load right now.</h3><p>${esc(message)}</p><button class="btn" data-ev-retry>Try again</button></section>`;
    el.querySelector('[data-ev-retry]').onclick = () => { loading = null; el.innerHTML = '<p>Loading…</p>'; (el.dataset.compact ? mountToday : mount)(el); };
  }

  // ---------- the full page ----------
  function duelCard(s, now, w) {
    const today = w.find(d => d.today), i = w.indexOf(today), tomorrow = w[(i + 1) % 7], off = s.serverTime.utcOffsetHours;
    const reset = Core.nextReset(now, off);
    const nextTheme = tomorrow.duel ? `<p class="ev-next"><b>Tomorrow: ${esc(tomorrow.duel.theme)}.</b> ${esc(tomorrow.duel.save || '')}</p>` : `<p class="ev-next"><b>Tomorrow is the rest day.</b> No duel points, so finish what you started.</p>`;
    if (!today.duel) {
      const monday = w[0].start + 7 * Core.DAY;
      return `<section class="panel ev-duel ev-rest"><div class="eyebrow">Alliance Duel · Sunday</div><h2>Rest day.</h2><p>No duel today. The next duel starts ${esc(localWhen(monday))} (in ${until(monday)}).</p>`
        + `<p class="ev-next"><b>Monday: ${esc((Core.duelDay(s, 1) || {}).theme || 'Duel')}.</b> ${esc((Core.duelDay(s, 1) || {}).save || '')}</p></section>`;
    }
    const lastDay = w.slice(i + 1).every(d => !d.duel);
    return `<section class="panel ev-duel"><div class="eyebrow">Alliance Duel · ${esc(today.name)}</div><h2>${esc(today.duel.theme)}</h2>`
      + `<dl class="ev-facts"><div><dt>Scores today</dt><dd>${esc(today.duel.scores || '')}</dd></div><div><dt>${lastDay ? 'Duel ends in' : 'Day ends in'}</dt><dd><b>${until(reset)}</b> <span class="muted">at ${esc(localTime(reset))}</span></dd></div></dl>`
      + nextTheme + '</section>';
  }
  function prepCard(s, now) {
    const r = Core.prepRound(s, now);
    if (!r) return '';
    const sure = s.fullPreparedness.confirmed;
    return `<section class="panel ev-prep"><div class="eyebrow">Full Preparedness</div><h3>Round ${r.number} of ${r.of}</h3><p>Ends in <b>${until(r.end)}</b> at ${esc(localTime(r.end))}. Next round starts then.</p>`
      + (sure ? '' : `<p class="small muted">Round times are worked out from server midnight. If the game shows different times, tell an R4.</p>`) + '</section>';
  }
  // Each row is a server day, named and dated by the server clock. A server day can start on the evening
  // before in the viewer's own time (UTC-2 midnight is 8 PM the day before in Saskatchewan), so the
  // start is given with its local weekday.
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const localStart = ms => new Date(ms).toLocaleDateString([], { weekday: 'short' }) + ' ' + localTime(ms);
  function weekList(s, w) {
    const off = s.serverTime.utcOffsetHours;
    return `<ol class="ev-week">${w.map(d => { const p = Core.serverParts(d.start, off); return `<li class="${d.today ? 'today' : ''}${d.past ? ' past' : ''}"${d.today ? ' aria-current="date"' : ''}><span class="ev-day"><b>${esc(d.name.slice(0, 3))}</b><small>${MONTHS[p.month - 1]} ${p.date}</small></span><span class="ev-theme">${d.duel ? `<b>${esc(d.duel.theme)}</b><small>${esc(d.duel.short || '')}</small>` : '<b>Rest day</b><small>No duel</small>'}</span><span class="ev-starts">${d.today ? 'Today' : d.past ? 'Done' : 'Starts<br>' + esc(localStart(d.start))}</span></li>`; }).join('')}</ol>`;
  }
  function eventList(s, now) {
    const list = Core.upcoming(s, now, 8);
    if (!list.length) return `<div class="panel empty small"><strong>No alliance events posted yet.</strong>R4s post rallies, sieges and meetups here, with the time shown in your own time zone.</div>`;
    return `<ul class="ev-events">${list.map(e => `<li class="panel${e.live ? ' live' : ''}"><div><b>${esc(e.title)}</b>${e.repeat ? ' <small class="muted">Weekly</small>' : ''}<small>${esc(localWhen(e.start))} to ${esc(localTime(e.end))}</small>${e.note ? `<p>${esc(e.note)}</p>` : ''}</div><span class="ev-when">${e.live ? `On now · ends in ${until(e.end)}` : `In ${until(e.start)}`}</span></li>`).join('')}</ul>`;
  }
  function page(el, result) {
    const s = result.schedule, off = s.serverTime.utcOffsetHours;
    const v = { el, s, lastKey: null,
      key: now => dayKey(s, now) + ':' + (Core.prepRound(s, now)?.start || 0) + ':' + nextUpcomingChange(s, now),
      draw(now) {
        this.lastKey = this.key(now);
        const p = Core.serverParts(now, off), w = Core.week(s, now), reset = Core.nextReset(now, off);
        el.innerHTML = `<div class="eyebrow">Server ${esc(s.server)} · ${esc(s.serverTime.name)}</div><h1 class="heading">What’s on today.</h1><p class="subhead">The duel, the daily reset and alliance events, in your own time.</p>`
          + `<section class="ev-clock panel"><div><span class="ev-label">Server time (${esc(offsetLabel(off))})</span><strong data-clock>${serverClock(s, now)}</strong><span class="muted">${esc(Core.WEEKDAYS[p.weekday])}</span></div>`
          + `<div><span class="ev-label">Daily reset</span><strong>${until(reset)}</strong><span class="muted">${esc(localTime(reset))} ${esc(zone())}</span></div></section>`
          + `<div class="ev-chat row"><button class="btn" type="button" data-ev-chat>Copy for game chat</button><span class="small muted" data-ev-chat-note role="status">Today, the reset and the next events in server time, ready to paste.</span></div>`
          + `<div class="ev-grid">${duelCard(s, now, w)}${prepCard(s, now)}</div>`
          + '<div class="gf-slot" data-gifts></div>'
          + `<div class="section-head"><h2>This week’s duel</h2></div>${weekList(s, w)}`
          + `<div class="section-head"><h2>Alliance events</h2></div>${eventList(s, now)}`
          + `<section class="panel ev-canyon"><div><div class="eyebrow">Canyon Clash</div><h3>This week’s plan and where you go.</h3><p>Each team’s leader posts the plan on our map. Find your name to see your building.</p></div><div class="row"><button class="btn primary" data-canyon="1">Team 1 plan</button><button class="btn" data-canyon="2">Team 2 plan</button></div></section>`
          + (result.warnings.length ? `<details class="notice ev-warn"><summary>${result.warnings.length} event${result.warnings.length > 1 ? 's' : ''} in the schedule file could not be shown</summary><ul>${result.warnings.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : '')
          + `<p class="small muted ev-source">Duel days run Monday to Saturday, server midnight to midnight. Times update by themselves.</p>`;
        // Gift codes and the Lucky Rose (gifts.js), redrawn with the page so the rose follows the server week.
        if (window.POWGifts) window.POWGifts.fill(el.querySelector('[data-gifts]'));
        const chat = el.querySelector('[data-ev-chat]'), note = el.querySelector('[data-ev-chat-note]');
        if (chat && note) chat.onclick = () => copyText(Core.chatText(s, Date.now())).then(ok => {
          note.textContent = ok ? 'Copied. Paste it into the alliance chat in game.' : 'Your browser blocked copying. Press and hold the text below to copy it.';
          if (!ok) note.insertAdjacentHTML('afterend', `<pre class="ev-chat-text">${esc(Core.chatText(s, Date.now()))}</pre>`);
        });
      } };
    v.draw(Date.now());
    track(v);
  }
  // opts.focus 'codes': open the page at the gift codes and the Lucky Rose (the menu's "Codes and roses").
  async function mount(el, opts = {}) {
    el.classList.add('pow-events');
    el.innerHTML = '<p>Loading the calendar…</p>';
    const r = await load();
    if (!el.isConnected) return;
    if (r.error) { problem(el, r.error); return; }
    page(el, r);
    const slot = opts.focus === 'codes' && el.querySelector('[data-gifts]');
    if (slot && slot.scrollIntoView) slot.scrollIntoView({ block: 'start' });
  }

  // ---------- the small "today" panel on HQ ----------
  const CLOCK = 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M12 8v4l3 2';
  async function mountToday(el) {
    el.dataset.compact = '1';
    const r = await load();
    if (!el.isConnected) return;
    if (r.error) { el.innerHTML = ''; return; } // HQ stays tidy; the Events page shows the problem.
    const s = r.schedule, off = s.serverTime.utcOffsetHours;
    const v = { el, s, lastKey: null, key: now => String(dayKey(s, now)),
      draw(now) {
        this.lastKey = this.key(now);
        const p = Core.serverParts(now, off), d = Core.duelDay(s, p.weekday), reset = Core.nextReset(now, off);
        el.innerHTML = `<button class="ev-today" data-go="events"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${CLOCK}"/></svg>`
          + `<span class="ev-today-what"><b>Today on ${esc(s.server)} · ${esc(Core.WEEKDAYS[p.weekday])}</b><small>${d ? 'Duel: ' + esc(d.theme) : 'Rest day, no duel'}</small></span>`
          + `<span class="ev-today-reset"><small>Reset in</small><b data-until="${reset}">${Core.countdown(reset - now)}</b></span></button>`;
      } };
    v.draw(Date.now());
    track(v);
  }

  window.POWEvents = { mount, mountToday, load, copyText };
})();
