// POW 713 app: the "Get the app" buttons install this site as an app on a phone or computer.
// - Chrome, Edge and Samsung Internet (Android and desktop) get the browser's own install prompt.
// - iPhone and iPad browsers can't be prompted, so the button shows the Add to Home Screen steps for that
//   exact browser. Safari moved Share: iOS 18 and older show it in the toolbar, iOS 26 hides it behind ⋯
//   (right of the address bar) and iOS 27 behind the ≡ page menu (left of the address bar), per Apple's
//   iPhone User Guide. Safari's version comes from "Version/NN" (iOS 26+ freezes the "iPhone OS" number).
//   The Bottom and Top tab layouts still show Share itself, so the steps say to tap it if it is there.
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
    var ver = /Version\/(\d+)/.exec(ua);
    var iosBrowser = !ios ? null : /CriOS/.test(ua) ? 'chrome' : /EdgiOS|FxiOS|OPiOS|DuckDuckGo|Brave/.test(ua) ? 'other' : 'safari';
    return {installed: !!standalone, ios: ios, android: android, inApp: !standalone && inApp,
      ipad: ios && (/iPad/.test(ua) || (!!touchMac && !/iPhone|iPod/.test(ua))), iosBrowser: iosBrowser,
      safariVersion: iosBrowser === 'safari' && ver ? +ver[1] : null,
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

  // Small line pictures of the buttons Apple's guide names, so the steps match what is on screen.
  var ICON = {
    pageMenu: '<path d="M4 7h16M4 12h12M4 17h8"/>',
    more: '<circle cx="12" cy="12" r="9.5"/><circle cx="7.5" cy="12" r=".9" fill="currentColor"/><circle cx="12" cy="12" r=".9" fill="currentColor"/><circle cx="16.5" cy="12" r=".9" fill="currentColor"/>',
    share: '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M8.5 10H6.5a1.5 1.5 0 0 0-1.5 1.5v8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-8A1.5 1.5 0 0 0 17.5 10h-2"/>',
    viewMore: '<circle cx="12" cy="12" r="9.5"/><path d="M8 10.5l4 4 4-4"/>',
    addHome: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/>'
  };
  function ic(name, label) {
    return '<span class="app-ic" role="img" aria-label="' + label + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[name] + '</svg></span>';
  }
  // Safari's bottom bar on iOS 27 (compact layout), with the ≡ button ringed.
  var BAR = '<figure class="app-bar" aria-hidden="true"><svg viewBox="0 0 320 64">' +
    '<rect x="6" y="12" width="70" height="40" rx="20" class="app-bar-pill"/><path d="M33 25l-7 7 7 7M49 25l7 7-7 7" class="app-bar-line"/>' +
    '<rect x="84" y="12" width="182" height="40" rx="20" class="app-bar-pill"/>' +
    '<circle cx="106" cy="32" r="17" class="app-bar-ring"/><path d="M98 26h16M98 32h12M98 38h8" class="app-bar-hit"/>' +
    '<text x="130" y="37" class="app-bar-text">conq86.github.io</text>' +
    '<path d="M250 27a7 7 0 1 0 2 5M252 24v5h-5" class="app-bar-line"/>' +
    '<rect x="274" y="12" width="40" height="40" rx="20" class="app-bar-pill"/><rect x="288" y="24" width="13" height="13" rx="3" class="app-bar-line"/><path d="M285 33v-9a3 3 0 0 1 3-3h9" class="app-bar-line"/>' +
    '</svg><figcaption>Safari\'s bar may look like this.</figcaption></figure>';

  // The Add to Home Screen steps for the browser and Safari version this is.
  function iosSteps(i) {
    var where = i.ipad ? 'iPad' : 'iPhone', first, tip = '';
    var shareStep = '<li>Tap <b>Share</b> ' + ic('share', 'Share button') + '.</li>';
    var addStep = '<li>Tap <b>View More</b> ' + ic('viewMore', 'View More button') + ' (or scroll down), then tap <b>Add to Home Screen</b> ' + ic('addHome', 'Add to Home Screen') + '.' +
      '<span class="app-sub">Not in the list? Scroll to the bottom, tap <b>Edit Actions</b>, then add it.</span></li>';
    var lastStep = '<li>Tap <b>Add</b> (if you see <b>Open as Web App</b>, leave it on). Open POW 713 from your Home Screen from now on.</li>';
    var shareHere = ' If you already see the <b>Share</b> button ' + ic('share', 'Share button') + ' on screen, tap it and skip to step 3.';
    if (i.iosBrowser === 'chrome') {
      first = '<li>Tap <b>Share</b> ' + ic('share', 'Share button') + ' at the right end of the address bar.</li>';
      return {title: 'Add POW 713 to your Home Screen', ownNote: true,
        body: '<ol>' + first + addStep + lastStep + '</ol>' + iosNote};
    }
    if (i.iosBrowser === 'other') {
      first = '<li>Open this browser\'s menu (<b>⋯</b> or <b>≡</b>), then tap <b>Share</b> ' + ic('share', 'Share button') + '.</li>';
      return {title: 'Add POW 713 to your Home Screen', ownNote: true,
        body: '<ol>' + first + addStep + lastStep + '</ol><p class="app-note">If you can\'t find Add to Home Screen here, open this page in <b>Safari</b> and tap <b>Get the app</b> there.</p>' + iosNote};
    }
    var v = i.safariVersion;
    if (i.ipad) {
      first = '<li>Tap <b>Share</b> ' + ic('share', 'Share button') + ' at the top, next to the address bar.' +
        '<span class="app-sub">Don\'t see it? Tap <b>≡</b> ' + ic('pageMenu', 'page menu button') + ' or <b>⋯</b> ' + ic('more', 'More button') + ' by the address bar, then tap Share.</span></li>';
      return {title: 'Add POW 713 to your Home Screen', ownNote: true, body: '<ol>' + first + addStep + lastStep + '</ol>' + iosNote};
    }
    if (v && v < 26) {
      first = '<li>Tap <b>Share</b> ' + ic('share', 'Share button') + ' in the bar at the bottom of the screen.' +
        '<span class="app-sub">If the bar is hidden, scroll up a little to bring it back.</span></li>';
      return {title: 'Add POW 713 to your Home Screen', ownNote: true, body: '<ol>' + first + addStep + lastStep + '</ol>' + iosNote};
    }
    if (v === 26) {
      first = '<li>Tap <b>⋯</b> ' + ic('more', 'More button') + ' on the right of the address bar.' +
        '<span class="app-sub">If the bar has shrunk, scroll up a little to bring the buttons back.' + shareHere + '</span></li>';
    } else if (v) {
      first = '<li>Tap <b>≡</b> ' + ic('pageMenu', 'page menu button') + ' on the left of the address bar.' + BAR +
        '<span class="app-sub">If the bar has shrunk, scroll up a little to bring the buttons back.' + shareHere + '</span></li>';
    } else {
      first = '<li>Tap <b>≡</b> ' + ic('pageMenu', 'page menu button') + ' on the left of the address bar, or <b>⋯</b> ' + ic('more', 'More button') + ' on its right.' + BAR +
        '<span class="app-sub">' + shareHere.slice(1) + '</span></li>';
    }
    return {title: 'Add POW 713 to your Home Screen', ownNote: true, body: '<ol>' + first + shareStep + addStep + lastStep + '</ol>' + iosNote};
  }
  var iosNote = '<p class="app-note">The app keeps its own saved progress, separate from the browser. If you already saved planner progress here, open the planner, tap <b>Export backup</b>, then <b>Import backup</b> in the app.</p>';

  function steps(i) {
    if (i.inApp) return {
      title: 'Open the site in your browser first',
      body: '<p>This page is open inside another app, like Facebook, Messenger or Discord. That view can\'t install the POW app, and it may not keep your planner progress.</p>' +
        '<ol><li>Tap the <b>⋯</b> or <b>⋮</b> menu in this view.</li><li>Choose <b>Open in browser</b> (or Open in Chrome / Open in Safari).</li><li>Tap <b>Get the app</b> again there.</li></ol>' +
        '<p>Or copy the link and paste it into Chrome or Safari.</p>',
      copy: true
    };
    if (i.ios) return iosSteps(i);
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
      (s.ownNote ? '' : '<p class="app-note">Planner progress stays on the device it was saved on. To move it to another phone or computer, use <b>Export backup</b> and <b>Import backup</b> in the planner.</p>') +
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
