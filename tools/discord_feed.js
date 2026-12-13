#!/usr/bin/env node
// Reads new gift codes and the weekly Lucky Rose from Discord and saves them for the site in
// data/gifts/codes.json and data/gifts/roses.json. Run by .github/workflows/discord-feed.yml.
//
// The bot lives in a server the site owner runs. Discord's Follow button copies posts from an
// announcement channel (the official #all-gift-codes, and POW's #lucky-roses when it is one) into a
// channel there, so the bot never has to join anyone else's server. It only reads:
//   DISCORD_CODES_CHANNEL_ID  the channel that follows the official #all-gift-codes channel
//   DISCORD_ROSES_CHANNEL_ID  the channel with the weekly Lucky Rose posts
//   DISCORD_BOT_TOKEN         the bot's token (a GitHub secret, never in the repo)
// Both can be the same channel; it is then read once. Either can be left out. A run that can't read a
// channel it was given fails with a message saying why, and leaves the saved files as they were.
'use strict';
const fs = require('node:fs'), path = require('node:path');
const G = require('../gifts-core.js');

const API = 'https://discord.com/api/v10';
const ROOT = path.join(__dirname, '..');
const FILES = { codes: path.join(ROOT, 'data', 'gifts', 'codes.json'), roses: path.join(ROOT, 'data', 'gifts', 'roses.json') };
const PAGES = { codes: 1, roses: 2 }; // 100 messages a page; the files keep what came before
const SNOWFLAKE = /^\d{15,22}$/;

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

// env: the variables above. Returns which files changed. fetchFn and wait are swapped out in tests.
async function run({ env = process.env, fetchFn = fetch, now = Date.now(), wait = ms => new Promise(r => setTimeout(r, ms)), files = FILES } = {}) {
  const token = (env.DISCORD_BOT_TOKEN || '').trim();
  const channels = { codes: (env.DISCORD_CODES_CHANNEL_ID || '').trim(), roses: (env.DISCORD_ROSES_CHANNEL_ID || '').trim() };
  if (!channels.codes && !channels.roses) throw new FeedError('No channel IDs are set. Add DISCORD_CODES_CHANNEL_ID and DISCORD_ROSES_CHANNEL_ID as repository variables.');
  if (!token) throw new FeedError('The DISCORD_BOT_TOKEN secret is missing.');
  for (const [k, id] of Object.entries(channels)) if (id && !SNOWFLAKE.test(id)) throw new FeedError(`DISCORD_${k.toUpperCase()}_CHANNEL_ID should be the channel's number, like 1234567890123456789.`);

  const changed = [];
  // One channel can carry both feeds; read it once, as deep as the deeper feed needs.
  const read = {};
  const messagesFor = (k, which) => {
    const id = channels[k];
    const pages = Math.max(...Object.keys(channels).filter(o => channels[o] === id).map(o => PAGES[o]));
    if (!read[id]) read[id] = getMessages(fetchFn, token, id, which, pages, wait);
    return read[id];
  };
  if (channels.codes) {
    const messages = await messagesFor('codes', channels.roses === channels.codes ? 'gift codes and lucky roses' : 'gift codes');
    const saved = readJson(files.codes, { schema: 1, codes: [] });
    const codes = G.mergeCodes(saved.codes, messages, now);
    if (writeJson(files.codes, { schema: 1, source: 'Discord, following the official Last Z gift code channel', codes })) changed.push('codes');
  }
  if (channels.roses) {
    const messages = await messagesFor('roses', 'lucky roses');
    const saved = readJson(files.roses, { schema: 1, weeks: [] });
    const weeks = G.mergeRoses(saved.weeks, messages);
    if (writeJson(files.roses, { schema: 1, source: "POW's #lucky-roses posts", weeks })) changed.push('roses');
  }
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

module.exports = { run, FeedError, explain };
