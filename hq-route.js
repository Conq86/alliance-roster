(function (root) {
  'use strict';
  // The site's address bar. Every screen and every open pop-up has its own address, so the browser's
  // Back button (and the phone's back gesture in the installed app) steps back through what was opened,
  // and a copied link opens the same view for someone else. Pure functions, so tests can check them.
  //
  //   ?view=members&alliance=p0wx&tab=rankings     a page, with its alliance and sub-tab
  //   &board=kills                                   which leaderboard the Rankings tab shows
  //   &player=<uid>                                  a member's details on top of it
  //   &player=<uid>&compare=<uid>                    two members side by side
  //   &art=<slug>&type=ch|bd                         a character or badge on top of it
  //   &season=s3&page=12                             a warbook page (1-based) on top of it
  //   ?view=canyon&team=2&edit=1                     Canyon Clash: a team's plan, or its editor
  //   ?view=me                                       My Player: the member this device is linked to
  //   ?view=svs&edit=1                               the SvS plan, or its editor
  //   ?view=attendance&event=svs-2027-01-03&edit=1   participation: the events, one event, or its editor
  //   ?view=tracker&id=<player ID>                   the Player tracker, with one player open
  var VIEWS = ['hq', 'me', 'members', 'artwork', 'resources', 'community', 'planner', 'events', 'canyon', 'svs', 'attendance', 'recruit', 'state', 'text', 'duelplan', 'tracker'];
  var TABS = ['roster', 'rankings', 'growth', 'history', 'cities'];
  var BOARDS = ['power', 'kills', 'hq', 'hero-power', 'strongest-hero', 'alliance-power', 'alliance-kills'];
  var COMMUNITY = ['videos', 'music', 'fanart'];
  // Old addresses from earlier layouts still open the right page.
  var ALIASES = { characters: 'artwork', badges: 'artwork', guides: 'resources', tools: 'resources',
                  media: 'community', fanart: 'community', submit: 'community',
                  calendar: 'events', duel: 'events', schedule: 'events',
                  'canyon-clash': 'canyon', canyonclash: 'canyon', war: 'svs', 'svs-planner': 'svs', participation: 'attendance', join: 'recruit', intel: 'state', 'live-data': 'state', livedata: 'state', 'coloured-text': 'text', 'colored-text': 'text', colours: 'text', colors: 'text', signature: 'text', textgen: 'text', vs: 'duelplan', 'alliance-duel': 'duelplan', 'duel-planner': 'duelplan', apply: 'recruit', migration: 'recruit', watch: 'tracker', watchlist: 'tracker', 'watch-list': 'tracker', wanted: 'tracker', hunt: 'tracker', players: 'tracker', 'player-tracker': 'tracker', tracking: 'tracker', recruiting: 'recruit', myplayer: 'me', 'my-player': 'me' };
  var UID = /^\d{1,24}$/, SLUG = /^[a-z0-9_-]{1,60}$/, KEY = /^[a-z0-9][a-z0-9_-]{0,30}$/;

  function pick(value, list) { return list.indexOf(value) >= 0 ? value : null; }

  // search: location.search. opts: { main: main alliance key, alliances: { key: true }, shortNames: { 'powx': 'p0wx' } }
  function parse(search, opts) {
    opts = opts || {};
    var q = new URLSearchParams(search || ''), requested = (q.get('view') || '').toLowerCase();
    var alliances = opts.alliances || {}, shortNames = opts.shortNames || {};
    var r = { view: 'hq', alliance: opts.main || null, tab: 'roster', community: 'videos', art: 'ch',
              filter: null, board: 'power', player: null, compare: null, artwork: null, season: null, page: null, submit: false, canonical: false,
              team: null, edit: false, event: '', find: null };
    if (pick(requested, VIEWS)) r.view = requested;
    else if (shortNames[requested]) { r.view = 'members'; r.alliance = shortNames[requested]; r.canonical = true; }
    else if (ALIASES[requested]) { r.view = ALIASES[requested]; r.canonical = true; }
    if (requested === 'badges') r.art = 'bd';
    if (requested === 'fanart') r.community = 'fanart';
    if (requested === 'submit') r.submit = true;
    var a = q.get('alliance');
    if (a && KEY.test(a) && alliances[a]) r.alliance = a;
    r.tab = pick(q.get('tab'), TABS) || 'roster';
    if (r.tab === 'rankings') r.board = pick(q.get('board'), BOARDS) || 'power';
    r.community = pick(q.get('community'), COMMUNITY) || r.community;
    if (q.get('filter') && /^[a-z-]{1,20}$/.test(q.get('filter'))) r.filter = q.get('filter');
    var type = q.get('type');
    if (type === 'ch' || type === 'bd') r.art = type;
    var player = q.get('player'), art = q.get('art');
    if (player && UID.test(player)) {
      r.player = player;
      var other = q.get('compare');
      if (other && UID.test(other) && other !== player) r.compare = other;
    }
    else if (art && SLUG.test(art)) r.artwork = art;
    // No team named means "my team": the page opens on the team whose plan names the linked player.
    if (r.view === 'canyon') { var t = q.get('team'); r.team = t === '1' ? 1 : t === '2' ? 2 : null; r.edit = q.get('edit') === '1'; }
    if (r.view === 'svs') r.edit = q.get('edit') === '1';
    if (r.view === 'tracker') { var id = q.get('id') || ''; r.find = /^\d{6,24}$/.test(id) ? id : null; }
    if (r.view === 'attendance') { var ev = q.get('event') || ''; r.event = /^(new|[a-z0-9][a-z0-9-]{0,39})$/.test(ev) ? ev : ''; r.edit = !!r.event && q.get('edit') === '1'; }
    var season = q.get('season'), page = Number(q.get('page'));
    if (season && SLUG.test(season)) {
      r.season = season;
      if (Number.isInteger(page) && page >= 1 && page <= 999) r.page = page;
    }
    return r;
  }

  // The address for a route. Defaults are left out so links stay short.
  function build(r, opts) {
    opts = opts || {};
    var q = new URLSearchParams();
    q.set('view', r.view || 'hq');
    if (r.view === 'members') {
      if (r.alliance && r.alliance !== opts.main) q.set('alliance', r.alliance);
      if (r.tab && r.tab !== 'roster') q.set('tab', r.tab);
      if (r.tab === 'rankings' && r.board && r.board !== 'power') q.set('board', r.board);
    }
    if (r.view === 'canyon') { if (r.team === 1 || r.team === 2) q.set('team', String(r.team)); if (r.edit) q.set('edit', '1'); }
    if (r.view === 'svs' && r.edit) q.set('edit', '1');
    if (r.view === 'attendance' && r.event) { q.set('event', r.event); if (r.edit) q.set('edit', '1'); }
    if (r.view === 'tracker' && r.find) q.set('id', r.find);
    if (r.view === 'community' && r.community && r.community !== 'videos') q.set('community', r.community);
    if (r.view === 'artwork' && r.art === 'bd' && !r.player && !r.artwork) q.set('type', 'bd');
    if (r.player) { q.set('player', r.player); if (r.compare) q.set('compare', r.compare); }
    else if (r.artwork) { q.set('art', r.artwork); q.set('type', r.art === 'bd' ? 'bd' : 'ch'); }
    else if (r.season) { q.set('season', r.season); if (r.page) q.set('page', String(r.page)); }
    return '?' + q.toString();
  }

  // Which pop-up a route has open, if any: 'compare', 'member', 'art', 'page' or null.
  function dialogOf(r) { return r.player && r.compare ? 'compare' : r.player ? 'member' : r.artwork ? 'art' : r.season && r.page ? 'page' : null; }

  var api = { parse: parse, build: build, dialogOf: dialogOf, VIEWS: VIEWS, TABS: TABS, BOARDS: BOARDS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.POWRoute = api;
})(typeof window !== 'undefined' ? window : globalThis);
