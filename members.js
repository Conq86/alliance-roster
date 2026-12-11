(function () {
  'use strict';
  // Live Roster hub (?view=members). Reads data/roster/latest.json and status.json, which the
  // collector (collector/README.md) writes from the game once a day, through the shared player
  // directory (directory.js), which also links each member to their character and badge by player
  // ID. Every value from the files is put on the page as text, never as HTML. Nothing is fetched
  // until the tab is opened (or another view needs the directory).
  //
  // Online status is never shown: the game's member list marked every member "online" with no
  // offline time, so it says nothing reliable about activity. Old files' online/lastOfflineAt
  // values are ignored too.
  var $ = function (id) { return document.getElementById(id); };
  var hub = $('membersHub');
  var statusLine = $('rosterStatus');
  var summary = $('rosterSummary');
  var changesBox = $('rosterChanges');
  var search = $('rosterSearch');
  var sortBar = $('rosterSort');
  var tableWrap = $('rosterTableWrap');
  var activityNote = $('rosterActivity');
  var Dir = window.AllianceDirectory;
  var loaded = false, loading = false;
  var snapshot = null, directory = null, sortKey = 'power', focusUid = null;
  var number = new Intl.NumberFormat('en-US');
  var compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
  var when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function date(iso) {
    if (typeof iso !== 'string') return null;
    var d = new Date(iso);
    return isNaN(d.getTime()) ? null : d;
  }
  function ago(d) {
    var hours = (Date.now() - d.getTime()) / 36e5;
    if (hours < 1) return 'under an hour ago';
    if (hours < 48) return Math.round(hours) + ' hours ago';
    return Math.round(hours / 24) + ' days ago';
  }
  function rankLabel(r) { return isNum(r) && r >= 1 && r <= 5 ? 'R' + r : (isNum(r) ? String(r) : ''); }
  function nameOf(m) { return typeof m.name === 'string' && m.name ? m.name : '(no name)'; }

  // Columns appear only when at least one member has that value, so the table never shows
  // a column of blanks for data the game did not send.
  var COLUMNS = [
    { key: 'rank', label: 'Rank', value: function (m) { return m.allianceRank; }, text: rankLabel },
    { key: 'power', label: 'Power', value: function (m) { return m.power; }, text: function (v) { return compact.format(v); }, title: function (v) { return number.format(v); }, num: true },
    { key: 'kills', label: 'Kills', value: function (m) { return m.kills; }, text: function (v) { return compact.format(v); }, title: function (v) { return number.format(v); }, num: true },
    { key: 'hq', label: 'HQ', value: function (m) { return m.hq; }, text: String, num: true },
  ];
  var SORTS = [
    { key: 'power', label: 'Power', cmp: function (a, b) { return (b.power || 0) - (a.power || 0); } },
    { key: 'rank', label: 'Rank', cmp: function (a, b) { return (b.allianceRank || 0) - (a.allianceRank || 0) || (b.power || 0) - (a.power || 0); } },
    { key: 'name', label: 'Name', cmp: function (a, b) { return nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: 'base' }); } },
  ];

  function validMembers(data) {
    if (!data || !Array.isArray(data.members)) return null;
    return data.members.filter(function (m) { return m && typeof m.uid === 'string' && /^\d+$/.test(m.uid); });
  }

  function showStatus(text, isError) {
    statusLine.hidden = !text;
    statusLine.textContent = text || '';
    statusLine.classList.toggle('media-error', !!isError);
  }

  function renderSummary(data, status) {
    summary.replaceChildren();
    var members = validMembers(data);
    var collected = date(data.collectedAt);
    var items = [
      [String(members.length), 'members'],
      [collected ? ago(collected) : 'unknown', 'last read from the game'],
      [data.validation && data.validation.completeness === 'verified' ? 'Confirmed' : 'Not confirmed', 'member count'],
    ];
    if (data.alliance && isNum(data.alliance.power)) items.splice(1, 0, [compact.format(data.alliance.power), 'alliance power']);
    items.forEach(function (item) {
      var box = el('div', 'roster-stat');
      box.append(el('span', 'roster-stat-value', item[0]), el('span', 'roster-stat-label', item[1]));
      summary.append(box);
    });
    var note = collected ? 'Read from the game ' + when.format(collected) + '. That is when the list was read, not when anyone last logged in.' : '';
    var last = status && date(status.lastAttemptAt);
    if (status && status.result === 'failed' && last && (!collected || last > collected)) {
      note += ' The newest check (' + when.format(last) + ') did not finish, so this is the last good list.';
    }
    showStatus(note, false);
  }

  function renderChanges(data) {
    changesBox.replaceChildren();
    var ch = data.changes;
    if (!ch || !ch.since) { changesBox.hidden = true; return; }
    var parts = [];
    function names(list) { return (list || []).map(function (x) { return x && x.name ? x.name : '?'; }); }
    var joined = names(ch.joined), left = names(ch.left);
    var renamed = (ch.renamed || []).map(function (x) { return (x.from || '?') + ' → ' + (x.to || '?'); });
    if (joined.length) parts.push(['Joined', joined]);
    if (left.length) parts.push(['Left', left]);
    if (renamed.length) parts.push(['Renamed', renamed]);
    var since = date(ch.since);
    changesBox.append(el('p', 'roster-changes-head', parts.length
      ? 'Since ' + (since ? when.format(since) : 'the last check') + ':'
      : 'No one joined or left since ' + (since ? when.format(since) : 'the last check') + '.'));
    parts.forEach(function (p) {
      var line = el('p', 'roster-change');
      line.append(el('strong', null, p[0] + ': '), document.createTextNode(p[1].join(', ')));
      changesBox.append(line);
    });
    changesBox.hidden = false;
  }

  function renderSort() {
    sortBar.replaceChildren();
    SORTS.forEach(function (s) {
      var b = el('button', 'media-chip', s.label);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(s.key === sortKey));
      b.addEventListener('click', function () { sortKey = s.key; renderSort(); renderTable(); });
      sortBar.append(b);
    });
  }

  function person(m) { return directory && directory.libraryState === 'full' ? directory.byUid[m.uid] || null : null; }
  function nav(text, view, p, cls, label) {
    var a = el('a', cls, text);
    a.href = Dir.href(view, p);
    if (label) a.setAttribute('aria-label', label);
    a.addEventListener('click', function (event) {
      if (!window.AllianceNav || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      window.AllianceNav.open(view, { player: p.uid });
    });
    return a;
  }
  // Small badge before the name. Members without one get an empty slot of the same size, so
  // names line up; a badge that fails to load is swapped for that slot (no broken image).
  function badgeSlot(m, p) {
    if (!p || !p.badge) return el('span', 'roster-badge is-empty');
    var a = nav('', 'badges', p, 'roster-badge', 'Open ' + nameOf(m) + '\u2019s badge');
    var img = el('img');
    img.alt = ''; img.width = 28; img.height = 28; img.loading = 'lazy'; img.decoding = 'async';
    img.addEventListener('error', function () { a.replaceWith(el('span', 'roster-badge is-empty')); });
    img.src = p.badge.src;
    a.append(img);
    return a;
  }
  function artCell(p) {
    var td = el('td', 'roster-art');
    if (!p) return td;
    td.append(p.character ? nav('Character', 'characters', p, 'roster-art-link') : el('span', 'roster-art-missing', 'No character'));
    td.append(p.badge ? nav('Badge', 'badges', p, 'roster-art-link') : el('span', 'roster-art-missing', 'No badge'));
    return td;
  }

  function renderTable() {
    tableWrap.replaceChildren();
    var members = validMembers(snapshot) || [];
    var cols = COLUMNS.filter(function (c) {
      return members.some(function (m) { var v = c.value(m); return v !== null && v !== undefined && v !== ''; });
    });
    var q = search.value.trim().toLowerCase();
    var sort = SORTS.filter(function (s) { return s.key === sortKey; })[0] || SORTS[0];
    var nq = Dir.normalizeName(search.value);
    var rows = members.slice().sort(sort.cmp).filter(function (m) {
      if (!q) return true;
      var p = person(m);
      return nameOf(m).toLowerCase().indexOf(q) >= 0 || Dir.normalizeName(nameOf(m)).indexOf(nq) >= 0 || !!(p && p.search.indexOf(nq) >= 0);
    });
    var withArt = !!(directory && directory.libraryState === 'full');
    if (!rows.length) {
      tableWrap.append(el('p', 'no-match', q ? 'No member matches "' + search.value.trim() + '".' : 'The roster is empty.'));
      return;
    }
    var table = el('table', 'roster-table');
    var head = el('tr');
    head.append(el('th', 'roster-pos', '#'), el('th', null, 'Member'));
    cols.forEach(function (c) { head.append(el('th', c.num ? 'num' : null, c.label)); });
    if (withArt) head.append(el('th', 'roster-art', 'Artwork'));
    var thead = el('thead'); thead.append(head);
    var tbody = el('tbody');
    rows.forEach(function (m, i) {
      var tr = el('tr');
      var p = person(m);
      if (m.uid === focusUid) tr.className = 'is-focus';
      var nameCell = el('td', 'roster-name');
      var who = el('span', 'roster-who');
      if (withArt) who.append(badgeSlot(m, p));
      who.append(el('span', null, nameOf(m)));
      nameCell.append(who);
      if (m.migrated && isNum(m.homeServer)) nameCell.append(el('span', 'roster-tag', 'from ' + m.homeServer));
      tr.append(el('td', 'roster-pos', i + 1), nameCell);
      cols.forEach(function (c) {
        var v = c.value(m);
        var has = v !== null && v !== undefined && v !== '';
        var td = el('td', c.num ? 'num' : null, has ? c.text(v) : '');
        if (has && c.title) td.title = c.title(v);
        tr.append(td);
      });
      if (withArt) tr.append(artCell(p));
      tbody.append(tr);
    });
    table.append(thead, tbody);
    tableWrap.append(table);
  }

  function scrollToFocus() {
    if (!focusUid || hub.hidden) return;
    var row = tableWrap.querySelector('tr.is-focus');
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (row) row.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
  }

  function load() {
    if (loaded || loading) return;
    loading = true;
    showStatus('Loading the roster…', false);
    Promise.all([Dir.raw(), Dir.get()]).then(function (res) {
      loading = false;
      var latest = res[0].roster;
      directory = res[1];
      if (latest.status !== 404 && !latest.data) throw new Error('roster unavailable (HTTP ' + latest.status + ')');
      var data = latest.data;
      if (!data) {
        showStatus('The live roster has not been published yet. It appears here after the first daily read from the game.', false);
        loaded = true;
        return;
      }
      if (!validMembers(data)) throw new Error('unreadable roster file');
      snapshot = data;
      loaded = true;
      renderSummary(data, res[0].status.data);
      renderChanges(data);
      renderSort();
      renderTable();
      search.hidden = sortBar.hidden = false;
      activityNote.hidden = false;
      scrollToFocus();
    }).catch(function (err) {
      loading = false;
      console.warn('Live roster:', err);
      showStatus('The roster could not be loaded. Refresh the page to try again.', true);
    });
  }

  search.addEventListener('input', function () { if (snapshot) renderTable(); });

  window.AllianceMembers = {
    // Highlight one member's row (by player ID) and scroll to it; used by links from the galleries.
    focus: function (uid) {
      focusUid = typeof uid === 'string' && /^\d+$/.test(uid) ? uid : null;
      if (!snapshot) return;
      search.value = '';
      renderTable();
      scrollToFocus();
    },
    focused: function () { return focusUid; },
    show: function () {
      hub.hidden = false;
      $('gallerySubtitle').textContent = 'LIVE ROSTER';
      $('galleryArtNote').textContent = 'Member list read from Last Z once a day';
      document.title = 'Live Roster | POW 713';
      load();
    },
    hide: function () { hub.hidden = true; focusUid = null; }
  };
})();
