/**
 * POW 713 Alliance — public submissions endpoint.
 *
 * What it does: accepts anonymous member submissions (music, fan art, YouTube links)
 * from the Submit tab on https://conq86.github.io/alliance-roster/ and stores them
 * PRIVATELY in the owner's Google Drive folder + a tracking Sheet. It never publishes
 * anything and never lists submissions. Approval and publishing happen only in the
 * separate owner-only Admin project (apps-script/admin).
 *
 * Deploy as a web app: Execute as = Me (the owner). Who has access = Anyone.
 * The endpoint URL goes into submit.js as SUBMIT_ENDPOINT.
 *
 * Script Properties (Project Settings > Script Properties):
 *   DRIVE_FOLDER_ID — private Drive folder for submitted originals (created by Admin setupDrive).
 *   SHEET_ID        — tracking Sheet (same one the Admin project uses).
 *   CANYON_KEY_TEAM1, CANYON_KEY_TEAM2 — editor keys for each Canyon Clash team's weekly plan
 *                     (any long random text; give each to that team's leader only). Without a
 *                     key, that team's plan can't be saved, but members can still read it.
 *   WARROOM_KEY — the leaders' key (R4/R5) for the war-room boards (SvS plan, participation
 *                     records, the Player tracker's watchlist) and the recruiting list. Without it those can't be saved or read
 *                     by leaders, but members can still read the boards.
 *
 * Security notes:
 * - No credentials live in this file. The only secrets are the two IDs above, which are
 *   not sensitive on their own: the folder and Sheet stay private to the owner's account.
 * - File type and size are validated here, server-side, including magic-byte checks.
 * - Spam protection is proportionate: a honeypot field, a daily submission cap, a
 *   per-name cap, and duplicate detection by file hash. Apps Script does not expose the
 *   visitor's IP to doPost, so IP-based limiting is not possible here.
 * - The site posts a url-encoded form through a hidden iframe. The file travels as a
 *   base64 text field (fileData) plus fileName; GAS form posts do not deliver file Blobs.
 *   This script answers with a tiny HTML page that postMessages the result to the site
 *   (window.top, exact SITE_ORIGIN). XFrameOptionsMode.ALLOWALL is required for that page
 *   to load in the iframe; the page contains only a JSON payload.
 */

// ---- Configuration ----
var MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB per file
var MAX_BASE64_CHARS = Math.ceil(MAX_FILE_BYTES / 3) * 4;
var BASE64_RE = /^[A-Za-z0-9+\/]*={0,2}$/;
var SITE_ORIGIN = 'https://conq86.github.io'; // the only page allowed to receive answers
var DAILY_CAP = 50;                     // submissions per day, all members
var PER_NAME_CAP = 10;                  // submissions per day, per game name
var MUSIC_EXTS = { mp3: 'audio/mpeg', m4a: 'audio/mp4' };
var ART_EXTS = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
// Keep these columns identical to the Admin project's SHEET_HEADERS.
var SHEET_HEADERS = ['id', 'submittedAt', 'type', 'gameName', 'title', 'description',
  'fileName', 'fileId', 'fileSize', 'sha256', 'youtubeId', 'youtubeUrl', 'status',
  'publishedPath', 'publishedCommit', 'reviewNote', 'approvedAt'];
var COL = {};
SHEET_HEADERS.forEach(function (h, i) { COL[h] = i; });
var YOUTUBE_RE = /^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#].*)?$/;

// ---- Small helpers ----
function props_() { return PropertiesService.getScriptProperties(); }

function fail_(message) { throw new Error(message); }

function text_(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
}

function hex_(bytes) {
  return bytes.map(function (b) { var v = b & 0xFF; return (v < 16 ? '0' : '') + v.toString(16); }).join('');
}

function sha256Hex_(bytes) {
  return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes));
}

function folder_() {
  var id = props_().getProperty('DRIVE_FOLDER_ID');
  if (!id) fail_('Submissions are not configured yet.');
  return DriveApp.getFolderById(id);
}

