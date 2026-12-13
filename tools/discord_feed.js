#!/usr/bin/env node
// Gathers new gift codes and the weekly Lucky Rose and saves them for the site in
// data/gifts/codes.json and data/gifts/roses.json. Run by .github/workflows/discord-feed.yml.
//
// Two kinds of source, each used only when it is set up:
//
// Discord. The bot lives in a server the site owner runs. Discord's Follow button copies posts from an
// announcement channel (the official #all-gift-codes, and POW's #lucky-roses when it is one) into a
// channel there, so the bot never has to join anyone else's server. It only reads:
//   DISCORD_CODES_CHANNEL_ID  the channel that follows the official #all-gift-codes channel
//   DISCORD_ROSES_CHANNEL_ID  the channel with the weekly Lucky Rose posts
//   DISCORD_BOT_TOKEN         the bot's token (a GitHub secret, never in the repo)
// Both can be the same channel; it is then read once. Either can be left out. A run that can't read a
// channel it was given fails with a message saying why, after saving whatever else it did read.
//
// A public weekly rose log page, read with its owners' permission:
//   ROSE_PAGE_URL  the page's https address (a GitHub secret, so it is never printed or committed)
// It is read politely: once every six hours, hourly around the weekly change until the new week shows,
// with a plain User-Agent and no cookies. If the page can't be read or its table changes shape, the run
// keeps the weeks it already had and says so as a warning.
//
// Where both sources give the same week, the one written later wins.
'use strict';
const fs = require('node:fs'), path = require('node:path');
const G = require('../gifts-core.js');

const API = 'https://discord.com/api/v10';
const ROOT = path.join(__dirname, '..');
const FILES = { codes: path.join(ROOT, 'data', 'gifts', 'codes.json'), roses: path.join(ROOT, 'data', 'gifts', 'roses.json') };
const PAGES = { codes: 1, roses: 2 }; // 100 messages a page; the files keep what came before
const SNOWFLAKE = /^\d{15,22}$/;
const SERVER_OFFSET = -2;                 // Last Z server time is UTC-2; a rose week starts Monday 00:00 there
const PAGE = { timeoutMs: 20000, maxBytes: 2 * 1024 * 1024,
  userAgent: 'POW713-alliance-site/1 (weekly Lucky Rose check; +https://github.com/Conq86/alliance-roster)' };

class FeedError extends Error {}

// What a Discord error means for whoever set the bot up.
function explain(status, which) {
  if (status === 401) return 'Discord refused the bot token. Make a new token in the Discord developer site (Bot → Reset Token) and save it as the DISCORD_BOT_TOKEN secret.';
  if (status === 403) return `The bot can't read the ${which} channel. In your Discord server, give the bot's role View Channel and Read Message History on that channel.`;
  if (status === 404) return `Discord has no ${which} channel with that ID, or the bot isn't in the server that has it. Check the channel ID (right-click the channel → Copy Channel ID) and that the bot was added to the server.`;
  return `Discord answered ${status} for the ${which} channel.`;
}

async function getMessages(fetchFn, token, channel, which, pages, wait) {
  const out = [];
  let before = '';
  for (let page = 0; page < pages; page++) {
    let res;
    for (let tries = 0; ; tries++) {
      res = await fetchFn(`${API}/channels/${channel}/messages?limit=100${before ? '&before=' + before : ''}`, {
        headers: { Authorization: 'Bot ' + token, 'User-Agent': 'DiscordBot (https://github.com/Conq86/alliance-roster, 1)' } });
      if (res.status !== 429 || tries >= 3) break;
      const body = await res.json().catch(() => ({}));
      await wait(Math.min(30, Number(body.retry_after) || 2) * 1000);
    }
    if (!res.ok) throw new FeedError(explain(res.status, which));
    const list = await res.json();
    if (!Array.isArray(list)) throw new FeedError(`Discord sent something unexpected for the ${which} channel.`);
    out.push(...list);
    if (list.length < 100) break;
    before = list[list.length - 1].id;
  }
  // Without the Message Content Intent, Discord gives the bot every message with its words blanked.
  if (out.length && !out.some(G.hasText))
    throw new FeedError(`Every message in the ${which} channel came back empty. Switch on "Message Content Intent" for the bot (Discord developer site → your app → Bot → Privileged Gateway Intents).`);
  return out;
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}
// Writes a file only when its contents change, so a run with nothing new makes no commit.
function writeJson(file, data) {
  const text = JSON.stringify(data, null, 2) + '\n';
  let old = null;
  try { old = fs.readFileSync(file, 'utf8'); } catch (e) {}
  if (old === text) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return true;
}

// Whether this run should look at the rose log page. Runs come at :07, :27 and :47; only the :07 one
// may read it, every sixth hour, or every hour while this server week has no rose yet.
function pageDue(weeks, now, force) {
  if (force) return true;
  const d = new Date(now);
  if (d.getUTCMinutes() >= 20) return false;
  if (d.getUTCHours() % 6 === 0) return true;
  const found = G.currentRose(weeks, now, SERVER_OFFSET);
  return !(found && found.current);
}

