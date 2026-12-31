/* POW recruiting (migration hub): what POW and POWX ask of a new member, the form a player applies with
   (their player ID, power and migration score, and an invite code if a leader gave them one), and the
   leaders' private list of applications with a status for each. Applications are kept in the submissions
   Apps Script's private Sheet; only leaders with the leaders' key can list them. Rules: recruit-core.js. */
(() => {
  'use strict';
  const Core = window.POWRecruitCore, Boards = window.POWBoards, NAME_KEY = 'pow713.gameName';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => typeof v === 'number' && isFinite(v) ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(v) : '—';
  const when = iso => iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const STATUS = [['waiting', 'Waiting'], ['accepted', 'Accepted'], ['declined', 'Declined'], ['joined', 'Joined']];

  function needCard(n) {
    if (!n) return '';
    return `<article class="panel rc-need"><div class="eyebrow">${esc(n.tag)}${n.name ? ' · ' + esc(n.name) : ''}</div><h3>${n.full ? 'Full right now' : 'Open'}${isFinite(n.members) ? ` · ${n.members}/${n.maxMembers} members` : ''}</h3>`
      + `<dl class="ev-facts"><div><dt>Power needed</dt><dd>${n.power ? num(n.power) : 'None set'}</dd></div><div><dt>HQ needed</dt><dd>${n.hq ? 'HQ ' + n.hq : 'None set'}</dd></div><div><dt>Alliance power</dt><dd>${num(n.alliancePower)}</dd></div></dl>`
      + `<p class="small muted">From the game’s own alliance settings${n.readAt ? ', read ' + esc(when(n.readAt)) + (window.POWFresh ? ' (' + esc(POWFresh.ago(n.readAt, Date.now())) + ')' : '') : ''}.</p></article>`;
  }

  function mount(el, opts) {
    el.classList.add('pow-recruit');
    const needs = (opts.alliances || []).map(a => Core.needs(a.info)).filter(Boolean);
    el.innerHTML = `<div class="eyebrow">Recruiting · state 713</div><h1 class="heading">Join POW.</h1><p class="subhead">Apply once with your player ID. A leader looks at every application and answers in game.</p>`
      + `<div class="rc-needs">${needs.map(needCard).join('')}</div>`
      + `<form class="panel rc-form" novalidate><h3>Apply</h3>`
      + `<label class="field">Game name<input name="gameName" maxlength="24" autocomplete="nickname" required value="${esc(localStorage.getItem(NAME_KEY) || '')}"></label>`
      + `<label class="field">Player ID<input name="uid" inputmode="numeric" maxlength="24" required placeholder="Copy it from your profile in the game"></label>`
      + `<div class="rc-row"><label class="field">Your state now<input name="state" inputmode="numeric" maxlength="5" placeholder="713"></label><label class="field">Power<input name="power" maxlength="16" placeholder="412M"></label><label class="field">Migration score<input name="migration" maxlength="16" placeholder="If you are moving state"></label></div>`
      + `<label class="field">Alliance<select name="alliance">${needs.map(n => `<option value="${esc(n.tag)}">${esc(n.tag)}</option>`).join('')}<option value="">Either</option></select></label>`
      + `<label class="field">Invite code (if a leader gave you one)<input name="code" maxlength="24" autocapitalize="characters"></label>`
      + `<label class="field">How to reach you (Discord or LINE name, optional)<input name="contact" maxlength="60"></label>`
      + `<label class="field">Anything else (optional)<textarea name="note" rows="3" maxlength="400"></textarea></label>`
      + `<input name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">`
      + `<p class="small muted">Moving state? Don’t raise your power before you migrate: a higher migration score costs more to move.</p>`
      + `<button class="btn primary" type="submit">Send application</button><p class="rc-said" role="status"></p></form>`
      + `<details class="panel rc-leaders"><summary>Leaders: applications and invite codes</summary><div class="rc-lead"></div></details>`;
    const form = el.querySelector('.rc-form'), said = el.querySelector('.rc-said');
    form.onsubmit = async ev => {
      ev.preventDefault();
      const f = Object.fromEntries(new FormData(form).entries()), c = Core.checkForm(f);
      if (!c.ok) { said.innerHTML = c.problems.map(esc).join('<br>'); return; }
      try { localStorage.setItem(NAME_KEY, c.data.gameName); } catch (e) {}
      said.textContent = 'Sending…';
      const r = await Boards.post({ action: 'recruitApply', website: f.website || '', ...c.data });
      if (r.ok) { form.reset(); said.textContent = r.invited ? 'Sent, with your invite code. A leader will be in touch in game.' : 'Sent. A leader will be in touch in game.'; }
      else said.textContent = Boards.plain(r, 'You can also message a leader in game.');
    };
    leaders(el.querySelector('.rc-lead'), opts, needs);
  }

  // The leaders' side: list applications with the leaders' key (never stored on the device), set a status,
  // download them, and keep the invite codes.
  function leaders(box, opts, needs) {
    let key = '', list = [], codes = [], filter = 'waiting', msg = '';
    const byTag = Object.fromEntries(needs.map(n => [n.tag, n]));
    const draw = () => {
      if (!key) { box.innerHTML = `<p class="small muted">Applications are private. Enter the leaders’ key to see them.</p><label class="field">Your game name<input id="rcEditor" maxlength="24" value="${esc(localStorage.getItem(NAME_KEY) || '')}"></label><label class="field">Leaders’ key<input id="rcKey" type="password" autocomplete="off"></label><button class="btn" data-rc-load>Show applications</button><p class="small rc-msg" role="status">${esc(msg)}</p>`; return; }
      const rows = Core.annotate(list, opts.people).filter(a => filter === 'all' || a.status === filter);
      box.innerHTML = `<div class="filters">${[['waiting', 'Waiting'], ['accepted', 'Accepted'], ['declined', 'Declined'], ['joined', 'Joined'], ['all', 'All']].map(([k, t]) => `<button class="chip" data-rc-filter="${k}" aria-pressed="${k === filter}">${t} (${k === 'all' ? list.length : list.filter(a => a.status === k).length})</button>`).join('')}</div>`
        + (rows.length ? `<ul class="rc-list">${rows.map(a => { const m = Core.meets(a, byTag[a.alliance] || needs[0], a.read);
          const g = a.read;
          return `<li class="panel"><div class="rc-head"><b>${esc(a.gameName)}</b><small>${esc(a.uid)} · applied ${esc(when(a.appliedAt))}</small></div>`
            + `<p>${a.alliance ? esc(a.alliance) : 'Either alliance'} · state ${esc(a.state || '?')} · power ${a.power ? num(Number(a.power)) : '?'} <span class="rc-check ${m.power}">${m.power === 'yes' ? 'meets power' : m.power === 'no' ? 'under the power line' : ''}</span> · migration ${a.migration ? num(Number(a.migration)) : '?'}${a.invited ? ' · <b>invited (' + esc(a.invited) + ')</b>' : a.code ? ' · code not recognised' : ''}</p>`
            + (a.known ? `<p class="small">Already in ${esc(a.known.label)} as ${esc(a.known.name)}: ${num(a.known.power)} power, HQ ${esc(a.known.hq)} (from the daily read).</p>`
              : g ? `<p class="small"><b>From the game</b>, read ${esc(window.POWFresh ? POWFresh.ago(g.readAt, Date.now()) : when(g.readAt))}: ${esc(g.name || '')} · ${num(g.power)} power (peak ${num(g.maxPower)}) · HQ ${esc(g.hq ?? '?')} · ${num(g.kills)} kills · migration ${num(g.migratePower)} · state ${esc(g.homeServer ?? '?')}${g.allianceTag ? ' · now in ' + esc(g.allianceTag) : ''}${m.hq === 'no' ? ' · <span class="rc-check no">under the HQ line</span>' : ''}${g.name && g.name.toLowerCase() !== String(a.gameName).toLowerCase() ? ' · <span class="rc-check no">the game name differs from the one typed</span>' : ''}</p>`
              : '<p class="small muted">Power and score as the player typed them. Their game profile is read on the next daily run once that is switched on.</p>')
            + (a.contact ? `<p class="small">Contact: ${esc(a.contact)}</p>` : '') + (a.note ? `<p class="small">“${esc(a.note)}”</p>` : '')
            + `<div class="row">${STATUS.map(([k, t]) => `<button class="btn${a.status === k ? ' primary' : ''}" data-rc-status="${esc(a.id)}|${k}">${t}</button>`).join('')}</div>${a.statusBy ? `<p class="small muted">${esc(a.status)} by ${esc(a.statusBy)} ${esc(when(a.statusAt))}</p>` : ''}</li>`; }).join('')}</ul>`
          : '<p class="small muted">No applications here.</p>')
        + `<div class="row"><button class="btn" data-rc-csv>Download spreadsheet (CSV)</button><button class="btn quiet" data-rc-refresh>Refresh</button></div>`
        + `<h3>Invite codes</h3><p class="small muted">Give a code to a player you invite. Their application is marked invited, with the alliance the code is for. Codes stay private to leaders.</p>`
        + `<ul class="rc-codes">${codes.map((c, i) => `<li><code>${esc(c.code)}</code> ${esc(c.alliance || 'any')} ${c.note ? '· ' + esc(c.note) : ''} <button class="btn quiet" data-rc-dropcode="${i}">Remove</button></li>`).join('') || '<li class="small muted">No codes yet.</li>'}</ul>`
        + `<div class="row"><select id="rcCodeFor">${needs.map(n => `<option>${esc(n.tag)}</option>`).join('')}</select><input id="rcCodeNote" maxlength="60" placeholder="Who it's for (optional)"><button class="btn" data-rc-addcode>New code</button></div><p class="small rc-msg" role="status">${esc(msg)}</p>`;
    };
    const call = async fields => { const r = await Boards.post({ key, editor: localStorage.getItem(NAME_KEY) || '', ...fields }); if (!r.ok) { if (/key is not right/i.test(r.error || '')) key = ''; msg = Boards.plain(r); } else msg = ''; return r; };
    const load = async () => { msg = 'Loading…'; draw(); const r = await call({ action: 'recruitList' }); if (r.ok) { list = r.list || []; codes = r.codes || []; } draw(); };
    box.onclick = async ev => {
      const b = ev.target.closest('button'); if (!b) return; const d = b.dataset;
      if ('rcLoad' in d) { const name = box.querySelector('#rcEditor').value.trim(); key = box.querySelector('#rcKey').value; if (!name || !key) { msg = 'Enter your game name and the leaders’ key.'; key = ''; draw(); return; } try { localStorage.setItem(NAME_KEY, name); } catch (e) {} load(); }
      else if ('rcRefresh' in d) load();
      else if (d.rcFilter) { filter = d.rcFilter; draw(); }
      else if (d.rcStatus) { const [id, status] = d.rcStatus.split('|'); const r = await call({ action: 'recruitStatus', id, status }); if (r.ok) { const a = list.find(x => x.id === id); if (a) { a.status = status; a.statusBy = localStorage.getItem(NAME_KEY) || ''; a.statusAt = new Date().toISOString(); } } draw(); }
      else if ('rcCsv' in d) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([Core.csv(list, POWExport.cell)], { type: 'text/csv;charset=utf-8' })); a.download = 'pow713-applications.csv'; document.body.appendChild(a); a.click(); a.remove(); }
      else if ('rcAddcode' in d || d.rcDropcode !== undefined) {
        const next = codes.slice();
        if (d.rcDropcode !== undefined) next.splice(Number(d.rcDropcode), 1);
        else next.push({ code: Core.newCode(), alliance: box.querySelector('#rcCodeFor').value, note: box.querySelector('#rcCodeNote').value.trim().slice(0, 60) });
        const r = await call({ action: 'recruitCodes', codes: JSON.stringify(next) }); if (r.ok) codes = r.codes || next; draw();
      }
    };
    draw();
  }
  window.POWRecruit = { mount };
})();
