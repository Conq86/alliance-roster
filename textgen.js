/* Coloured text: write a name or a line once and get the game's colour tags to paste into a profile
   signature, with a live preview. Gradient across letters, rainbow, a colour per word, bold, italic and
   size; or turn a picture (a logo, a badge) into coloured text art the way some members draw theirs.
   The tags are the ones the game shows in a signature (textgen-core.js says which). Nothing is sent
   anywhere: it all runs on the phone, and Copy puts the text on the clipboard. */
(() => {
  'use strict';
  const Core = window.POWTextCore;
  const KEY = 'pow713.textgen';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PRESETS = [
    { name: 'POW gold', mode: 'gradient', colors: ['#FFE58A', '#FFC83D', '#B8860B'] },
    { name: 'POWX blue', mode: 'gradient', colors: ['#9FD3FF', '#2F8BFF', '#0B3D91'] },
    { name: 'Fire', mode: 'gradient', colors: ['#FFF200', '#FF7A00', '#E00000'] },
    { name: 'Toxic', mode: 'gradient', colors: ['#D4FF00', '#00C853'] },
    { name: 'Blood', mode: 'gradient', colors: ['#FF4D4D', '#800020'] },
    { name: 'Rainbow', mode: 'rainbow', colors: [] }
  ];
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; } };
  const keep = o => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* private mode */ } };
  const copy = text => (window.POWEvents && POWEvents.copyText ? POWEvents.copyText(text) : navigator.clipboard.writeText(text).then(() => true, () => false));

  function mount(el) {
    el.classList.add('pow-textgen');
    const o = Object.assign({ text: 'POW 713', mode: 'gradient', colors: ['#FFE58A', '#FFC83D', '#B8860B'], bold: true, italic: false, size: 0, short: false, tab: 'text' }, load() || {});
    let artOut = null;
    const out = () => o.tab === 'art' ? (artOut ? artOut.text : '') : Core.build(o);
    const draw = () => {
      const text = out(), long = text.length > Core.MAX_SEEN;
      el.innerHTML = `<div class="eyebrow">Tools · signature</div><h1 class="heading">Coloured text.</h1>`
        + `<p class="subhead">Type it once, copy the tags, paste them into your profile signature in the game.</p>`
        + `<div class="tg-tabs" role="group" aria-label="What to make"><button class="btn${o.tab === 'text' ? ' primary' : ''}" aria-pressed="${o.tab === 'text'}" data-tg-tab="text">Text</button><button class="btn${o.tab === 'art' ? ' primary' : ''}" aria-pressed="${o.tab === 'art'}" data-tg-tab="art">Picture to text art</button></div>`
        + (o.tab === 'text' ? textForm() : artForm())
        + `<h2 class="tg-h">Preview</h2><div class="tg-preview${o.tab === 'art' ? ' tg-art' : ''}" aria-live="polite">${text ? Core.preview(text, o.tab === 'art' ? { sizes: false } : null) : '<span class="muted">Nothing yet.</span>'}</div>`
        + `<p class="small muted">The game draws it a little differently: its font, and sizes scaled to the signature box.</p>`
        + `<h2 class="tg-h">For the game</h2><textarea class="tg-code" readonly rows="4">${esc(text)}</textarea>`
        + `<p class="small${long ? ' notice' : ' muted'}">${text.length.toLocaleString()} characters${long ? '. That is longer than any signature we have seen the game keep, so it may be cut.' : ''}</p>`
        + `<p><button class="btn primary" data-copy ${text ? '' : 'disabled'}>Copy for the game</button> <span class="tg-done small" role="status"></span></p>`;
      wire();
    };
    const textForm = () => `<label class="tg-row">Text<input class="tg-text" maxlength="200" value="${esc(o.text)}"></label>`
      + `<div class="tg-presets">${PRESETS.map((p, i) => `<button class="btn" data-preset="${i}">${esc(p.name)}</button>`).join('')}</div>`
      + `<label class="tg-row">Style<select class="tg-mode">${[['solid', 'One colour'], ['gradient', 'Fade across letters'], ['rainbow', 'Rainbow'], ['words', 'A colour per word']].map(([v, l]) => `<option value="${v}"${o.mode === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`
      + (o.mode === 'rainbow' ? '' : `<div class="tg-colors">${o.colors.map((c, i) => `<input type="color" data-ci="${i}" value="${esc(Core.rgb2hex(Core.hex2rgb(c) || [255, 200, 61]).toLowerCase())}" aria-label="Colour ${i + 1}">`).join('')}`
        + (o.colors.length < 5 && o.mode !== 'solid' ? '<button class="btn" data-add>+ colour</button>' : '') + (o.colors.length > 1 ? '<button class="btn" data-drop>− colour</button>' : '') + '</div>')
      + `<div class="tg-checks"><label><input type="checkbox" data-k="bold"${o.bold ? ' checked' : ''}> Bold</label> <label><input type="checkbox" data-k="italic"${o.italic ? ' checked' : ''}> Italic</label>`
      + ` <label><input type="checkbox" data-k="short"${o.short ? ' checked' : ''}> Short tags</label></div>`
      + `<label class="tg-row">Size<select class="tg-size">${[[0, 'Normal'], [24, 'Bigger'], [30, 'Big'], [40, 'Huge']].map(([v, l]) => `<option value="${v}"${+o.size === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`
      + `<p class="small muted">Short tags use about half the characters for the same look, with colours rounded slightly.</p>`;
    const artForm = () => `<p class="small">Pick a picture (a logo or badge works best). It becomes rows of coloured characters.</p>`
      + `<label class="tg-row">Picture<input type="file" accept="image/*" class="tg-file"></label>`
      + `<label class="tg-row">Width<select class="tg-cols">${[24, 32, 40, 48].map(n => `<option value="${n}"${(o.cols || 32) === n ? ' selected' : ''}>${n} characters</option>`).join('')}</select></label>`
      + (artOut ? `<p class="small muted">${artOut.cols} × ${artOut.rows} characters.</p>` : '');
    const set = (k, v) => { o[k] = v; keep(o); draw(); };
    function wire() {
      el.querySelectorAll('[data-tg-tab]').forEach(b => b.onclick = () => set('tab', b.dataset.tgTab));
      const t = el.querySelector('.tg-text');
      if (t) t.oninput = () => { o.text = t.value; keep(o); const pos = t.selectionStart; draw(); const n = el.querySelector('.tg-text'); n.focus(); n.setSelectionRange(pos, pos); };
      el.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => { const p = PRESETS[+b.dataset.preset]; o.mode = p.mode; if (p.colors.length) o.colors = p.colors.slice(); set('mode', p.mode); });
      const m = el.querySelector('.tg-mode'); if (m) m.onchange = () => { if (m.value === 'solid') o.colors = o.colors.slice(0, 1); else if (o.colors.length < 2) o.colors.push('#2F8BFF'); set('mode', m.value); };
      el.querySelectorAll('[data-ci]').forEach(i => i.onchange = () => { o.colors[+i.dataset.ci] = i.value.toUpperCase(); keep(o); draw(); });
      const add = el.querySelector('[data-add]'); if (add) add.onclick = () => { o.colors.push('#FFFFFF'); keep(o); draw(); };
      const drop = el.querySelector('[data-drop]'); if (drop) drop.onclick = () => { o.colors.pop(); keep(o); draw(); };
      el.querySelectorAll('[data-k]').forEach(c => c.onchange = () => set(c.dataset.k, c.checked));
      const s = el.querySelector('.tg-size'); if (s) s.onchange = () => set('size', +s.value);
      const cols = el.querySelector('.tg-cols'); if (cols) cols.onchange = () => { o.cols = +cols.value; keep(o); if (lastImg) makeArt(lastImg); else draw(); };
      const f = el.querySelector('.tg-file'); if (f) f.onchange = () => { const file = f.files && f.files[0]; if (!file) return; const img = new Image(); img.onload = () => { lastImg = img; makeArt(img); URL.revokeObjectURL(img.src); }; img.src = URL.createObjectURL(file); };
      const c = el.querySelector('[data-copy]'), done = el.querySelector('.tg-done');
      if (c) c.onclick = () => copy(out()).then(ok => { done.textContent = ok ? 'Copied. Paste it into your signature in the game.' : 'Copy didn’t work here. Press and hold the box above to copy.'; });
    }
    let lastImg = null;
    function makeArt(img) {
      const cols = o.cols || 32, w = Math.min(400, img.naturalWidth), h = Math.round(img.naturalHeight * w / img.naturalWidth);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const g = cv.getContext('2d'); g.drawImage(img, 0, 0, w, h);
      artOut = Core.art(g.getImageData(0, 0, w, h), cols);
      draw();
    }
    draw();
  }
  window.POWTextGen = { mount };
})();
