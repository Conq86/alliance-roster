'use strict';
// Canyon Clash sits inside the site's own pages, so a class name it invents can pick up a site-wide
// rule by accident. That happened once: the timer's squad chips used "who", which the members page
// styles at full width, and the timer text was squeezed to one word a line. This test keeps the
// page's own classes apart from the site's styles, while still letting it use the shared parts.
const assert = require('node:assert/strict'), { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'canyon.js'), 'utf8');

// Parts of the site the page is meant to share.
const SHARED = new Set(['btn', 'primary', 'quiet', 'panel', 'notice', 'row', 'spread', 'segmented', 'eyebrow',
  'heading', 'subhead', 'empty', 'small', 'muted', 'load-error', 'link-button']);

function canyonClasses() {
  const out = new Set();
  for (const m of src.matchAll(/class="([^"]*)"/g)) {
    // Template parts like sq-${s} or h-${h} stand for a set of names; keep the fixed part.
    const fixed = m[1].replace(/\$\{[^}]*\}/g, ' ');
    for (const c of fixed.split(/\s+/)) if (/^[a-z][\w-]*[a-z0-9]$/i.test(c)) out.add(c);
  }
  for (const c of ['you', 'sq-A', 'sq-B', 'sq-C', 'sq-D', 'at-t', 'at-b', 'at-r', 'at-l']) out.add(c);
  return [...out].filter(c => !SHARED.has(c));
}

test('the page reads its own class names from canyon.js', () => {
  const own = canyonClasses();
  for (const c of ['cc-timers', 'cc-at', 'cc-what', 'cc-who', 'cc-names', 'sq']) assert.ok(own.includes(c), c);
});

test('no site-wide stylesheet styles a class that only Canyon Clash uses', () => {
  const sheets = fs.readdirSync(root).filter(f => f.endsWith('.css') && f !== 'canyon.css');
  assert.ok(sheets.includes('headquarters.css'));
  const clashes = [];
  for (const f of sheets) {
    const css = fs.readFileSync(path.join(root, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const c of canyonClasses()) {
      const re = new RegExp('\\.' + c.replace(/[-]/g, '\\-') + '(?![\\w-])');
      if (re.test(css)) clashes.push(`${c} in ${f}`);
    }
  }
  assert.deepEqual(clashes, []);
});
