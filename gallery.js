(function () {
  'use strict';
  var deck = document.querySelector('.deck');
  var stage = document.querySelector('.stage');
  var list = document.getElementById('memberList');
  var search = document.getElementById('memberSearch');
  var noMatch = document.getElementById('noMatch');
  var resumeBtn = document.getElementById('resumeBtn');
  var viewArt = document.getElementById('viewArt');
  var charactersTab = document.getElementById('charactersTab');
  var badgesTab = document.getElementById('badgesTab');
  var mediaTab = document.getElementById('mediaTab');
  var fanArtTab = document.getElementById('fanArtTab');
  var guidesTab = document.getElementById('guidesTab');
  var membersTab = document.getElementById('membersTab');
  var toolsTab = document.getElementById('toolsTab');
  var submitTab = document.getElementById('submitTab');
  var directory = document.querySelector('.directory');
  var hints = document.getElementById('galleryHints');
  var progressBox = document.getElementById('artProgress');
  var artNote = document.getElementById('artNote');
  var filterBar = document.getElementById('galleryFilters');
  var playerCard = document.getElementById('playerCard');
  var emptyNote = document.getElementById('galleryEmpty');
  var Dir = window.AllianceDirectory;
  var media = window.AllianceMedia;
  var fanart = window.AllianceFanArt;
  var guides = window.AllianceGuides;
  var liveRoster = window.AllianceMembers;
  var tools = window.AllianceTools;
  var submit = window.AllianceSubmit;
  // Every non-wheel view is a hub module with show()/hide(). The wheel freezes while one is open.
  var hubs = { media: media, fanart: fanart, guides: guides, members: liveRoster, tools: tools, submit: submit };
  var aliases = {};
  list.querySelectorAll('button').forEach(function (button) {
    aliases[button.textContent.trim()] = button.getAttribute('data-search');
  });
  // Static cards are a fallback if the generated library cannot be fetched.
  var fallbackCards = Array.from(deck.children).map(function (card) {
    var path = card.querySelector('img').getAttribute('data-src');
    return { name: card.querySelector('figcaption').textContent.trim(), file: path.split('/').pop() };
  });
  Dir.setFallback(fallbackCards);
  var dir = Dir.build({ library: null, fallbackCards: fallbackCards });
  var dirReady = false;
  var items = [], current = 0, step = 360;
  var speed = 360 / 110;
  var params = new URLSearchParams(location.search);
  var requested = params.get('view');
  var gallery = requested === 'badges' ? 'badges' : 'characters';
  // view is the visible tab; gallery is the wheel's content, kept while a hub tab is open.
  var view = (requested === 'media' || requested === 'fanart' || requested === 'guides' || requested === 'members' || requested === 'tools' || requested === 'submit') && hubs[requested] ? requested : gallery;
  var wanted = { filter: params.get('filter'), player: params.get('player'), art: params.get('art') };
  var filter = 'library';
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var mode = reduced ? 'hold' : 'spin';
  var focusTarget = 0, activeKey = null, holdPause = false, resumeTimer;
  var generation = 0, queue = [], loading = 0, lastDepthBucket = null;
  var number = new Intl.NumberFormat('en-US');
  var when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  var LABELS = { current: 'Current members', completed: 'Completed', needed: 'Still needed', 'missing-both': 'Missing both',
                 former: 'Former members', unmatched: 'Unmatched art', library: 'All artwork' };

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }
  function norm(angle) {
    angle %= 360;
    return angle > 180 ? angle - 360 : angle < -180 ? angle + 360 : angle;
  }
  function radius() { return innerWidth <= 760 ? 290 : innerWidth <= 1200 ? 700 : 860; }
  function noun() { return gallery === 'badges' ? 'badge' : 'character'; }
  function activeItem() { return items.find(function (entry) { return entry.person.key === activeKey; }); }
  // In-page link to a view; a normal click switches views without reloading, a copied link works too.
  function navLink(text, targetView, person, targetFilter, cls) {
    var a = el('a', cls || 'player-link', text);
    a.href = Dir.href(targetView, person, targetFilter);
    a.addEventListener('click', function (event) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      open(targetView, { player: person && person.uid, art: person && !person.uid ? person.slug : null, filter: targetFilter });
    });
    return a;
  }
  function showOriginal() {
    var item = activeItem();
    viewArt.hidden = !item || item.state !== 'ready';
    if (!viewArt.hidden) {
      viewArt.href = item.src;
      viewArt.textContent = 'View full ' + noun();
    } else viewArt.removeAttribute('href');
    renderPlayer(item ? item.person : null);
  }
  function statusText(p) {
    if (p.status === 'current') {
      var rank = p.member && p.member.allianceRank;
      return 'Current member' + (rank >= 1 && rank <= 5 ? ' · R' + rank : '');
    }
    if (p.status === 'former') return 'Not in the latest member list · artwork kept';
    if (p.status === 'unmatched') return p.registered ? 'Artwork not yet linked to a player' : 'Artwork not yet registered to a player';
    return dir.libraryState === 'saved' ? 'From the saved artwork list' : 'Membership unavailable right now';
  }
  function renderPlayer(p) {
    playerCard.replaceChildren();
    playerCard.hidden = !p;
    if (!p) return;
    var head = el('div', 'player-head');
    head.append(el('strong', 'player-name', p.name), el('span', 'player-status is-' + p.status, statusText(p)));
    playerCard.append(head);
    if (p.renamed) playerCard.append(el('p', 'player-note', 'Artwork registered under the earlier name “' + p.artName + '”.'));
    var links = el('div', 'player-links');
    var other = gallery === 'badges' ? 'characters' : 'badges';
    var otherArt = Dir.artOf(p, other);
    if (otherArt) links.append(navLink(other === 'badges' ? 'See badge' : 'See character', other, p));
    else if (p.status === 'current') links.append(el('span', 'player-missing', other === 'badges' ? 'Badge still needed' : 'Character still needed'));
    if (p.status === 'current' && hubs.members) links.append(navLink('Find on Live Roster', 'members', p));
    if (links.childNodes.length) playerCard.append(links);
  }
  function pump() {
    while (loading < 2 && queue.length) {
      var item = queue.shift();
      if (item.generation !== generation) continue;
      loading++;
      load(item);
    }
  }
  function load(item) {
    var finished = false;
    function finish(ok) {
      if (finished) return;
      finished = true;
      loading--;
      item.img.onload = item.img.onerror = null;
      if (item.generation === generation) {
        item.state = ok ? 'ready' : 'missing';
        item.card.dataset.state = item.state;
        item.card.dataset.message = ok ? '' : (item.guess ? 'NO BADGE YET' : 'ARTWORK UNAVAILABLE');
        showOriginal();
      }
      pump();
    }
    item.img.onload = function () {
      // Reveal only a fully decoded image; never paint an undecoded surface.
      if (item.img.decode) item.img.decode().then(function () { finish(true); }, function () { finish(item.img.naturalWidth > 0); });
      else finish(true);
    };
    item.img.onerror = function () { finish(false); };
    item.img.src = item.src;
  }
  function warm() {
    if (!items.length) return;
    var center = ((Math.round(-current / step) % items.length) + items.length) % items.length;
    // Prioritize the front and its immediate neighbours, at most two decodes at a time.
    [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7].forEach(function (offset) {
      var item = items[(center + offset + items.length) % items.length];
      if (item.state !== 'waiting') return;
      item.state = 'loading';
      queue.push(item);
    });
    pump();
  }
  function render() {
    if (!items.length) return;
    var r = radius();
    var arc = innerWidth <= 760 ? 67 : 89;
    // PR #3's flat stack, hidden rear arc and sparse depth updates, with
    // exact ranks (rounded ranks can put the farther card on top).
    var bucket = Math.floor(norm(current) / (step / 2));
    if (lastDepthBucket !== bucket) {
      items.map(function (item, i) { return { item: item, distance: Math.abs(norm(current + i * step)) }; })
        .sort(function (a, b) { return b.distance - a.distance; })
        .forEach(function (entry, rank) { entry.item.card.style.zIndex = rank + 1; });
      lastDepthBucket = bucket;
    }
    items.forEach(function (item, i) {
      var angle = norm(current + i * step);
      var visible = Math.abs(angle) <= arc;
      if (item.visible !== visible) {
        item.card.style.visibility = visible ? 'visible' : 'hidden';
        item.visible = visible;
      }
      if (!visible) return;
      var rad = angle * Math.PI / 180;
      // Equivalent flat projection of rotateY(angle) translateZ(radius),
      // without 3D GPU surfaces intersecting or being rebuilt every frame.
      item.card.style.transform = 'translateX(' + (Math.sin(rad) * r).toFixed(3) + 'px) scaleX(' + Math.cos(rad).toFixed(6) + ')';
    });
  }
  function applyFilter() {
    var query = Dir.normalizeName(search.value), first = null;
    list.querySelectorAll('button').forEach(function (button) {
      button.hidden = !button.dataset.search.includes(query);
      if (!button.hidden && !first) first = button;
    });
    noMatch.hidden = !!first || !items.length;
    return first;
  }
  function missingMessage(p) {
    if (p.status === 'current') return gallery === 'badges' ? 'BADGE NEEDED' : 'CHARACTER NEEDED';
    return gallery === 'badges' ? 'NO BADGE YET' : 'NO CHARACTER YET';
  }
  function build(next, syncUrl) {
    var oldStep = step;
    var front = items.length ? items[((Math.round(-current / oldStep) % items.length) + items.length) % items.length].person.key : null;
    gallery = next;
    generation++;
    queue = [];
    deck.replaceChildren(); list.replaceChildren();
    if (Dir.filterNames(dir).indexOf(filter) < 0) filter = Dir.defaultFilter(dir);
    var people = Dir.select(dir, gallery, filter);
    step = 360 / Math.max(1, people.length);
    items = people.map(function (person, i) {
      var art = Dir.artOf(person, gallery);
      var src = art ? art.src : (gallery === 'badges' && person.badgeGuess) || null;
      var card = document.createElement('figure'); card.className = 'card';
      var img = document.createElement('img'); img.decoding = 'async';
      img.alt = (gallery === 'badges' ? 'Badge for ' : 'Character for ') + person.name;
      var caption = document.createElement('figcaption'); caption.textContent = person.name;
      card.append(img, caption); deck.append(card);
      card.dataset.state = src ? 'loading' : 'missing';
      card.dataset.message = src ? 'LOADING ARTWORK' : missingMessage(person);
      if (!src) card.classList.add('is-needed');
      var item = { person: person, card: card, img: img, src: src, guess: !art && !!src, state: src ? 'waiting' : 'missing', generation: generation };
      card.addEventListener('click', function () { goTo(i); });
      return item;
    });
    items.map(function (item, i) { return {item: item, i: i}; })
      .sort(function (a, b) { return a.item.person.name.localeCompare(b.item.person.name, undefined, { sensitivity: 'base' }); })
      .forEach(function (entry) {
        var p = entry.item.person;
        var button = document.createElement('button'); button.type = 'button'; button.dataset.i = entry.i;
        button.textContent = p.name;
        if (!entry.item.src) button.classList.add('is-needed');
        button.dataset.search = p.search + ' ' + (aliases[p.name] || aliases[p.artName] || '');
        list.append(button); entry.item.button = button;
      });
    if (oldStep !== step || !items.some(function (item) { return item.person.key === front; })) {
      var index = items.findIndex(function (item) { return item.person.key === (activeKey || front); });
      current = index >= 0 ? -index * step : 0;
      focusTarget = current;
    }
    var active = activeItem();
    if (active) { active.card.classList.add('active'); active.button.classList.add('active'); }
    else activeKey = null;
    lastDepthBucket = null;
    emptyNote.hidden = !!items.length;
    deck.hidden = !items.length;
    if (!items.length) emptyNote.textContent = emptyText();
    chrome(); applyFilter(); showOriginal();
    if (!hubs[view]) { warm(); render(); }
    if (syncUrl) setUrl();
  }
  function emptyText() {
    var what = gallery === 'badges' ? 'badges' : 'characters';
    if (filter === 'needed') return 'Every current member has ' + (gallery === 'badges' ? 'a badge' : 'a character') + '.';
    if (filter === 'missing-both') return 'No current member is missing both a character and a badge.';
    if (filter === 'former') return 'No former members’ ' + what + ' are on file.';
    if (filter === 'unmatched') return 'All ' + what + ' are linked to a player.';
    if (filter === 'current' && dir.counts && !dir.counts.members) return 'The latest member list has no members.';
    return 'Nothing to show here yet.';
  }
  function stat(value, label, sub, action, bar) {
    var box = el(action ? 'button' : 'div', 'art-stat' + (action ? ' is-action' : ''));
    if (action) { box.type = 'button'; box.addEventListener('click', action); }
    box.append(el('span', 'art-stat-value', value), el('span', 'art-stat-label', label));
    if (bar !== undefined && bar !== null) {
      var track = el('span', 'art-bar'); var fill = el('span', 'art-bar-fill');
      fill.style.width = Math.max(0, Math.min(100, bar)) + '%';
      track.append(fill); box.append(track);
    }
    if (sub) box.append(el('span', 'art-stat-sub', sub));
    return box;
  }
  function renderProgress() {
    progressBox.replaceChildren();
    var c = dir.counts;
    var note = '';
    if (!dirReady) note = '';
    else if (dir.libraryState === 'saved') note = 'Showing the saved artwork list. Live membership and progress could not be loaded; refresh to try again.';
    else if (dir.membership === 'unavailable') note = 'Live membership could not be loaded, so this is the full artwork library and progress totals are hidden. Refresh to try again.';
    else if (dir.membership === 'stale') note = 'Membership as of ' + (dir.collectedAt ? when.format(dir.collectedAt) : 'an earlier check') + (dir.staleReason === 'failed' ? ' (the newest check did not finish)' : '') + '. Totals may be out of date.';
    else if (dir.collectedAt) note = 'Membership from the game, ' + when.format(dir.collectedAt) + '.';
    artNote.hidden = !note;
    artNote.textContent = note;
    artNote.classList.toggle('is-warn', dir.membership !== 'live' && dirReady);
    progressBox.hidden = !c;
    if (!c) return;
    function pctText(p) { return p === null ? '—' : p + '%'; }
    progressBox.append(
      stat(number.format(c.members), 'current members', null, function () { open(gallery, { filter: 'current' }); }),
      stat(pctText(c.characterPct), 'characters', number.format(c.characters) + ' done · ' + number.format(c.needCharacters) + ' needed',
        function () { open('characters', { filter: 'needed' }); }, c.characterPct),
      stat(pctText(c.badgePct), 'badges', number.format(c.badges) + ' done · ' + number.format(c.needBadges) + ' needed',
        function () { open('badges', { filter: 'needed' }); }, c.badgePct),
      stat(number.format(c.both), 'have both', null, null),
      stat(number.format(c.neither), 'missing both', null, function () { open(gallery, { filter: 'missing-both' }); })
    );
  }
  function renderFilters() {
    filterBar.replaceChildren();
    var names = Dir.filterNames(dir);
    filterBar.hidden = names.length < 2;
    if (filterBar.hidden) return;
    names.forEach(function (name) {
      var count = Dir.select(dir, gallery, name).length;
      // Optional lists stay out of the way until they have something in them or are chosen.
      if ((name === 'missing-both' || name === 'former' || name === 'unmatched') && !count && filter !== name) return;
      var b = el('button', 'media-chip');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(name === filter));
      b.append(document.createTextNode(LABELS[name] + ' '), el('span', 'media-chip-count', number.format(count)));
      b.addEventListener('click', function () { if (name !== filter) { filter = name; activeKey = null; mode = reduced ? 'hold' : 'spin'; resumeBtn.hidden = true; build(gallery, true); } });
      filterBar.append(b);
    });
  }
  function chrome() {
    charactersTab.setAttribute('aria-pressed', String(view === 'characters'));
    badgesTab.setAttribute('aria-pressed', String(view === 'badges'));
    mediaTab.setAttribute('aria-pressed', String(view === 'media'));
    fanArtTab.setAttribute('aria-pressed', String(view === 'fanart'));
    guidesTab.setAttribute('aria-pressed', String(view === 'guides'));
    membersTab.setAttribute('aria-pressed', String(view === 'members'));
    toolsTab.setAttribute('aria-pressed', String(view === 'tools'));
    submitTab.setAttribute('aria-pressed', String(view === 'submit'));
    stage.hidden = directory.hidden = hints.hidden = !!hubs[view];
    if (hubs[view]) return; // the hub module owns the header and footer note while its tab is open
    document.getElementById('gallerySubtitle').textContent = (gallery === 'badges' ? 'MEMBER BADGES · ' : 'MEMBER SHOWCASE · ') + items.length + ' ' + (LABELS[filter] || 'shown').toUpperCase();
    document.getElementById('directoryHeading').textContent = gallery === 'badges' ? 'BADGE DIRECTORY' : 'MEMBER DIRECTORY';
    document.getElementById('galleryArtNote').textContent = (gallery === 'badges' ? 'Member-created badge artwork' : 'Art set in the alliance house style') + (dirReady && dir.libraryState === 'saved' ? ' · Saved artwork list (refresh to retry updates)' : '');
    document.title = gallery === 'badges' ? 'Alliance Badges | POW 713' : 'POW 713';
    renderProgress(); renderFilters();
  }
  function setUrl() {
    var url = new URL(location.href);
    ['view', 'filter', 'player', 'art'].forEach(function (k) { url.searchParams.delete(k); });
    if (view !== 'characters') url.searchParams.set('view', view);
    if (!hubs[view]) {
      if (dirReady && filter !== Dir.defaultFilter(dir)) url.searchParams.set('filter', filter);
      var item = activeItem();
      if (item && item.person.uid) url.searchParams.set('player', item.person.uid);
      else if (item && item.person.slug) url.searchParams.set('art', item.person.slug);
    } else if (view === 'members' && liveRoster && liveRoster.focused && liveRoster.focused()) {
      url.searchParams.set('player', liveRoster.focused());
    }
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
  function setView(next) {
    if (next === view) return;
    var leavingHub = hubs[view];
    view = next;
    if (hubs[next]) {
      // Freeze the wheel where it is; its focus and rotation resume on return.
      clearTimeout(resumeTimer); holdPause = false;
      if (leavingHub) leavingHub.hide();
      chrome(); hubs[next].show();
    } else {
      if (leavingHub) leavingHub.hide();
      if (next !== gallery) build(next, false);
      else { chrome(); lastDepthBucket = null; warm(); render(); }
      if (leavingHub && mode === 'focus') resumeTimer = setTimeout(resume, 25000);
    }
    setUrl();
  }
  // Open a view, optionally at one person (player ID or artwork slug) and with a filter.
  function open(next, ref) {
    ref = ref || {};
    if (hubs[next]) {
      setView(next);
      if (ref.player && hubs[next].focus) hubs[next].focus(ref.player); // scrolls to the row itself
      else window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
      setUrl();
      return;
    }
    var person = Dir.find(dir, ref);
    var nextFilter = ref.filter && Dir.filterNames(dir).indexOf(ref.filter) >= 0 ? ref.filter : filter;
    if (person) nextFilter = Dir.naturalFilter(dir, person, next, nextFilter) || nextFilter;
    var changed = nextFilter !== filter || next !== gallery;
    if (!changed && !person) {
      setView(next);
      if (ref.scroll !== false) stage.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
      return;
    }
    filter = nextFilter;
    if (person) activeKey = person.key;
    else if (changed) { activeKey = null; mode = reduced ? 'hold' : 'spin'; resumeBtn.hidden = true; }
    var leavingHub = hubs[view];
    if (leavingHub) leavingHub.hide();
    view = next;
    build(next, false);
    if (person) {
      var index = items.findIndex(function (item) { return item.person.key === person.key; });
      if (index >= 0) goTo(index);
    }
    setUrl();
    if (ref.scroll !== false) stage.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  }
  function goTo(i) {
    var item = items[i];
    if (!item) return;
    items.forEach(function (entry) { entry.card.classList.remove('active'); entry.button.classList.remove('active'); });
    activeKey = item.person.key;
    item.card.classList.add('active'); item.button.classList.add('active');
    focusTarget = current + norm(norm(-i * step) - norm(current));
    // Reduced motion: put the chosen card in front at once instead of animating there.
    if (reduced) { current = focusTarget; lastDepthBucket = null; if (!hubs[view]) { warm(); render(); } }
    mode = 'focus'; resumeBtn.hidden = false; showOriginal();
    clearTimeout(resumeTimer); resumeTimer = setTimeout(resume, 25000);
    setUrl();
  }
  function resume() {
    clearTimeout(resumeTimer); mode = reduced ? 'hold' : 'spin'; activeKey = null;
    items.forEach(function (item) { item.card.classList.remove('active'); item.button.classList.remove('active'); });
    resumeBtn.hidden = true; showOriginal();
    if (!hubs[view]) setUrl();
  }
  var last = null, lastPaint = -Infinity;
  function tick(ts) {
    if (last === null) last = ts;
    var dt = Math.min(0.05, (ts - last) / 1000); last = ts;
    var showing = !hubs[view] && !document.hidden;
    if (showing) {
      // Hovering or touching the wheel pauses only the automatic spin; a chosen card is always
      // brought to the front (e.g. after following a badge link while the mouse is over the wheel).
      if (mode === 'spin') { if (!holdPause) current -= speed * dt; }
      else if (mode === 'focus') {
        var delta = focusTarget - current;
        current += delta * Math.min(1, dt * 2.4);
        if (Math.abs(delta) < 0.05) current = focusTarget;
      }
    }
    if (showing && ts - lastPaint >= (innerWidth <= 760 ? 32 : 16)) {
      warm(); render(); lastPaint = ts;
    }
    requestAnimationFrame(tick);
  }
  stage.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') holdPause = true; });
  stage.addEventListener('pointerleave', function () { holdPause = false; });
  stage.addEventListener('pointerdown', function () { holdPause = true; });
  window.addEventListener('pointerup', function () { holdPause = false; });
  window.addEventListener('pointercancel', function () { holdPause = false; });
  window.addEventListener('blur', function () { holdPause = false; });
  list.addEventListener('click', function (event) {
    var button = event.target.closest('button[data-i]');
    if (button) goTo(Number(button.dataset.i));
  });
  resumeBtn.addEventListener('click', resume);
  search.addEventListener('input', applyFilter);
  search.addEventListener('keydown', function (event) { if (event.key === 'Enter') { var first = applyFilter(); if (first) first.click(); } });
  charactersTab.addEventListener('click', function () { setView('characters'); });
  badgesTab.addEventListener('click', function () { setView('badges'); });
  if (media) mediaTab.addEventListener('click', function () { setView('media'); });
  else mediaTab.hidden = true;
  if (fanart) fanArtTab.addEventListener('click', function () { setView('fanart'); });
  else fanArtTab.hidden = true;
  if (guides) guidesTab.addEventListener('click', function () { setView('guides'); });
  else guidesTab.hidden = true;
  if (liveRoster) membersTab.addEventListener('click', function () { setView('members'); });
  else membersTab.hidden = true;
  if (tools) toolsTab.addEventListener('click', function () { setView('tools'); });
  else toolsTab.hidden = true;
  if (submit) submitTab.addEventListener('click', function () { setView('submit'); });
  else submitTab.hidden = true;
  // Other modules (the Live Roster's badges) open a person in a view through this.
  window.AllianceNav = { open: open, href: function (v, p, f) { return Dir.href(v, p, f); } };
  build(gallery, false);
  if (hubs[view]) {
    hubs[view].show();
    if (view === 'members' && wanted.player && liveRoster.focus) liveRoster.focus(wanted.player);
  }
  requestAnimationFrame(tick);
  Dir.get().then(function (built) {
    dir = built;
    dirReady = true;
    filter = Dir.filterNames(dir).indexOf(wanted.filter) >= 0 ? wanted.filter : Dir.defaultFilter(dir);
    var person = Dir.find(dir, wanted);
    if (person && !hubs[view]) {
      filter = Dir.naturalFilter(dir, person, gallery, filter) || filter;
      activeKey = person.key;
    }
    build(gallery, false);
    if (person && !hubs[view]) {
      var index = items.findIndex(function (item) { return item.person.key === person.key; });
      if (index >= 0) goTo(index);
    }
    setUrl();
  }, function () {
    dirReady = true; chrome();
  });
})();
