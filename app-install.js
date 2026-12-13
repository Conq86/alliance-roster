// POW 713 app: the "Get the app" buttons install this site as an app on a phone or computer.
// - Chrome, Edge and Samsung Internet (Android and desktop) get the browser's own install prompt.
// - iPhone and iPad browsers can't be prompted, so the button shows the Share > Add to Home Screen steps.
//   An iPad in Safari's desktop mode says it is a Mac; a touch screen gives it away.
// - Safari on a Mac can't be prompted either; it gets File > Add to Dock.
// - In-app browsers (a link opened inside Facebook, Messenger, Instagram, Discord and the like) can't
//   install and often lose saved data, so the button says to open the site in the real browser first.
// Any element with data-appinstall is a "Get the app" button. Static ones start hidden and are shown here.
(function (root) {
  'use strict';
  var IN_APP = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|Line\/|Snapchat|musical_ly|BytedanceWebview|TikTok|Discord|Twitter|WhatsApp|MicroMessenger|GSA\//;

  // Pure, so tests can check it: what kind of browser is this?
  function detect(ua, standalone, touchMac) {
    ua = String(ua || '');
    var ios = /iPhone|iPad|iPod/.test(ua) || !!touchMac;
    var android = /Android/.test(ua);
    // Android WebViews say "; wv)"; iOS in-app views leave out the "Safari/" token every real iOS browser has.
    var inApp = IN_APP.test(ua) || (android && /; wv\)/.test(ua)) || (ios && !/Safari\//.test(ua));
    var otherBrowser = /Chrome\/|Chromium|CriOS|Edg\/|EdgiOS|OPR\/|Firefox\/|FxiOS/.test(ua);
    return {installed: !!standalone, ios: ios, android: android, inApp: !standalone && inApp,
      firefox: /Firefox\//.test(ua) && !android && !ios,
      macSafari: !ios && /Macintosh/.test(ua) && /Safari\//.test(ua) && !otherBrowser};
  }

  var win = typeof window === 'object' ? window : null;
  var deferred = null, justInstalled = false, dialog = null;

  function info() {
    if (!win) return detect('', false, false);
    var standalone = justInstalled || (win.matchMedia && (win.matchMedia('(display-mode: standalone)').matches || win.matchMedia('(display-mode: window-controls-overlay)').matches)) || win.navigator.standalone === true;
    var touchMac = /Macintosh/.test(win.navigator.userAgent) && win.navigator.maxTouchPoints > 1;
    return detect(win.navigator.userAgent, standalone, touchMac);
  }

  function refreshButtons() {
    if (!win) return;
    var hide = info().installed;
    win.document.querySelectorAll('[data-appinstall]').forEach(function (b) { b.hidden = hide; });
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]; }); }

  function steps(i) {
    if (i.inApp) return {
      title: 'Open the site in your browser first',
      body: '<p>This page is open inside another app, like Facebook, Messenger or Discord. That view can\'t install the POW app, and it may not keep your planner progress.</p>' +
        '<ol><li>Tap the <b>⋯</b> or <b>⋮</b> menu in this view.</li><li>Choose <b>Open in browser</b> (or Open in Chrome / Open in Safari).</li><li>Tap <b>Get the app</b> again there.</li></ol>' +
        '<p>Or copy the link and paste it into Chrome or Safari.</p>',
      copy: true
    };
    if (i.ios) return {
      title: 'Add POW 713 to your Home Screen',
      body: '<ol><li>Tap the <b>Share</b> button (the square with the arrow). On iPad it is at the top right; on iPhone at the bottom or top. If you don\'t see it, tap <b>⋯</b> first.</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>. Open POW 713 from your Home Screen from now on.</li></ol>' +
        '<p class="app-note">On iPhone and iPad the app keeps its own saved progress, separate from Safari. If you already saved planner progress in Safari, open the planner there, tap <b>Export backup</b>, then <b>Import backup</b> in the app.</p>'
    };
    if (i.android) return {
      title: 'Install the POW 713 app',
      body: '<ol><li>Open the browser menu (<b>⋮</b>, top right in Chrome).</li><li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li><li>Tap <b>Install</b>. Open POW 713 from your home screen from now on.</li></ol>' +
        '<p class="app-note">The app uses the same saved progress as Chrome on this phone, so nothing is lost.</p>'
    };
    if (i.macSafari) return {
      title: 'Add POW 713 to your Dock',
      body: '<ol><li>In the menu bar at the top of the screen, click <b>File</b>.</li><li>Choose <b>Add to Dock</b>, then click <b>Add</b>.</li><li>Open POW 713 from your Dock from now on.</li></ol>' +
        '<p class="app-note">Add to Dock needs macOS Sonoma or newer. On an older Mac, open this page in <b>Chrome</b> or <b>Edge</b> and press <b>Get the app</b> there.</p>'
    };
    if (i.firefox) return {
      title: 'Install with Chrome or Edge',
      body: '<p>Firefox on a computer can\'t install web apps. Open this page in <b>Chrome</b> or <b>Edge</b> and press <b>Get the app</b> there.</p><p class="app-note">Progress saved in Firefox stays in Firefox. Use <b>Export backup</b> in the planner to move it.</p>'
    };
    return {
      title: 'Install the POW 713 app',
      body: '<ol><li>Look for the <b>install</b> icon at the right end of the address bar (a screen with a down arrow).</li><li>Or open the browser menu and choose <b>Install POW 713</b> (in Edge: Apps, then Install this site as an app).</li></ol>' +
        '<p class="app-note">The app uses the same saved progress as this browser.</p>'
    };
  }

  function showSteps() {
    var d = win.document, s = steps(info());
    if (!dialog) {
      dialog = d.createElement('dialog'); dialog.className = 'dialog app-dialog'; dialog.setAttribute('aria-labelledby', 'appDialogTitle');
      dialog.addEventListener('click', function (e) {
        if (e.target === dialog || e.target.closest('[data-appclose]')) dialog.close();
        var c = e.target.closest('[data-appcopy]');
        if (c) {
          var done = function () { c.textContent = 'Link copied'; };
          if (win.navigator.clipboard && win.navigator.clipboard.writeText) win.navigator.clipboard.writeText(win.location.href).then(done, function () { c.textContent = win.location.href; });
          else c.textContent = win.location.href;
        }
      });
      d.body.appendChild(dialog);
    }
    dialog.innerHTML = '<div class="dialog-top"><strong>GET THE APP</strong><button class="close" data-appclose aria-label="Close">×</button></div>' +
      '<div class="dialog-body"><h2 id="appDialogTitle">' + esc(s.title) + '</h2>' + s.body +
      '<p class="app-note">Planner progress stays on the device it was saved on. To move it to another phone or computer, use <b>Export backup</b> and <b>Import backup</b> in the planner.</p>' +
      '<div class="row">' + (s.copy ? '<button class="btn primary" data-appcopy>Copy link</button>' : '') + '<button class="btn" data-appclose>Close</button></div></div>';
    if (dialog.showModal) { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute('open', '');
  }

  function open() {
    if (!win) return;
    var menu = win.document.getElementById('menuSheet'); if (menu && menu.open) menu.close(); // the menu sheet (headquarters.js)
    var i = info();
    if (i.installed) return;
    if (deferred && !i.inApp) {
      var e = deferred; deferred = null;
      e.prompt();
      e.userChoice.then(function (c) { if (c && c.outcome === 'accepted') { justInstalled = true; refreshButtons(); } }, function () {});
      return;
    }
    showSteps();
  }

  if (win) {
    win.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferred = e; });
    win.addEventListener('appinstalled', function () { deferred = null; justInstalled = true; refreshButtons(); if (dialog && dialog.open) dialog.close(); });
    win.document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-appinstall]');
      if (b) { e.preventDefault(); open(); }
    });
    var start = function () {
      refreshButtons();
      // The service worker lets the app open offline and is what some browsers check before offering install.
      if ('serviceWorker' in win.navigator && win.isSecureContext) win.navigator.serviceWorker.register('sw.js').catch(function () {});
    };
    if (win.document.readyState === 'loading') win.document.addEventListener('DOMContentLoaded', start); else start();
  }

  var api = {detect: detect, steps: steps, open: open, refresh: refreshButtons,
    installed: function () { return info().installed; }, inApp: function () { return info().inApp; }, ios: function () { return info().ios; }};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.POWApp = api;
})(this);