function sheet_() {
  var id = props_().getProperty('SHEET_ID');
  if (!id) fail_('Submissions are not configured yet.');
  var ss = SpreadsheetApp.openById(id);
  var sh = ss.getSheetByName('Submissions') || ss.getSheets()[0];
  if (sh.getLastRow() === 0) sh.appendRow(SHEET_HEADERS);
  return sh;
}

function rows_() {
  var sh = sheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, SHEET_HEADERS.length).getValues();
}

function extOf_(name) {
  var parts = String(name || '').split('.');
  return parts.length > 1 ? parts.pop().toLowerCase() : '';
}

// Magic-byte check: extension alone is not proof of file type.
function magicOk_(bytes, ext) {
  var b = function (i) { return bytes.length > i ? bytes[i] & 0xFF : -1; };
  if (ext === 'png') return b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4E && b(3) === 0x47;
  if (ext === 'jpg' || ext === 'jpeg') return b(0) === 0xFF && b(1) === 0xD8 && b(2) === 0xFF;
  if (ext === 'webp') return b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50;
  if (ext === 'mp3') return (b(0) === 0x49 && b(1) === 0x44 && b(2) === 0x33) || (b(0) === 0xFF && (b(1) & 0xE0) === 0xE0);
  if (ext === 'm4a') return b(4) === 0x66 && b(5) === 0x74 && b(6) === 0x79 && b(7) === 0x70; // 'ftyp' at offset 4
  return false;
}

// Writes the decoded bytes to the private folder, then reads the Drive copy back and
// requires the same byte length and SHA-256 as the upload. A copy that does not match
// is trashed and the submission fails, so a pending row always points at real bytes.
function storeVerified_(bytes, mime, storedName, expectedSize, expectedSha) {
  var blob = Utilities.newBlob('');
  blob.setBytes(bytes);
  blob.setContentType(mime);
  blob.setName(storedName);
  if (blob.getBytes().length !== expectedSize) fail_('The file could not be prepared for saving. Nothing was saved. Please try again.');
  var file = folder_().createFile(blob);
  var saved = [];
  try { saved = DriveApp.getFileById(file.getId()).getBlob().getBytes(); } catch (ignore) {}
  if (saved.length !== expectedSize || sha256Hex_(saved) !== expectedSha) {
    try { file.setTrashed(true); } catch (ignore) {}
    fail_('The file could not be saved intact. Nothing was saved. Please try again.');
  }
  return file.getId();
}

function safeName_(name) {
  return String(name || 'file')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'file';
}

