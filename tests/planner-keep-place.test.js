// Guards the "keep the user's place" rules in planner.js, so a later change can't bring back the jump to the top.
// Every edit redraws the planner; these checks make sure the redraw can still put the user back where they were.
// No dependencies:  node tests/planner-keep-place.test.js
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var src = fs.readFileSync(path.join(__dirname, '..', 'planner.js'), 'utf8');
var failures = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
}

test('every <details> section has a data-keep key, so its open state survives a redraw', function () {
  var tags = src.match(/<details\b[^>]*>/g) || [];
  assert.ok(tags.length >= 6, 'expected the planner\'s details sections, found ' + tags.length);
  tags.forEach(function (t) { assert.ok(/data-keep="/.test(t), 'missing data-keep: ' + t); });
});

test('data-keep keys are unique per screen (no two plain keys alike)', function () {
  var keys = (src.match(/data-keep="([^"$]+)"/g) || []).map(function (k) { return k; });
  assert.strictEqual(new Set(keys).size, keys.length, 'duplicate keys: ' + keys.join(', '));
});

test('render() draws into the [data-view] box, never over the whole planner (which would shut the drawer)', function () {
  var body = src.slice(src.indexOf('function render() {'));
  body = body.slice(0, body.indexOf('\n  }\n'));
  assert.ok(/view\.innerHTML\s*=/.test(body), 'render should set view.innerHTML');
  assert.ok(!/root\.innerHTML\s*=\s*`/.test(body), 'render must not replace root.innerHTML with the page');
  assert.ok(/notePlace\(view\)/.test(body) && /restorePlace\(view,place,true\)/.test(body), 'render must note and restore the place');
});

test('every drawer() call names its item, so an edit updates the open drawer in place', function () {
  var calls = (src.match(/\bdrawer\(`/g) || []).length;
  var named = ["`,key);", "`,'h:'+id);", "`,'pick:'+slot);"].filter(function (end) { return src.indexOf(end) >= 0; }).length;
  assert.strictEqual(calls, 3, 'expected 3 drawer calls (research/building detail, hero editor, hero picker), found ' + calls + '; give any new one an item id');
  assert.strictEqual(named, 3, 'a drawer call lost its item id');
});

test('scroll boxes that are restored include the research tree, tabs and tables', function () {
  var m = src.match(/SCROLLERS=\[([^\]]*)\]/);
  assert.ok(m, 'SCROLLERS list missing');
  ['.p-stage', '.p-tabs', '.p-table'].forEach(function (s) { assert.ok(m[1].indexOf("'" + s + "'") >= 0, s + ' missing'); });
});

console.log(passed + ' passed, ' + failures + ' failed');
process.exit(failures ? 1 : 0);
