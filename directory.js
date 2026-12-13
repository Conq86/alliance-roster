(function (root) {
  'use strict';
  // Shared player directory: joins an alliance's live roster (who is in it now) with the artwork library
  // (characters/ and badges/, named in ROSTER.md) through data/artwork/links.json (artwork slug ->
  // player ID). Used by the Characters, Badges and Live Roster views. Everything is fetched once
  // and cached. Names and IDs from the files are only ever put on the page as text.
  //
  // Matching rule (same as collector/pow_collector/artlinks.py): a saved link always wins. Without
  // one, artwork and a live member are paired only when their names are identical after
  // normalizeName() and that name is unique on both sides. There is no fuzzy matching.
  // links.json "assetAliases" ({slug, sameAs}) groups one person's files saved under two names:
  // the alias slug's files keep their own paths but are shown and counted as part of sameAs.
  var ASSET = /^(characters|badges)\/([a-z0-9_-]+)\.(png|gif|webp)$/;
  var SLUG = /^[a-z0-9_-]+$/;
  var UID = /^\d+$/;
  var PREFER = ['gif', 'webp', 'png']; // animated formats first when a member has several
  var STALE_HOURS = 72;
  var INVISIBLE = /[ᅟᅠㅤﾠ]/g;
  var FORMAT_CHARS;
  try { FORMAT_CHARS = new RegExp('\\p{Cf}', 'gu'); } catch (e) { FORMAT_CHARS = /[­​-‏‪-‮⁠-⁤﻿]/g; }

  function normalizeName(name) {
    if (typeof name !== 'string') return '';
    var text = name.normalize ? name.normalize('NFKC') : name;
    text = text.replace(INVISIBLE, '').replace(FORMAT_CHARS, '');
    return text.split(/\s+/).filter(Boolean).join(' ').toLowerCase();
  }
  function own(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }

  function readLibrary(library) {
    var files = Object.create(null), names = Object.create(null), order = [];
    (library.assets || []).forEach(function (path) {
      var m = typeof path === 'string' && ASSET.exec(path);
      if (!m) return;
      var slug = m[2];
      if (!files[slug]) { files[slug] = { characters: {}, badges: {} }; order.push(slug); }
      files[slug][m[1]][m[3]] = path;
    });
    (library.members || []).forEach(function (row) {
      var m = row && typeof row.path === 'string' && ASSET.exec(row.path);
      if (!m || typeof row.name !== 'string' || !row.name.trim()) return;
      var list = names[m[2]] || (names[m[2]] = []);
      if (list.indexOf(row.name) < 0) list.push(row.name);
    });
    return { files: files, names: names, order: order, aliasNames: Object.create(null) };
  }
  function pickArt(byExt) {
    for (var i = 0; i < PREFER.length; i++) {
      if (byExt && byExt[PREFER[i]]) return { src: byExt[PREFER[i]], format: PREFER[i], animated: PREFER[i] === 'gif' };
    }
    return null;
  }
  function readLinks(doc) {
    var out = { bySlug: Object.create(null), byUid: Object.create(null), notMembers: Object.create(null),
                takenSlugs: Object.create(null), takenUids: Object.create(null), ignored: 0, aliases: [] };
    if (!doc || doc.schema !== 1 || !Array.isArray(doc.links)) return out;
    out.aliases = Array.isArray(doc.assetAliases) ? doc.assetAliases.filter(Boolean) : [];
    (doc.notMembers || []).forEach(function (s) { if (typeof s === 'string' && SLUG.test(s)) out.notMembers[s] = true; });
    var slugN = {}, uidN = {};
    doc.links.forEach(function (row) {
      if (!row) return;
      var s = String(row.slug), u = String(row.uid);
      slugN[s] = (slugN[s] || 0) + 1; uidN[u] = (uidN[u] || 0) + 1;
      out.takenSlugs[s] = true; out.takenUids[u] = true;
    });
    doc.links.forEach(function (row) {
      if (!row || typeof row.slug !== 'string' || !SLUG.test(row.slug) || typeof row.uid !== 'string' || !UID.test(row.uid) ||
          slugN[row.slug] > 1 || uidN[row.uid] > 1) { out.ignored++; return; }
      out.bySlug[row.slug] = row;
      out.byUid[row.uid] = row.slug;
    });
    return out;
  }
  // Fold each valid alias slug's files into its sameAs slug. Invalid or conflicting rows (bad slug,
  // grouped twice, chained, linked on its own, or both slugs holding a file in the same folder) are
  // ignored rather than guessed. Returns alias slug -> canonical slug for lookups.
  function applyAliases(lib, links) {
    var seen = {}, targets = {}, applied = Object.create(null);
    links.aliases.forEach(function (a) { seen[a.slug] = (seen[a.slug] || 0) + 1; targets[a.sameAs] = true; });
    links.aliases.forEach(function (a) {
      var from = a.slug, to = a.sameAs;
      var ok = typeof from === 'string' && typeof to === 'string' && SLUG.test(from) && SLUG.test(to) && from !== to &&
        seen[from] === 1 && !targets[from] && !seen[to] && !links.takenSlugs[from] && lib.files[from];
      var target = ok && (lib.files[to] || { characters: {}, badges: {} });
      if (ok) ['characters', 'badges'].forEach(function (f) {
        if (Object.keys(lib.files[from][f]).length && Object.keys(target[f]).length) ok = false;
      });
      if (!ok) { links.ignored++; return; }
      ['characters', 'badges'].forEach(function (f) { Object.keys(lib.files[from][f]).forEach(function (ext) { target[f][ext] = lib.files[from][f][ext]; }); });
      var at = lib.order.indexOf(from);
      if (lib.files[to]) lib.order.splice(at, 1); else lib.order[at] = to;
      lib.files[to] = target;
      delete lib.files[from];
      lib.aliasNames[to] = (lib.aliasNames[to] || []).concat(lib.names[from] || [], [from]);
      delete lib.names[from];
      applied[from] = to;
    });
    return applied;
  }
  function readRoster(data) {
    if (!data || !Array.isArray(data.members)) return null;
    var seen = Object.create(null), list = [];
    data.members.forEach(function (m) {
      if (!m || typeof m.uid !== 'string' || !UID.test(m.uid) || seen[m.uid]) return;
      seen[m.uid] = true;
      list.push(m);
    });
    return list;
  }
  // Unique exact-name pairs between artwork without a saved link and members without one.
  function nameMatches(lib, links, members) {
    var keySlugs = Object.create(null), keyAll = Object.create(null), keyMembers = Object.create(null), out = Object.create(null);
    Object.keys(lib.names).forEach(function (slug) {
      var keys = lib.names[slug].map(normalizeName).filter(function (k, i, a) { return k && a.indexOf(k) === i; });
      keys.forEach(function (k) { keyAll[k] = (keyAll[k] || 0) + 1; });
      if (keys.length !== 1 || !lib.files[slug] || links.takenSlugs[slug] || links.notMembers[slug]) return;
      (keySlugs[keys[0]] || (keySlugs[keys[0]] = [])).push(slug);
    });
    members.forEach(function (m) {
      var k = normalizeName(m.name);
      if (k) (keyMembers[k] || (keyMembers[k] = [])).push(m);
    });
    Object.keys(keySlugs).forEach(function (k) {
      var slugs = keySlugs[k], found = keyMembers[k] || [];
      if (slugs.length === 1 && keyAll[k] === 1 && found.length === 1 && !links.takenUids[found[0].uid]) out[slugs[0]] = found[0].uid;
    });
    return out;
  }
  function date(iso) {
    if (typeof iso !== 'string') return null;
    var d = new Date(iso);
    return isNaN(d.getTime()) ? null : d;
  }
  function pct(part, whole) { return whole ? Math.round(part / whole * 100) : null; }

  // input: { library: gallery-data.json or null, fallbackCards: [{name, file}], links, roster (latest.json),
  //          status (status.json), now: Date,
  //          artworkLibrary: false when the artwork library was not drawn for this roster (a sister
  //          alliance): art joins only through saved player-ID links, and only roster members are listed }
  function build(input) {
    var now = input.now || new Date();
    var dir = { people: [], byUid: Object.create(null), bySlug: Object.create(null), counts: null,
                membership: 'unavailable', libraryState: 'full', collectedAt: null, staleReason: null, ignoredLinks: 0 };
    var library = input.library && Array.isArray(input.library.members) && Array.isArray(input.library.assets) ? input.library : null;
    var people = dir.people;

    if (!library) {
      // Saved artwork list from the page itself: characters only, badges unknown. No membership join,
      // so nothing here claims who is current, former or missing.
      dir.libraryState = 'saved';
      (input.fallbackCards || []).forEach(function (card) {
        var m = ASSET.exec('characters/' + card.file);
        if (!m || dir.bySlug[m[2]]) return;
        var p = { key: 's:' + m[2], uid: null, slug: m[2], name: card.name, artName: card.name, status: 'library',
                  character: { src: 'characters/' + card.file, format: m[3], animated: m[3] === 'gif' },
                  badge: null, badgeGuess: m[3] === 'png' ? 'badges/' + card.file : null, renamed: false, linkedBy: null, member: null };
        people.push(p); dir.bySlug[p.slug] = p;
      });
      finish(dir);
      return dir;
    }

    var lib = readLibrary(library);
    var links = readLinks(input.links);
    var aliasOf = applyAliases(lib, links);
    dir.ignoredLinks = links.ignored;
    var members = readRoster(input.roster);
    function artFor(slug) { return slug && lib.files[slug] ? lib.files[slug] : null; }
    function artNameFor(slug) { return slug && lib.names[slug] ? lib.names[slug][0] : null; }
    function add(p) {
      people.push(p);
      if (p.uid) dir.byUid[p.uid] = p;
      if (p.slug) dir.bySlug[p.slug] = p;
    }

    if (members) {
      var collected = date(input.roster.collectedAt);
      dir.collectedAt = collected;
      dir.membership = 'live';
      var status = input.status;
      var attempt = status && date(status.lastAttemptAt);
      if (status && status.result === 'failed' && attempt && (!collected || attempt > collected)) {
        dir.membership = 'stale'; dir.staleReason = 'failed';
      } else if (!collected || (now - collected) / 36e5 > STALE_HOURS) {
        dir.membership = 'stale'; dir.staleReason = 'old';
      }
      var byName = input.artworkLibrary === false ? {} : nameMatches(lib, links, members);
      var uidToSlug = Object.create(null), via = Object.create(null);
      Object.keys(links.byUid).forEach(function (uid) {
        var slug = links.byUid[uid];
        if (lib.files[slug] && !links.notMembers[slug]) { uidToSlug[uid] = slug; via[uid] = 'saved'; }
      });
      Object.keys(byName).forEach(function (slug) { uidToSlug[byName[slug]] = slug; via[byName[slug]] = 'name'; });
      members.forEach(function (m) {
        var slug = uidToSlug[m.uid] || null, art = artFor(slug);
        var name = typeof m.name === 'string' && m.name ? m.name : '(no name)';
        var artName = artNameFor(slug);
        add({ key: 'u:' + m.uid, uid: m.uid, slug: slug, name: name, artName: artName, status: 'current',
              character: art ? pickArt(art.characters) : null, badge: art ? pickArt(art.badges) : null,
              renamed: !!(artName && normalizeName(artName) !== normalizeName(name)),
              linkedBy: slug ? via[m.uid] : null, member: m });
      });
    }
    lib.order.forEach(function (slug) {
      if (input.artworkLibrary === false || links.notMembers[slug] || dir.bySlug[slug]) return;
      var art = lib.files[slug], link = links.bySlug[slug] || null;
      var name = artNameFor(slug) || (link && link.nameAtLink) || slug;
      // Former = a saved link to a real player ID who is not in the current list. Artwork that was
      // never linked is "unmatched", never called a former member.
      var status = !members ? 'library' : link ? 'former' : 'unmatched';
      add({ key: link ? 'u:' + link.uid : 's:' + slug, uid: link ? link.uid : null, slug: slug, name: name,
            artName: artNameFor(slug), registered: !!lib.names[slug], status: status,
            character: pickArt(art.characters), badge: pickArt(art.badges), renamed: false,
            linkedBy: link ? 'saved' : null, member: null });
    });

    Object.keys(aliasOf).forEach(function (from) { if (dir.bySlug[aliasOf[from]]) dir.bySlug[from] = dir.bySlug[aliasOf[from]]; });
    people.forEach(function (p) { p.aliasNames = p.slug && lib.aliasNames[p.slug] || []; });
    if (members) {
      var c = { members: 0, characters: 0, badges: 0, both: 0, neither: 0, animatedBadges: 0,
                formerCharacters: 0, formerBadges: 0, unmatchedCharacters: 0, unmatchedBadges: 0 };
      people.forEach(function (p) {
        if (p.status === 'current') {
          c.members++;
          if (p.character) c.characters++;
          if (p.badge) c.badges++;
          if (p.badge && p.badge.animated) c.animatedBadges++;
          if (p.character && p.badge) c.both++;
          if (!p.character && !p.badge) c.neither++;
        } else if (p.status === 'former') {
          if (p.character) c.formerCharacters++;
          if (p.badge) c.formerBadges++;
        } else {
          if (p.character) c.unmatchedCharacters++;
          if (p.badge) c.unmatchedBadges++;
        }
      });
      c.needCharacters = c.members - c.characters;
      c.needBadges = c.members - c.badges;
      c.characterPct = pct(c.characters, c.members);
      c.badgePct = pct(c.badges, c.members);
      dir.counts = c;
    }
    finish(dir);
    return dir;
  }
  function finish(dir) {
    dir.people.forEach(function (p) {
      p.search = [p.name, p.artName, p.slug ? p.slug.replace(/[-_]/g, ' ') : '', p.slug, p.uid].concat(p.aliasNames || [])
        .filter(Boolean).map(function (s) { return normalizeName(String(s)); }).join(' ');
    });
  }

  // Filters for the Characters and Badges views. view is 'characters' or 'badges'.
  var FILTERS = {
    current: function (p) { return p.status === 'current'; },
    completed: function (p, art) { return p.status === 'current' && !!art; },
    needed: function (p, art) { return p.status === 'current' && !art; },
    'missing-both': function (p) { return p.status === 'current' && !p.character && !p.badge; },
    former: function (p, art) { return p.status === 'former' && !!art; },
    unmatched: function (p, art) { return p.status === 'unmatched' && !!art; },
    library: function (p, art, view) { return p.status === 'library' && (!!art || (view === 'badges' && !!p.badgeGuess)); }
  };
  function artOf(p, view) { return view === 'badges' ? p.badge : p.character; }
  function defaultFilter(dir) { return dir.membership === 'unavailable' ? 'library' : 'current'; }
  function filterNames(dir) {
    return dir.membership === 'unavailable' ? ['library'] : ['current', 'completed', 'needed', 'missing-both', 'former', 'unmatched'];
  }
  function matches(p, view, filter) { return !!FILTERS[filter] && FILTERS[filter](p, artOf(p, view), view); }
  function select(dir, view, filter) {
    var list = dir.people.filter(function (p) { return matches(p, view, filter); });
    // Finished artwork first (keeps the wheel's showcase together), then by name.
    return list.sort(function (a, b) {
      return (artOf(b, view) ? 1 : 0) - (artOf(a, view) ? 1 : 0) ||
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
  }
  function naturalFilter(dir, p, view, wanted) {
    if (wanted && matches(p, view, wanted)) return wanted;
    var order = ['current', 'former', 'unmatched', 'library'];
    for (var i = 0; i < order.length; i++) if (matches(p, view, order[i])) return order[i];
    return null;
  }
  function find(dir, ref) {
    if (!ref) return null;
    if (ref.player && UID.test(ref.player) && own(dir.byUid, ref.player)) return dir.byUid[ref.player];
    if (ref.art && SLUG.test(ref.art) && own(dir.bySlug, ref.art)) return dir.bySlug[ref.art];
    return null;
  }
  // A link to a person in a view, as a query string (?view=..&player=..). Values are URL-encoded.
  function href(view, p, filter) {
    var q = new URLSearchParams();
    if (view !== 'characters') q.set('view', view);
    if (filter) q.set('filter', filter);
    if (p && p.uid) q.set('player', p.uid);
    else if (p && p.slug) q.set('art', p.slug);
    var s = q.toString();
    return s ? '?' + s : '.';
  }

  var api = {
    normalizeName: normalizeName, build: build, select: select, matches: matches, find: find, href: href,
    defaultFilter: defaultFilter, filterNames: filterNames, naturalFilter: naturalFilter, artOf: artOf
  };

  // The alliances the site shows (data/alliances.json, written by the collector from its config).
  // Each entry: key, label, tag, server, dir (its roster folder), main, artwork. Without the file,
  // the site falls back to the main alliance alone at its original folder.
  var FALLBACK_INDEX = [{ key: 'p0w', label: 'POW', tag: 'P0W', server: 713, dir: 'data/roster', main: true, artwork: true, tech: null }];
  var KEY = /^[a-z0-9][a-z0-9_-]*$/, DIR = /^data(\/[a-z0-9_-]+)+$/, TECH = /^data\/alliance-tech-[a-z0-9_-]+\.json$/;
  function readIndex(doc) {
    var list = doc && doc.schema === 1 && Array.isArray(doc.alliances) ? doc.alliances.filter(function (a) {
      return a && typeof a.key === 'string' && KEY.test(a.key) && typeof a.dir === 'string' && DIR.test(a.dir) &&
        typeof a.label === 'string' && a.label;
    }) : [];
    if (!list.length) return FALLBACK_INDEX.slice();
    var main = list.filter(function (a) { return a.main; })[0] || list[0];
    return [main].concat(list.filter(function (a) { return a !== main; })).map(function (a, i) {
      // tech: the alliance's tech file, listed by the collector only once one was read.
      var tech = typeof a.tech === 'string' && TECH.test(a.tech) ? a.tech : null;
      return { key: a.key, label: a.label, tag: typeof a.tag === 'string' ? a.tag : '', server: a.server,
               dir: a.dir, main: i === 0, artwork: !!a.artwork, tech: tech };
    });
  }
  api.readIndex = readIndex;

  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }

  // Browser: fetch once, build once, share between views. Calls without a key mean the main alliance.
  var fallbackCards = [], shared = null, index = null, raws = {}, builts = {};
  function bust() { return '?t=' + Math.floor(Date.now() / 60000); }
  function get(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) return { status: r.status, data: null };
      return r.json().then(function (data) { return { status: r.status, data: data }; }, function () { return { status: 0, data: null }; });
    }).catch(function () { return { status: 0, data: null }; });
  }
  api.setFallback = function (cards) { fallbackCards = cards || []; };
  api.alliances = function () {
    if (!index) index = get('data/alliances.json' + bust()).then(function (r) { return readIndex(r.data); });
    return index;
  };
  function allianceFor(key) {
    return api.alliances().then(function (list) {
      var found = key ? list.filter(function (a) { return a.key === key; })[0] : list[0];
      if (!found) throw new Error('unknown alliance ' + key);
      return found;
    });
  }
  // { alliance, library, links, roster, status }: the raw files for one alliance.
  api.raw = function (key) {
    return allianceFor(key).then(function (alliance) {
      if (!raws[alliance.key]) {
        if (!shared) shared = Promise.all([get('gallery-data.json'), get('data/artwork/links.json' + bust())]);
        raws[alliance.key] = Promise.all([shared, get(alliance.dir + '/latest.json' + bust()),
          get(alliance.dir + '/status.json' + bust())]).then(function (r) {
          return { alliance: alliance, library: r[0][0], links: r[0][1], roster: r[1], status: r[2] };
        });
      }
      return raws[alliance.key];
    });
  };
  api.get = function (key) {
    return api.raw(key).then(function (r) {
      if (!builts[r.alliance.key]) {
        builts[r.alliance.key] = build({ library: r.library.data, fallbackCards: fallbackCards, links: r.links.data,
          roster: r.roster.data, status: r.status.data, now: new Date(), artworkLibrary: !!r.alliance.artwork });
      }
      return builts[r.alliance.key];
    });
  };
  root.AllianceDirectory = api;
})(this);
