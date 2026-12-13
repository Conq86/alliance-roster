(function (root) {
  'use strict';
  // Season guide content from guides.json, built as page elements for the Resources page.
  // Everything from the file is set as text (textContent); nothing in it is ever read as HTML.
  // A season can hold a warbook (book.pages), a battle graphic with its full text walkthrough
  // (graphic), text sections (sections) and sources. Whatever a season has is shown; nothing is
  // hard-coded per season, so adding Season 4 to guides.json is all it takes.
  function el(tag, className, content) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (content) node.textContent = content;
    return node;
  }
  function text(value, max) { return typeof value === 'string' && value.trim() ? value.trim().slice(0, max || 400) : ''; }
  function arr(value) { return Array.isArray(value) ? value : []; }
  function slug(value) { return typeof value === 'string' && /^[a-z0-9_-]{1,40}$/.test(value) ? value : ''; }
  // Guide files must live under guides/.
  function fileSrc(value) {
    var path = typeof value === 'string' ? value.trim() : '';
    var parts = path.split('/');
    if (parts[0] !== 'guides' || parts.length < 2 || /[\\%?#:]/.test(path) || !/\.(pdf|pptx|png|jpe?g|webp)$/i.test(path)) return null;
    if (parts.some(function (part) { return !part || part === '.' || part === '..'; })) return null;
    return parts.map(encodeURIComponent).join('/');
  }
  function httpsUrl(value) {
    try { var url = new URL(value); return url.protocol === 'https:' ? url.href : null; } catch (e) { return null; }
  }
  // A line is a string or { lead, text }; the lead is shown highlighted.
  function line(tag, value) {
    var node = el(tag);
    var lead = text(value && value.lead, 120), rest = typeof value === 'string' ? text(value) : text(value && value.text);
    if (lead) { node.append(el('strong', 'guide-lead', lead)); if (rest) node.append(' '); }
    if (rest) node.append(rest);
    return lead || rest ? node : null;
  }

  function section(s, seasonId) {
    var heading = text(s && s.heading, 120);
    if (!heading) return null;
    var box = el('section', 'guide-section');
    if (slug(s.id)) box.id = 'guide-' + seasonId + '-' + slug(s.id);
    box.append(el('h3', 'guide-heading', heading));
    if (text(s.intro)) box.append(el('p', 'guide-intro', text(s.intro)));

    var stats = arr(s.stats).filter(function (x) { return text(x && x.value, 24); });
    if (stats.length) {
      var statGrid = el('div', 'guide-stats');
      stats.forEach(function (x) {
        var card = el('div', 'guide-stat');
        card.append(el('span', 'guide-stat-value', text(x.value, 24)), el('span', 'guide-stat-label', text(x.label, 160)));
        statGrid.append(card);
      });
      box.append(statGrid);
    }
    var flow = arr(s.flow).map(function (f) { return text(f, 40); }).filter(Boolean);
    if (flow.length) {
      if (text(s.flowLabel, 40)) box.append(el('p', 'guide-label', text(s.flowLabel, 40)));
      var chain = el('ol', 'guide-flow');
      flow.forEach(function (f) { chain.append(el('li', null, f)); });
      box.append(chain);
    }
    var list = arr(s.list).map(function (item) { return line('li', item); }).filter(Boolean);
    if (list.length) {
      var ul = el('ul', 'guide-list');
      list.forEach(function (li) { ul.append(li); });
      box.append(ul);
    }
    var steps = arr(s.steps).filter(function (x) { return text(x && x.title, 120); });
    if (steps.length) {
      if (text(s.stepsLabel, 40)) box.append(el('p', 'guide-label', text(s.stepsLabel, 40)));
      var ol = el('ol', 'guide-steps');
      steps.forEach(function (x, i) {
        var li = el('li', 'guide-step'), copy = el('div', 'guide-step-copy'), title = el('p', 'guide-step-title', text(x.title, 120));
        li.append(el('span', 'guide-step-num', String(i + 1)));
        if (text(x.tag, 30)) title.append(el('span', 'guide-tag', text(x.tag, 30)));
        copy.append(title);
        if (text(x.text)) copy.append(el('p', 'guide-step-text', text(x.text)));
        li.append(copy);
        ol.append(li);
      });
      box.append(ol);
    }
    var cards = arr(s.cards).filter(function (c) { return text(c && c.title, 80); });
    if (cards.length) {
      var grid = el('div', 'guide-cards');
      cards.forEach(function (c) {
        var card = el('article', 'guide-card' + (c.tone === 'warn' ? ' is-warn' : ''));
        var title = el('h4', 'guide-card-title', text(c.title, 80));
        if (text(c.tag, 30)) title.append(el('span', 'guide-tag', text(c.tag, 30)));
        var lines = el('ul', 'guide-list');
        arr(c.lines).forEach(function (item) { var li = line('li', item); if (li) lines.append(li); });
        card.append(title, lines);
        grid.append(card);
      });
      box.append(grid);
    }
    var columns = arr(s.table && s.table.columns).map(function (c) { return text(c, 40); });
    if (columns.length) {
      var wrap = el('div', 'guide-table-wrap'), t = el('table', 'guide-table'), head = el('tr'), body = el('tbody');
      columns.forEach(function (c) { head.append(el('th', null, c)); });
      t.append(el('thead')); t.tHead.append(head);
      var rows = arr(s.table.rows);
      rows.forEach(function (row, r) {
        var tr = el('tr', s.table.highlightLast && r === rows.length - 1 ? 'is-key' : null);
        columns.forEach(function (c, i) { tr.append(el(i ? 'td' : 'th', null, text(arr(row)[i], 160))); });
        body.append(tr);
      });
      t.append(body); wrap.append(t); box.append(wrap);
    }
    // Event times: Apocalypse Time is UTC-2; each is also shown in the reader's own time zone.
    var times = arr(s.times).filter(function (x) { return text(x && x.label, 80) && /^([01]\d|2[0-3]):[0-5]\d$/.test(x.at || ''); });
    if (times.length) {
      var tw = el('div', 'guide-table-wrap'), tt = el('table', 'guide-table'), hr = el('tr'), tb = el('tbody'), zone = '';
      try { zone = new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' }).formatToParts(new Date()).filter(function (p) { return p.type === 'timeZoneName'; })[0].value; } catch (e) { zone = ''; }
      ['Event', 'Apocalypse Time', 'Your time' + (zone ? ' (' + zone + ')' : '')].forEach(function (c) { hr.append(el('th', null, c)); });
      tt.append(el('thead')); tt.tHead.append(hr);
      var atNow = new Date(Date.now() - 2 * 3600000);
      times.forEach(function (x) {
        var hm = x.at.split(':').map(Number);
        var when = new Date(Date.UTC(atNow.getUTCFullYear(), atNow.getUTCMonth(), atNow.getUTCDate(), hm[0] + 2, hm[1]));
        var local = when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
        var shift = (Date.UTC(when.getFullYear(), when.getMonth(), when.getDate()) - Date.UTC(atNow.getUTCFullYear(), atNow.getUTCMonth(), atNow.getUTCDate())) / 86400000;
        if (shift > 0) local += ' (next day)'; else if (shift < 0) local += ' (day before)';
        var tr = el('tr');
        tr.append(el('th', null, text(x.label, 80)), el('td', null, x.at + ' AT'), el('td', 'guide-local', local));
        tb.append(tr);
      });
      tt.append(tb); tw.append(tt); box.append(tw);
    }
    var note = line('p', s.note);
    if (note) { note.className = 'guide-note'; box.append(note); }
    return box;
  }

  // A battle graphic: the image (tap to open full size and zoom) and its full text walkthrough.
  function graphic(g, seasonId) {
    var src = fileSrc(g && g.src), heading = text(g && g.heading, 120);
    if (!src || !heading || !/\.(png|jpe?g|webp)$/i.test(src)) return null;
    var box = el('section', 'guide-section guide-graphic');
    if (slug(g.id)) box.id = slug(g.id);
    box.append(el('h3', 'guide-heading', heading));
    box.append(el('p', 'guide-intro', 'Tap the graphic to open it full size and zoom, or read the walkthrough below it.'));
    var link = el('a', 'guide-graphic-image'), img = el('img');
    link.href = src; link.target = '_blank'; link.rel = 'noopener';
    link.setAttribute('aria-label', 'Open the ' + heading + ' graphic full size');
    img.src = src; img.alt = text(g.alt, 400) || heading; img.loading = 'lazy'; img.decoding = 'async';
    link.append(img); box.append(link);
    var details = el('details', 'guide-graphic-text');
    details.append(el('summary', null, 'Read the walkthrough'));
    arr(g.sections).forEach(function (s) { var node = section(s, seasonId); if (node) details.append(node); });
    box.append(details);
    return box;
  }

  function sources(season) {
    var list = arr(season.sources).map(function (s) { return { name: text(s && s.label, 80), url: httpsUrl(s && s.url) }; })
      .filter(function (s) { return s.name && s.url; });
    if (!list.length) return null;
    var foot = el('p', 'small muted guide-sources', 'Sources: ');
    list.forEach(function (s, i) {
      var a = el('a', null, s.name);
      a.href = s.url; a.target = '_blank'; a.rel = 'noopener';
      foot.append(a);
      if (i < list.length - 1) foot.append(' · ');
    });
    return foot;
  }

  // Does a season have anything to show? Seasons listed only by name (no content yet) are skipped.
  function hasContent(season) {
    return !!(season && ((season.book && arr(season.book.pages).length) || (season.graphic && fileSrc(season.graphic.src)) ||
      arr(season.sections).some(function (s) { return text(s && s.heading, 120); })));
  }

  root.POWGuides = { section: section, graphic: graphic, sources: sources, hasContent: hasContent, fileSrc: fileSrc };
})(typeof window !== 'undefined' ? window : globalThis);