// The weeks in the rose log page. Throws a PageError (a warning, not a failure) when it can't be used.
class PageError extends Error {}
async function readPage(fetchFn, url, now) {
  let res;
  try {
    res = await fetchFn(url, { headers: { 'User-Agent': PAGE.userAgent, Accept: 'text/html' }, redirect: 'follow',
      credentials: 'omit', signal: AbortSignal.timeout(PAGE.timeoutMs) });
  } catch (e) { throw new PageError('The rose log page could not be reached (' + (e.name === 'TimeoutError' ? 'it timed out' : 'network error') + ').'); }
  if (!res.ok) throw new PageError(`The rose log page answered ${res.status}.`);
  if (res.url && !/^https:/i.test(res.url)) throw new PageError('The rose log page redirected away from https, so it was not used.');
  const html = await res.text();
  if (html.length > PAGE.maxBytes) throw new PageError('The rose log page was far bigger than expected, so it was not used.');
  const log = G.parseWeekLog(html, now);
  if (!log.weeks.length) throw new PageError(`The rose log page had no week rows that could be read (${log.rows} table rows). Its layout may have changed; the saved weeks were kept.`);
  return log.weeks;
}

// env: the variables above. Returns which files changed. fetchFn, wait and warn are swapped out in tests.
async function run({ env = process.env, fetchFn = fetch, now = Date.now(), wait = ms => new Promise(r => setTimeout(r, ms)),
  warn = msg => console.log('::warning::' + msg), files = FILES } = {}) {
  const token = (env.DISCORD_BOT_TOKEN || '').trim();
  const channels = { codes: (env.DISCORD_CODES_CHANNEL_ID || '').trim(), roses: (env.DISCORD_ROSES_CHANNEL_ID || '').trim() };
  const pageUrl = (env.ROSE_PAGE_URL || '').trim();
  const useDiscord = !!(channels.codes || channels.roses);
  if (!useDiscord && !pageUrl) { warn('Nothing is set up yet: no Discord channel IDs and no ROSE_PAGE_URL secret.'); return []; }
  if (pageUrl) {
    let ok = false;
    try { ok = new URL(pageUrl).protocol === 'https:'; } catch (e) {}
    if (!ok) throw new FeedError('The ROSE_PAGE_URL secret should be the full https:// address of the rose log page.');
  }
  if (useDiscord && !token) throw new FeedError('The DISCORD_BOT_TOKEN secret is missing.');
  for (const [k, id] of Object.entries(channels)) if (id && !SNOWFLAKE.test(id)) throw new FeedError(`DISCORD_${k.toUpperCase()}_CHANNEL_ID should be the channel's number, like 1234567890123456789.`);

  const changed = [];
  let discordError = null;
  // One channel can carry both feeds; read it once, as deep as the deeper feed needs.
  const read = {};
  const messagesFor = (k, which) => {
    const id = channels[k];
    const pages = Math.max(...Object.keys(channels).filter(o => channels[o] === id).map(o => PAGES[o]));
    if (!read[id]) read[id] = getMessages(fetchFn, token, id, which, pages, wait);
    return read[id];
  };
  const attempt = async (k, which) => {
    try { return await messagesFor(k, which); }
    catch (e) { if (!(e instanceof FeedError)) throw e; discordError = discordError || e; return null; }
  };

  if (channels.codes) {
    const messages = await attempt('codes', channels.roses === channels.codes ? 'gift codes and lucky roses' : 'gift codes');
    if (messages) {
      const saved = readJson(files.codes, { schema: 1, codes: [] });
      const codes = G.mergeCodes(saved.codes, messages, now);
      if (writeJson(files.codes, { schema: 1, source: 'Discord, following the official Last Z gift code channel', codes })) changed.push('codes');
    }
  }

  const saved = readJson(files.roses, { schema: 1, weeks: [] });
  let weeks = saved.weeks || [];
  let roseNews = false;
  if (channels.roses) {
    const messages = await attempt('roses', 'lucky roses');
    if (messages) { weeks = G.mergeRoses(weeks, messages); roseNews = true; }
  }
  if (pageUrl && pageDue(weeks, now, env.FORCE_WEB === '1')) {
    try { weeks = G.mergeWeeks(weeks, await readPage(fetchFn, pageUrl, now)); roseNews = true; }
    catch (e) { if (!(e instanceof PageError)) throw e; warn(e.message); }
  }
  if (roseNews && writeJson(files.roses, { schema: 1, source: 'Weekly Lucky Rose posts', weeks })) changed.push('roses');

  if (discordError) throw discordError;
  return changed;
}

if (require.main === module) {
  run().then(changed => {
    console.log(changed.length ? 'Updated: ' + changed.join(', ') : 'Nothing new.');
  }).catch(e => {
    // ::error:: puts the message on the run's summary page in GitHub.
    console.error(e instanceof FeedError ? '::error::' + e.message : e);
    process.exit(1);
  });
}

module.exports = { run, FeedError, explain, pageDue, PAGE };
