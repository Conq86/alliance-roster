/* Alliance Duel planner: each day's theme (from the events schedule) and, once the game's own points
   table is in (data/duel/points.json), a score sheet per day and a "where to spend" list that says on
   which day each item scores most. What you type stays on this phone. */
(() => {
  'use strict';
  const Core = window.POWDuelCore, Ev = window.POWEventsCore;
  const KEY = 'pow713.duel';
  const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => new Intl.NumberFormat('en', { notation: n >= 1e6 ? 'compact' : 'standard', maximumFractionDigits: 2 }).format(n);
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  const keep = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* private mode */ } };

  async function mount(el) {
    el.classList.add('pow-duel');
    el.innerHTML = '<p>Loading the duel…</p>';
    const get = url => fetch(url, { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null);
    const [loaded, raw] = await Promise.all([window.POWEvents ? POWEvents.load() : get('data/events/schedule.json'), get('data/duel/points.json')]);
    // POWEvents.load() gives { schedule, warnings } (checked); the raw file is the schedule itself.
    const schedule = loaded && loaded.schedule ? loaded.schedule : loaded;
    if (!el.isConnected) return;
    const data = Core.clean(raw || {}), ready = Core.hasData(data), saved = load();
    const stock = saved.stock || {}, plan = saved.plan || {};
    const themes = ((schedule && schedule.duel && schedule.duel.days) || []).slice().sort((a, b) => a.weekday - b.weekday);
    const today = schedule && schedule.serverTime && Ev ? Ev.serverParts(Date.now(), schedule.serverTime.utcOffsetHours).weekday : null;
    let day = Number.isInteger(saved.day) ? saved.day : (themes.some(t => t.weekday === today) ? today : (themes[0] || {}).weekday);
    const draw = () => {
      const theme = themes.find(t => t.weekday === day), s = ready ? Core.score(data, day, plan[day]) : null;
      const best = ready ? Core.bestDays(data) : [], totals = ready ? Core.plan(data, stock) : {};
      el.innerHTML = `<div class="eyebrow">War · Alliance Duel</div><h1 class="heading">Duel planner.</h1>`
        + `<p class="subhead">What scores on each day, and on which day each item is worth the most.</p>`
        + `<div class="row dl-days">${themes.map(t => `<button class="btn${t.weekday === day ? ' primary' : ''}" aria-pressed="${t.weekday === day}" data-dl-day="${t.weekday}">${esc(NAMES[t.weekday].slice(0, 3))} · ${esc(t.short || t.theme)}${t.weekday === today ? ' (today)' : ''}</button>`).join('')}</div>`
        + (theme ? `<section class="panel"><h2>${esc(NAMES[day])}: ${esc(theme.theme)}</h2><p><b>Scores:</b> ${esc(theme.scores)}</p><p><b>Save for it:</b> ${esc(theme.save)}</p></section>` : '')
        + (ready
          ? `<h2 class="dl-h">Your ${esc(NAMES[day])} plan</h2><table class="dl-table"><thead><tr><th>Action</th><th>Points each</th><th>How many</th><th>Points</th></tr></thead><tbody>`
            + s.lines.map(l => `<tr><td>${esc(l.label)}${l.unit ? ` <small>(${esc(l.unit)})</small>` : ''}</td><td>${num(data.days[day].find(a => a.id === l.id).points)}</td><td><input type="number" min="0" inputmode="numeric" data-dl-plan="${esc(l.id)}" value="${l.qty || ''}"></td><td>${num(l.points)}</td></tr>`).join('')
            + `</tbody><tfoot><tr><th colspan="3">Total</th><th>${num(s.total)}</th></tr></tfoot></table>`
            + `<h2 class="dl-h">Where to spend</h2><p class="small muted">Type what you have saved up. Each item goes to the day it scores most.</p>`
            + `<table class="dl-table"><thead><tr><th>Item</th><th>Best day</th><th>You have</th></tr></thead><tbody>`
            + best.map(b => `<tr><td>${esc(b.label)}</td><td>${esc(NAMES[b.days[0].weekday].slice(0, 3))} (${num(b.days[0].points)})${b.days[1] ? ` <small>then ${esc(NAMES[b.days[1].weekday].slice(0, 3))} (${num(b.days[1].points)})</small>` : ''}</td><td><input type="number" min="0" inputmode="numeric" data-dl-stock="${esc(b.id)}" value="${stock[b.id] || ''}"></td></tr>`).join('')
            + `</tbody></table><p>${Object.keys(totals).map(k => `${esc(NAMES[k].slice(0, 3))}: <b>${num(totals[k])}</b>`).join(' · ') || ''}</p>`
            + `<p class="small muted">Points from the game's own tables${data.source ? ' (' + esc(data.source) + ')' : ''}.</p>`
          : `<p class="notice small">The points per action are being read from the game's own tables. Until they are checked, this page shows each day's theme only.</p>`);
      wire();
    };
    const save = () => keep({ day, stock, plan });
    function wire() {
      el.querySelectorAll('[data-dl-day]').forEach(b => b.onclick = () => { day = Number(b.dataset.dlDay); save(); draw(); });
      const refocus = (sel, i) => { const n = el.querySelector(sel); if (n) { n.focus(); try { n.setSelectionRange(i, i); } catch (e) { /* number inputs */ } } };
      el.querySelectorAll('[data-dl-plan]').forEach(i => i.oninput = () => { (plan[day] = plan[day] || {})[i.dataset.dlPlan] = Math.max(0, Number(i.value) || 0); save(); draw(); refocus(`[data-dl-plan="${CSS.escape(i.dataset.dlPlan)}"]`, i.value.length); });
      el.querySelectorAll('[data-dl-stock]').forEach(i => i.oninput = () => { stock[i.dataset.dlStock] = Math.max(0, Number(i.value) || 0); save(); draw(); refocus(`[data-dl-stock="${CSS.escape(i.dataset.dlStock)}"]`, i.value.length); });
    }
    draw();
  }
  window.POWDuel = { mount };
})();
