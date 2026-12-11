(function () {
  'use strict';
  // Live Roster hub (?view=members). Reads data/roster/latest.json and status.json, which the
  // collector (collector/README.md) writes from the game once a day. Every value from the files is
  // put on the page as text, never as HTML. Nothing is fetched until the tab is opened.
  var $ = function (id) { return document.getElementById(id); };
  var hub = $('membersHub');
  var statusLine = $('rosterStatus');
  var summary = $('rosterSummary');
  var changesBox = $('rosterChanges');
  var search = $('rosterSearch');
  var sortBar = $('rosterSort');
  var tableWrap = $('rosterTableWrap');
  var loaded = false, loading = false;
  var snapshot = null, sortKey = 'power';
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
    { key: 'offline', label: 'Last offline', value: function (m) { return m.online ? 'online' : m.lastOfflineAt; },
      text: function (v) { if (v === 'online') return 'Online'; var d = date(v); return d ? ago(d) : ''; },
      title: function (v) { var d = date(v); return d ? when.format(d) : ''; } },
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

  function renderTable() {
    tableWrap.replaceChildren();
    var members = validMembers(snapshot) || [];
    var cols = COLUMNS.filter(function (c) {
      return members.some(function (m) { var v = c.value(m); return v !== null && v !== undefined && v !== ''; });
    });
    var q = search.value.trim().toLowerCase();
    var sort = SORTS.filter(function (s) { return s.key === sortKey; })[0] || SORTS[0];
    var rows = members.slice().sort(sort.cmp).filter(function (m) { return !q || nameOf(m).toLowerCase().indexOf(q) >= 0; });
    if (!rows.length) {
      tableWrap.append(el('p', 'no-match', q ? 'No member matches "' + search.value.trim() + '".' : 'The roster is empty.'));
      return;
    }
    var table = el('table', 'roster-table');
    var head = el('tr');
    head.append(el('th', 'roster-pos', '#'), el('th', null, 'Member'));
    cols.forEach(function (c) { head.append(el('th', c.num ? 'num' : null, c.label)); });
    var thead = el('thead'); thead.append(head);
    var tbody = el('tbody');
    rows.forEach(function (m, i) {
      var tr = el('tr');
      var nameCell = el('td', 'roster-name');
      nameCell.append(el('span', null, nameOf(m)));
      if (m.migrated && isNum(m.homeServer)) nameCell.append(el('span', 'roster-tag', 'from ' + m.homeServer));
      tr.append(el('td', 'roster-pos', i + 1), nameCell);
      cols.forEach(function (c) {
        var v = c.value(m);
        var has = v !== null && v !== undefined && v !== '';
        var td = el('td', c.num ? 'num' : null, has ? c.text(v) : '');
        if (has && c.title) td.title = c.title(v);
        tr.append(td);
      });
      tbody.append(tr);
    });
    table.append(thead, tbody);
    tableWrap.append(table);
  }

  function load() {
    if (loaded || loading) return;
    loading = true;
    showStatus('Loading the roster…', false);
    var bust = '?t=' + Math.floor(Date.now() / 60000);
    var latest = fetch('data/roster/latest.json' + bust, { cache: 'no-cache' }).then(function (r) {
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
    var status = fetch('data/roster/status.json' + bust, { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
    Promise.all([latest, status]).then(function (res) {
      loading = false;
      var data = res[0];
      if (!data) {
        showStatus('The live roster has not been published yet. It appears here after the first daily read from the game.', false);
        loaded = true;
        return;
      }
      if (!validMembers(data)) throw new Error('unreadable roster file');
      snapshot = data;
      loaded = true;
      renderSummary(data, res[1]);
      renderChanges(data);
      renderSort();
      renderTable();
      search.hidden = sortBar.hidden = false;
    }).catch(function (err) {
      loading = false;
      console.warn('Live roster:', err);
      showStatus('The roster could not be loaded. Refresh the page to try again.', true);
    });
  }

  search.addEventListener('input', function () { if (snapshot) renderTable(); });

  window.AllianceMembers = {
    show: function () {
      hub.hidden = false;
      $('gallerySubtitle').textContent = 'LIVE ROSTER';
      $('galleryArtNote').textContent = 'Member list read from Last Z once a day';
      document.title = 'Live Roster | POW 713';
      load();
    },
    hide: function () { hub.hidden = true; }
  };
})();