// ---- Web app entry points ----
function doGet(e) {
  var q = (e && e.parameter) || {};
  // Handshake for the Submit tab: proves the web app itself answered (not a Google error page).
  if (q.action === 'ping') return answer_({ ok: true, ping: true, nonce: text_(q.nonce, 64) });
  if (q.action === 'canyon') return json_(canyonRead_(q.team));
  if (q.action === 'board') return json_(boardRead_(q.kind, q.slot));
  var out = { ok: true, service: 'alliance-submissions', version: 1 };
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var nonce = '';
  try {
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) fail_('The submission service is busy. Please try again.');
    try {
      var p = (e && e.parameter) || {};
      nonce = text_(p.nonce, 64);
      if (p.action === 'canyonSave') return answer_(canyonSave_(p, nonce));
      if (p.action === 'boardSave') return answer_(boardSave_(p, nonce));
      if (p.action === 'recruitApply') return answer_(recruitApply_(p, nonce));
      if (p.action === 'recruitList') return answer_(recruitList_(p, nonce));
      if (p.action === 'recruitStatus') return answer_(recruitStatus_(p, nonce));
      if (p.action === 'recruitCodes') return answer_(recruitCodes_(p, nonce));
      // The daily game read on the owner's PC: plain JSON answers, not the page the site's frame gets.
      if (p.action === 'recruitPending') { try { return json_(recruitPending_(p)); } catch (e) { return json_({ ok: false, error: String(e && e.message || e) }); } }
      if (p.action === 'recruitProfiles') { try { return json_(recruitProfiles_(p)); } catch (e) { return json_({ ok: false, error: String(e && e.message || e) }); } }
      if (p.action !== 'submit') fail_('Bad request.');
      if (p.website) fail_('That did not go through. Please try again.'); // honeypot
      var type = text_(p.type, 20);
      if (type !== 'music' && type !== 'fanart' && type !== 'youtube') fail_('Choose Music, Fan Art or YouTube video link.');
      var gameName = text_(p.gameName, 40);
      if (!gameName) fail_('Enter your game name.');
      var title = text_(p.title, 120);
      if (!title) fail_('Enter a title.');
      var description = text_(p.description, 500);

      var bytes = null, mime = '', fileName = '', fileSize = 0, sha = '', youtubeId = '', youtubeUrl = '';
      if (type === 'youtube') {
        youtubeUrl = text_(p.youtubeUrl, 300);
        var m = YOUTUBE_RE.exec(youtubeUrl);
        if (!m) fail_('Paste a valid YouTube watch or Shorts link.');
        youtubeId = m[1];
      } else {
        var data = p.fileData;
        if (typeof data !== 'string' || !data) fail_('Choose a file to upload.');
        if (data.length > MAX_BASE64_CHARS) fail_('That file is over the 25 MB limit.');
        if (data.length % 4 !== 0 || !BASE64_RE.test(data)) fail_('The file did not arrive intact. Please try again.');
        fileName = text_(p.fileName, 200);
        var ext = extOf_(fileName);
        var allowed = type === 'music' ? MUSIC_EXTS : ART_EXTS;
        if (!allowed[ext]) fail_(type === 'music' ? 'Music must be an MP3 or M4A file.' : 'Fan art must be a PNG, JPG or WebP file.');
        bytes = Utilities.base64Decode(data);
        if (!bytes.length) fail_('That file looks empty.');
        if (bytes.length > MAX_FILE_BYTES) fail_('That file is over the 25 MB limit.');
        if (!magicOk_(bytes, ext)) fail_('That file does not look like a real .' + ext + ' file.');
        // MIME comes from the validated extension, never from the client.
        mime = allowed[ext];
        fileSize = bytes.length;
        sha = sha256Hex_(bytes);
      }

      var id = Utilities.getUuid();
      var now = new Date();
      var today = now.toDateString();
      var existing = rows_();
      var dayCount = 0, nameCount = 0;
      for (var i = 0; i < existing.length; i++) {
        var row = existing[i];
        if (sha && row[COL.sha256] === sha && (row[COL.status] === 'pending' || row[COL.status] === 'approved')) {
          return answer_({ ok: true, id: row[COL.id], duplicate: true, nonce: nonce });
        }
        if (youtubeId && row[COL.youtubeId] === youtubeId && (row[COL.status] === 'pending' || row[COL.status] === 'approved')) {
          return answer_({ ok: true, id: row[COL.id], duplicate: true, nonce: nonce });
        }
        if (row[COL.submittedAt] && new Date(row[COL.submittedAt]).toDateString() === today) {
          dayCount++;
          if (String(row[COL.gameName]).toLowerCase() === gameName.toLowerCase()) nameCount++;
        }
      }
      if (dayCount >= DAILY_CAP) fail_('The daily submission limit has been reached. Please try again tomorrow.');
      if (nameCount >= PER_NAME_CAP) fail_('That game name has reached the daily submission limit. Please try again tomorrow.');

      var storedName = '';
      var fileId = '';
      if (bytes) {
        storedName = id + '_' + safeName_(fileName);
        fileId = storeVerified_(bytes, mime, storedName, fileSize, sha);
      }
      var values = [];
      values[COL.id] = id;
      values[COL.submittedAt] = now;
      values[COL.type] = type;
      values[COL.gameName] = gameName;
      values[COL.title] = title;
      values[COL.description] = description;
      values[COL.fileName] = storedName || fileName;
      values[COL.fileId] = fileId;
      values[COL.fileSize] = fileSize;
      values[COL.sha256] = sha;
      values[COL.youtubeId] = youtubeId;
      values[COL.youtubeUrl] = youtubeUrl;
      values[COL.status] = 'pending';
      values[COL.publishedPath] = '';
      values[COL.publishedCommit] = '';
      values[COL.reviewNote] = '';
      values[COL.approvedAt] = '';
      try {
        sheet_().appendRow(values);
      } catch (appendErr) {
        // Never leave an untracked upload behind: trash only the file created above.
        if (fileId) { try { DriveApp.getFileById(fileId).setTrashed(true); } catch (ignore) {} }
        fail_('The submission could not be recorded. Nothing was saved. Please try again.');
      }
      return answer_({ ok: true, id: id, nonce: nonce });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return answer_({ ok: false, error: String(err && err.message || err), nonce: nonce });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---- Canyon Clash weekly plans ----
// Each team's leader posts the plan from the site's Canyon page with their team's editor key.
// Every save is a new row on the 'Canyon' tab, so earlier weeks stay as history; members read the
// newest row for their team. The site cleans and escapes every plan again before showing it.
var CANYON_TEAMS = { '1': 'CANYON_KEY_TEAM1', '2': 'CANYON_KEY_TEAM2' };
var CANYON_HEADERS = ['savedAt', 'team', 'editor', 'plan'];
var CANYON_MAX_CHARS = 40000;   // matches LIMITS.planChars in canyon-core.js; a Sheet cell holds 50,000
var CANYON_MAX_TRIES = 10;      // wrong editor keys per team per 15 minutes before saving pauses

function canyonSheet_() {
  var id = props_().getProperty('SHEET_ID');
  if (!id) fail_('Plans are not configured yet.');
  var ss = SpreadsheetApp.openById(id);
  var sh = ss.getSheetByName('Canyon') || ss.insertSheet('Canyon');
  if (sh.getLastRow() === 0) sh.appendRow(CANYON_HEADERS);
  return sh;
}

function canyonRead_(teamParam) {
  var team = text_(teamParam, 2);
  if (!CANYON_TEAMS[team]) return { ok: false, canyon: true, error: 'Unknown team.' };
  try {
    var sh = canyonSheet_();
    var last = sh.getLastRow();
    var rows = last < 2 ? [] : sh.getRange(2, 1, last - 1, CANYON_HEADERS.length).getValues();
    // Newest first; older rows are kept as history but not served.
    for (var r = rows.length - 1; r >= 0; r--) {
      var row = rows[r];
      if (String(row[1]) === team) {
        return { ok: true, canyon: true, team: Number(team), plan: String(row[3]),
          savedAt: row[0] instanceof Date ? row[0].toISOString() : String(row[0]), editor: String(row[2]) };
      }
    }
    return { ok: true, canyon: true, team: Number(team), plan: null };
  } catch (err) {
    return { ok: false, canyon: true, error: 'Plans could not be read right now.' };
  }
}

// Same-length comparison that doesn't stop at the first different character.
function sameText_(a, b) {
  a = String(a); b = String(b);
  var diff = a.length ^ b.length;
  for (var i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function canyonSave_(p, nonce) {
  var team = text_(p.team, 2);
  var keyName = CANYON_TEAMS[team];
  if (!keyName) fail_('Unknown team.');
  var expected = props_().getProperty(keyName);
  if (!expected) fail_('Saving is not switched on for Team ' + team + ' yet.');
  var cache = CacheService.getScriptCache(), triesKey = 'canyonTries' + team;
  var tries = Number(cache.get(triesKey) || 0);
  if (tries >= CANYON_MAX_TRIES) fail_('Too many wrong editor keys. Saving is paused for 15 minutes.');
  if (typeof p.key !== 'string' || !sameText_(p.key, expected)) {
    cache.put(triesKey, String(tries + 1), 900);
    fail_('That editor key is not right for Team ' + team + '.');
  }
  var editor = text_(p.editor, 24);
  if (!editor) fail_('Enter your game name.');
  var raw = typeof p.plan === 'string' ? p.plan : '';
  if (!raw || raw.length > CANYON_MAX_CHARS) fail_('That plan is too long to save. Remove some notes or names.');
  var plan;
  try { plan = JSON.parse(raw); } catch (e) { fail_('The plan did not arrive intact. Please try again.'); }
  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.phases) || !plan.phases.length) fail_('A plan needs at least one phase.');
  if (String(plan.team) !== team) fail_('That plan is for a different team.');
  var now = new Date();
  plan.updatedAt = now.toISOString();
  plan.updatedBy = editor;
  var text = JSON.stringify(plan);
  if (text.length > CANYON_MAX_CHARS) fail_('That plan is too long to save. Remove some notes or names.');
  canyonSheet_().appendRow([now, Number(team), editor, text]);
  cache.remove(triesKey);
  return { ok: true, canyon: true, team: Number(team), savedAt: now.toISOString(), nonce: nonce };
}

// ---- War-room boards (SvS plan, participation records) ----
// The same idea as the Canyon plans, for any board the site's leaders post: one tab per kind, one row
// per save, so every earlier version stays as history; members read the newest row for a slot. Each kind
// says which Script Property holds its editor key. The site cleans and escapes every board again before
// showing it, so this only checks size, shape and the key.
var BOARD_KINDS = {
  svs: { tab: 'SvS', keyProp: 'WARROOM_KEY', slot: /^(main|next)$/ },
  participation: { tab: 'Participation', keyProp: 'WARROOM_KEY', slot: /^[a-z0-9-]{1,40}$/ },
  // The Player tracker's watchlist: up to 10 problem players by player ID, public so every member can
  // hunt them (Shawn, Jan 1 2027). The daily game read on the owner's PC reads it with ?action=board.
  watch: { tab: 'Watch', keyProp: 'WARROOM_KEY', slot: /^main$/, check: watchCheck_ }
};
var WATCH_MAX = 10;

// A watchlist is { players: [{ uid, note, by, at, name, tag }] }: at most WATCH_MAX, each a digits-only
// player ID once, with a short reason, who added them and when, and their name and tag when added.
// Anything else is refused, so the public board only ever holds that.
function watchCheck_(data) {
  var list = data.players;
  if (!Array.isArray(list) || list.length > WATCH_MAX) fail_('The watchlist holds at most ' + WATCH_MAX + ' players.');
  var seen = {};
  data.players = list.map(function (p) {
    if (!p || typeof p !== 'object') fail_('Bad request.');
    var uid = text_(p.uid, 24);
    if (!/^\d{6,24}$/.test(uid)) fail_('Each player needs their player ID (digits only).');
    if (seen[uid]) fail_('That player is on the list twice.');
    seen[uid] = true;
    return { uid: uid, note: text_(p.note, 120), by: text_(p.by, 24), at: text_(p.at, 30), name: text_(p.name, 40), tag: text_(p.tag, 12) };
  });
  Object.keys(data).forEach(function (k) { if (k !== 'players') delete data[k]; });
}
var BOARD_HEADERS = ['savedAt', 'slot', 'editor', 'data'];
var BOARD_MAX_CHARS = 48000;    // a Sheet cell holds 50,000
var BOARD_MAX_TRIES = 10;       // wrong keys per kind per 15 minutes before saving pauses

function boardSheet_(kind) {
  var id = props_().getProperty('SHEET_ID');
  if (!id) fail_('Boards are not configured yet.');
  var ss = SpreadsheetApp.openById(id), tab = BOARD_KINDS[kind].tab;
  var sh = ss.getSheetByName(tab) || ss.insertSheet(tab);
  if (sh.getLastRow() === 0) sh.appendRow(BOARD_HEADERS);
  return sh;
}

function boardRead_(kindParam, slotParam) {
  var kind = text_(kindParam, 20), slot = text_(slotParam, 40), k = BOARD_KINDS[kind];
  if (!k || !k.slot.test(slot)) return { ok: false, board: true, error: 'Unknown board.' };
  try {
    var sh = boardSheet_(kind), last = sh.getLastRow();
    var rows = last < 2 ? [] : sh.getRange(2, 1, last - 1, BOARD_HEADERS.length).getValues();
    for (var r = rows.length - 1; r >= 0; r--) {
      if (String(rows[r][1]) === slot) {
        return { ok: true, board: true, kind: kind, slot: slot, data: String(rows[r][3]), editor: String(rows[r][2]),
          savedAt: rows[r][0] instanceof Date ? rows[r][0].toISOString() : String(rows[r][0]) };
      }
    }
    return { ok: true, board: true, kind: kind, slot: slot, data: null };
  } catch (err) {
    return { ok: false, board: true, error: 'That board could not be read right now.' };
  }
}

function boardSave_(p, nonce) {
  var kind = text_(p.kind, 20), slot = text_(p.slot, 40), k = BOARD_KINDS[kind];
  if (!k || !k.slot.test(slot)) fail_('Unknown board.');
  var expected = props_().getProperty(k.keyProp);
  if (!expected) fail_('Saving is not switched on for this board yet.');
  var cache = CacheService.getScriptCache(), triesKey = 'boardTries' + kind;
  var tries = Number(cache.get(triesKey) || 0);
  if (tries >= BOARD_MAX_TRIES) fail_('Too many wrong leader keys. Saving is paused for 15 minutes.');
  if (typeof p.key !== 'string' || !sameText_(p.key, expected)) {
    cache.put(triesKey, String(tries + 1), 900);
    fail_('That leader key is not right.');
  }
  var editor = text_(p.editor, 24);
  if (!editor) fail_('Enter your game name.');
  var raw = typeof p.data === 'string' ? p.data : '';
  if (!raw || raw.length > BOARD_MAX_CHARS) fail_('That is too big to save.');
  var data;
  try { data = JSON.parse(raw); } catch (e) { fail_('It did not arrive intact. Please try again.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail_('Bad request.');
  if (k.check) k.check(data);
  var now = new Date();
  data.updatedAt = now.toISOString();
  data.updatedBy = editor;
  var text = JSON.stringify(data);
  if (text.length > BOARD_MAX_CHARS) fail_('That is too big to save.');
  boardSheet_(kind).appendRow([now, slot, editor, text]);
  cache.remove(triesKey);
  return { ok: true, board: true, kind: kind, slot: slot, savedAt: now.toISOString(), nonce: nonce };
}

// ---- Recruiting (migration hub) ----
// Players who want to join POW or POWX apply from the site's Recruit page with their player ID. An
// application is a row on a private 'Recruits' tab; nobody but leaders with the leaders' key can list
// them. Invite codes (kept in a private Script Property, never sent to members) mark an application
// as invited and say which alliance the code was for. The site's daily game read can look up an
// applicant's profile by their player ID; that runs on the owner's PC, never here.
var RECRUIT_HEADERS = ['id', 'appliedAt', 'uid', 'gameName', 'state', 'power', 'migration', 'alliance', 'code', 'invited', 'contact', 'note', 'status', 'statusBy', 'statusAt', 'profile', 'profileAt'];
var RECRUIT_STATUS = { waiting: true, accepted: true, declined: true, joined: true };
var RECRUIT_DAILY_CAP = 80;

function recruitSheet_() {
  var id = props_().getProperty('SHEET_ID');
  if (!id) fail_('Recruiting is not configured yet.');
  var ss = SpreadsheetApp.openById(id), sh = ss.getSheetByName('Recruits') || ss.insertSheet('Recruits');
  if (sh.getLastRow() === 0) sh.appendRow(RECRUIT_HEADERS);
  return sh;
}
function recruitCodeList_() {
  try { var list = JSON.parse(props_().getProperty('RECRUIT_CODES') || '[]'); return Array.isArray(list) ? list : []; } catch (e) { return []; }
}
function leaderKey_(p) {
  var expected = props_().getProperty('WARROOM_KEY');
  if (!expected) fail_('The leaders\' key is not set up yet.');
  var cache = CacheService.getScriptCache(), tries = Number(cache.get('recruitTries') || 0);
  if (tries >= BOARD_MAX_TRIES) fail_('Too many wrong leader keys. Try again in 15 minutes.');
  if (typeof p.key !== 'string' || !sameText_(p.key, expected)) { cache.put('recruitTries', String(tries + 1), 900); fail_('That leader key is not right.'); }
  cache.remove('recruitTries');
}
function count_(v) { var n = Number(String(v || '').replace(/[^\d.]/g, '')); return isFinite(n) && n >= 0 && n < 1e13 ? Math.round(n) : ''; }

function recruitApply_(p, nonce) {
  if (p.website) fail_('That did not go through. Please try again.'); // honeypot
  var uid = text_(p.uid, 24);
  if (!/^\d{6,24}$/.test(uid)) fail_('Enter your player ID: the number the game copies from your profile.');
  var name = text_(p.gameName, 24);
  if (!name) fail_('Enter your game name.');
  var alliance = text_(p.alliance, 8);
  var cache = CacheService.getScriptCache(), dayKey = 'recruitDay' + Utilities.formatDate(new Date(), 'UTC', 'yyyyMMdd');
  var today = Number(cache.get(dayKey) || 0);
  if (today >= RECRUIT_DAILY_CAP) fail_('Too many applications today. Please try again tomorrow.');
  if (cache.get('recruitUid' + uid)) fail_('This player ID already applied today. A leader will look at it.');
  var code = text_(p.code, 24).toUpperCase(), invited = '';
  if (code) recruitCodeList_().forEach(function (c) { if (c && String(c.code).toUpperCase() === code) invited = String(c.alliance || alliance || 'yes'); });
  var row = [Utilities.getUuid(), new Date(), uid, name, count_(p.state), count_(p.power), count_(p.migration), alliance, code, invited,
    text_(p.contact, 60), text_(p.note, 400), 'waiting', '', '', '', ''];
  recruitSheet_().appendRow(row);
  cache.put(dayKey, String(today + 1), 86400);
  cache.put('recruitUid' + uid, '1', 86400);
  return { ok: true, recruit: true, invited: !!invited, nonce: nonce };
}

function recruitList_(p, nonce) {
  leaderKey_(p);
  var sh = recruitSheet_(), last = sh.getLastRow();
  var rows = last < 2 ? [] : sh.getRange(Math.max(2, last - 299), 1, Math.min(300, last - 1), RECRUIT_HEADERS.length).getValues();
  var list = rows.map(function (r) {
    var o = {};
    RECRUIT_HEADERS.forEach(function (h, i) { o[h] = r[i] instanceof Date ? r[i].toISOString() : r[i]; });
    o.uid = String(o.uid); o.invited = String(o.invited);
    return o;
  }).reverse();
  return { ok: true, recruit: true, list: list, codes: recruitCodeList_(), nonce: nonce };
}

function recruitStatus_(p, nonce) {
  leaderKey_(p);
  var id = text_(p.id, 40), status = text_(p.status, 12), by = text_(p.editor, 24);
  if (!RECRUIT_STATUS[status]) fail_('Unknown status.');
  if (!by) fail_('Enter your game name.');
  var sh = recruitSheet_(), last = sh.getLastRow();
  if (last < 2) fail_('That application was not found.');
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === id) {
      sh.getRange(i + 2, RECRUIT_HEADERS.indexOf('status') + 1, 1, 3).setValues([[status, by, new Date()]]);
      return { ok: true, recruit: true, id: id, status: status, nonce: nonce };
    }
  }
  fail_('That application was not found.');
}

// Player IDs of waiting applicants whose game profile is missing or more than 5 days old, for the daily
// game read to look up (at most `max`, newest applications first).
function recruitPending_(p) {
  leaderKey_(p);
  var max = Math.max(1, Math.min(20, Number(p.max) || 5)), sh = recruitSheet_(), last = sh.getLastRow();
  if (last < 2) return { ok: true, uids: [] };
  var rows = sh.getRange(2, 1, last - 1, RECRUIT_HEADERS.length).getValues(), out = [], seen = {}, old = Date.now() - 5 * 864e5;
  var S = RECRUIT_HEADERS.indexOf('status'), U = RECRUIT_HEADERS.indexOf('uid'), A = RECRUIT_HEADERS.indexOf('profileAt');
  for (var i = rows.length - 1; i >= 0 && out.length < max; i--) {
    var uid = String(rows[i][U]), at = rows[i][A];
    if (rows[i][S] !== 'waiting' || seen[uid] || !/^\d{6,24}$/.test(uid)) continue;
    seen[uid] = true;
    if (!at || (at instanceof Date ? at.getTime() : Date.parse(at)) < old) out.push(uid);
  }
  return { ok: true, uids: out };
}

// The game profiles the daily read found, written beside each application with that player ID.
function recruitProfiles_(p) {
  leaderKey_(p);
  var list;
  try { list = JSON.parse(typeof p.profiles === 'string' ? p.profiles : '[]'); } catch (e) { fail_('The profiles did not arrive intact.'); }
  if (!Array.isArray(list) || list.length > 20) fail_('Up to 20 profiles at a time.');
  var sh = recruitSheet_(), last = sh.getLastRow(), done = 0;
  if (last < 2) return { ok: true, saved: 0 };
  var uids = sh.getRange(2, RECRUIT_HEADERS.indexOf('uid') + 1, last - 1, 1).getValues(), col = RECRUIT_HEADERS.indexOf('profile') + 1;
  list.forEach(function (pr) {
    if (!pr || !/^\d{6,24}$/.test(String(pr.uid))) return;
    var text = JSON.stringify(pr).slice(0, 4000);
    for (var i = 0; i < uids.length; i++) if (String(uids[i][0]) === String(pr.uid)) { sh.getRange(i + 2, col, 1, 2).setValues([[text, new Date()]]); done++; }
  });
  return { ok: true, saved: done };
}

function recruitCodes_(p, nonce) {
  leaderKey_(p);
  var list;
  try { list = JSON.parse(typeof p.codes === 'string' ? p.codes : '[]'); } catch (e) { fail_('The codes did not arrive intact.'); }
  if (!Array.isArray(list) || list.length > 40) fail_('Up to 40 invite codes.');
  var clean = list.map(function (c) { return { code: text_(String(c && c.code || ''), 24).toUpperCase(), alliance: text_(String(c && c.alliance || ''), 8), note: text_(String(c && c.note || ''), 60) }; })
    .filter(function (c) { return /^[A-Z0-9-]{4,24}$/.test(c.code); });
  props_().setProperty('RECRUIT_CODES', JSON.stringify(clean));
  return { ok: true, recruit: true, codes: clean, nonce: nonce };
}

// The answer is a tiny page that postMessages the result to the site. The form on the
// site listens for it and only then shows "Submitted — awaiting approval".
function answer_(payload) {
  var json = JSON.stringify(payload).replace(/</g, '\\u003c');
  var html = '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>' +
    // HtmlService nests this page inside a Google wrapper frame, so window.parent is not the
    // site; window.top is. The exact target origin keeps the result from leaking elsewhere.
    '<script>window.top.postMessage(' + json + ', ' + JSON.stringify(SITE_ORIGIN) + ');<\/script>' +
    '</body></html>';
  return HtmlService.createHtmlOutput(html)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
