'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('../textgen-core.js');

test('solid colour wraps the text in one tag', () => {
  assert.strictEqual(T.build({ text: 'POW', mode: 'solid', colors: ['#ff0000'] }), '<color=#F00>POW</color>');
  assert.strictEqual(T.build({ text: 'POW', mode: 'solid', colors: ['#123456'] }), '<color=#123456>POW</color>');
});

test('gradient runs from the first colour to the last and skips spaces', () => {
  const s = T.build({ text: 'A B', mode: 'gradient', colors: ['#FF0000', '#0000FF'] });
  assert.strictEqual(s, '<color=#F00>A</color> <color=#00F>B</color>');
});

test('short tags drop repeats and closing tags', () => {
  const s = T.build({ text: 'AAAA', mode: 'gradient', colors: ['#FF0000', '#FF0000'], short: true });
  assert.strictEqual(s, '<#F00>AAAA');
});

test('bold, italic and size wrap the whole text', () => {
  assert.strictEqual(T.build({ text: 'x', colors: ['#FFF'], bold: true, italic: true, size: 30 }), '<size=30><b><i><color=#FFF>x</color></i></b></size>');
});

test('a typed < cannot open a tag', () => {
  const s = T.build({ text: '<b>hi', colors: ['#FFF'] });
  assert.ok(!s.includes('<b>'));
});

test('colour per word cycles the colours', () => {
  assert.strictEqual(T.build({ text: 'a b c', mode: 'words', colors: ['#F00', '#0F0'] }), '<color=#F00>a</color> <color=#0F0>b</color> <color=#F00>c</color>');
});

test('preview turns only known tags into styles and escapes everything else', () => {
  const h = T.preview('<b><color=#590080>X</color></b><#EA5>8<script>alert(1)</script>');
  assert.ok(h.includes('<span style="font-weight:800"><span style="color:#590080">X</span></span>'));
  assert.ok(h.includes('color:#EEAA55'));
  assert.ok(!h.includes('<script>'));
  assert.ok(h.includes('&lt;script&gt;'));
});

test('preview attributes cannot be broken out of', () => {
  const h = T.preview('<color=#F00" onmouseover="x>y</color><size=1" onclick="z>q</size>');
  assert.ok(!/onmouseover|onclick/.test(h.replace(/&[a-z]+;/g, '')) || !/<span[^>]*on(mouseover|click)/.test(h));
  assert.ok(!/<span[^>]*on(mouseover|click)/.test(h));
});

test('preview of every real signature in our rosters is balanced and safe', () => {
  const root = path.join(__dirname, '..', 'data');
  const files = [];
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'history') walk(p); } else if (e.name === 'latest.json') files.push(p); });
  if (fs.existsSync(root)) walk(root);
  let n = 0;
  files.forEach(f => { const doc = JSON.parse(fs.readFileSync(f, 'utf8')); (doc.members || []).forEach(m => { const mood = m.moodStr || (m.profile && m.profile.extra && m.profile.extra.moodStr); if (!mood) return; n++;
    const h = T.preview(mood);
    assert.strictEqual((h.match(/<span/g) || []).length, (h.match(/<\/span>/g) || []).length);
    assert.ok(!/<(?!\/?span|br>)/.test(h), 'only spans and line breaks');
  }); });
  assert.ok(n > 0 || files.length === 0, 'found signatures to check');
  console.log('# signatures checked: ' + n);
});

test('picture to text art: one glyph per cell, short colour tags, runs share a tag', () => {
  const w = 4, h = 2, data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { const left = i % w < 2; data.set(left ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4); }
  const a = T.art({ width: w, height: h, data }, 4, { aspect: 2 });
  assert.strictEqual(a.rows, 1);
  assert.ok(a.text.endsWith('<#F00>88<#00F>88'));
  assert.strictEqual(a.length, a.text.length);
});

test('transparent pixels become spaces', () => {
  const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0]);
  const a = T.art({ width: 2, height: 1, data }, 2, { aspect: 1 });
  assert.ok(a.text.endsWith('<#F00>8'));
});
