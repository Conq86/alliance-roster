// Checks for app-install.js: which browsers get the install prompt, the iPhone steps or the in-app warning.
// No dependencies:  node tests/app-install.test.js
'use strict';
var assert = require('assert');
var A = require('../app-install.js');
var failures = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
}
var UA = {
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidWebView: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
  androidFacebook: 'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.0;]',
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  iphoneInstagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101',
  iphoneWebView: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  ipadDesktopMode: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  windowsChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  windowsFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  macEdge: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  macFirefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0'
};

test('Chrome on Android and Windows can install with the browser prompt', function () {
  var a = A.detect(UA.androidChrome, false, false), w = A.detect(UA.windowsChrome, false, false);
  assert.strictEqual(a.android, true); assert.strictEqual(a.inApp, false); assert.strictEqual(a.ios, false);
  assert.strictEqual(w.android, false); assert.strictEqual(w.inApp, false); assert.strictEqual(w.firefox, false);
});
test('in-app browsers are spotted on Android and iPhone', function () {
  assert.strictEqual(A.detect(UA.androidFacebook).inApp, true);
  assert.strictEqual(A.detect(UA.androidWebView).inApp, true);
  assert.strictEqual(A.detect(UA.iphoneInstagram).inApp, true);
  assert.strictEqual(A.detect(UA.iphoneWebView).inApp, true);
});
test('real iPhone browsers get the Home Screen steps, not the in-app warning', function () {
  var s = A.detect(UA.iphoneSafari), c = A.detect(UA.iphoneChrome);
  assert.strictEqual(s.ios, true); assert.strictEqual(s.inApp, false);
  assert.strictEqual(c.ios, true); assert.strictEqual(c.inApp, false);
});
test('an iPad asking for the desktop site still counts as iPad', function () {
  assert.strictEqual(A.detect(UA.ipadDesktopMode, false, true).ios, true);
  assert.strictEqual(A.detect(UA.ipadDesktopMode, false, false).ios, false);
});
test('Firefox on a computer is told to use Chrome or Edge', function () {
  assert.strictEqual(A.detect(UA.windowsFirefox).firefox, true);
});
test('the installed app hides the button and is never called an in-app browser', function () {
  var i = A.detect(UA.iphoneWebView, true, false);
  assert.strictEqual(i.installed, true); assert.strictEqual(i.inApp, false);
});

test('an iPad in Safari (which says it is a Mac) gets the Add to Home Screen steps', function () {
  var i = A.detect(UA.ipadDesktopMode, false, true), s = A.steps(i);
  assert.strictEqual(i.ios, true); assert.strictEqual(i.macSafari, false);
  assert.match(s.title, /Home Screen/); assert.match(s.body, /Share/); assert.match(s.body, /Add to Home Screen/); assert.match(s.body, /iPad/);
});
test('Safari on a Mac gets File > Add to Dock; Chrome, Edge and Firefox on a Mac do not', function () {
  var s = A.detect(UA.macSafari, false, false);
  assert.strictEqual(s.macSafari, true); assert.strictEqual(s.ios, false);
  assert.match(A.steps(s).body, /Add to Dock/);
  [UA.macChrome, UA.macEdge, UA.macFirefox, UA.windowsChrome, UA.iphoneSafari].forEach(function (ua) { assert.strictEqual(A.detect(ua, false, false).macSafari, false, ua); });
  assert.doesNotMatch(A.steps(A.detect(UA.macChrome)).body, /Dock/);
});
test('every browser gets install steps it can follow', function () {
  Object.keys(UA).forEach(function (k) { var s = A.steps(A.detect(UA[k], false, k === 'ipadDesktopMode')); assert.ok(s.title && s.body, k); });
});

console.log('\n' + passed + ' passed, ' + failures + ' failed');
process.exit(failures ? 1 : 0);
