(function (root) {
  'use strict';
  // Coloured text for Last Z: the game shows Unity TextMeshPro rich-text tags typed into a profile
  // signature (checked in the PC client on Dec 31 2026). The tags here are the ones POW and POWX members
  // already use in their signatures: <color=#hex>, the short <#hex>, <b>, <i>, <size=N>, <line-height=N>.
  // Pure functions: build the tagged text, show a preview of it, and turn a picture into text art.
  var MAX_SEEN = 32757;  // the longest signature in our own daily read, so a length the game accepts

  function hex2rgb(h) {
    h = String(h || '').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(h, 16);
    return /^[0-9a-f]{6}$/i.test(h) ? [n >> 16 & 255, n >> 8 & 255, n & 255] : null;
  }
  function rgb2hex(c, short) {
    if (short) return '#' + c.map(function (v) { return Math.round(v / 17).toString(16); }).join('').toUpperCase();
    return '#' + c.map(function (v) { var s = Math.round(v).toString(16); return s.length < 2 ? '0' + s : s; }).join('').toUpperCase();
  }
  // #FF0000 -> #F00 when nothing is lost; with `round`, the nearest of the 4,096 short colours.
  function compact(h, round) {
    var c = hex2rgb(h);
    if (!c) return h;
    var exact = c.every(function (v) { return v % 17 === 0; });
    return exact || round ? rgb2hex(c, true) : rgb2hex(c, false);
  }
  function mix(a, b, t) { return [0, 1, 2].map(function (i) { return a[i] + (b[i] - a[i]) * t; }); }
  // Colour along stops at t from 0 to 1.
  function along(stops, t) {
    if (stops.length === 1) return stops[0];
    var f = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(f));
    return mix(stops[i], stops[i + 1], f - i);
  }
  function rainbow(t) {
    var h = t * 300, s = 1, l = .55, c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(h / 60 % 2 - 1)), m = l - c / 2;
    var p = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : [x, 0, c];
    return p.map(function (v) { return (v + m) * 255; });
  }
  function escapeTags(s) { return String(s).replace(/</g, '\u2039'); }  // a typed "<" can't open a tag by mistake

  // o: { text, mode: 'solid' | 'gradient' | 'rainbow' | 'words', colors: ['#hex', ...], bold, italic, size, short }
  // Gives the text with tags, ready to paste into the signature box.
  function build(o) {
    var text = escapeTags(o.text || ''), mode = o.mode || 'solid', stops = (o.colors || []).map(hex2rgb).filter(Boolean);
    if (!stops.length) stops = [[255, 200, 61]];
    var tag = function (c) { var h = compact(rgb2hex(c, false), !!o.short); return o.short ? '<' + h + '>' : '<color=' + h + '>'; };
    var close = o.short ? '' : '</color>', body = '';
    if (mode === 'solid') body = tag(stops[0]) + text + close;
    else if (mode === 'words') {
      var words = text.split(/(\s+)/), n = 0;
      body = words.map(function (w) { if (!w.trim()) return w; var c = stops[n++ % stops.length]; return tag(c) + w + close; }).join('');
    } else {
      var chars = Array.from(text), visible = chars.filter(function (ch) { return ch.trim(); }).length, k = 0, last = '';
      body = chars.map(function (ch) {
        if (!ch.trim()) return ch;
        var t = visible > 1 ? k++ / (visible - 1) : 0, c = mode === 'rainbow' ? rainbow(t) : along(stops, t), open = tag(c);
        if (o.short && open === last) return ch;   // the same short colour again needs no new tag
        last = open;
        return open + ch + close;
      }).join('');
    }
    if (o.italic) body = '<i>' + body + '</i>';
    if (o.bold) body = '<b>' + body + '</b>';
    if (o.size) body = '<size=' + Math.round(o.size) + '>' + body + '</size>';
    return body;
  }

  // The tagged text as safe HTML for a preview: only the tags above become styles; everything else is text.
  // opts.sizes false leaves out <size> (text art uses a tiny size that only reads well in the game).
  function preview(src, opts) {
    var sizes = !(opts && opts.sizes === false);
    var out = '', stack = [], re = /<(\/?)(color|b|i|size|line-height|align|cspace|pos|sprite)(?:=?([^<>]{0,40}))?>|<(#[0-9a-f]{3,8})>/gi, last = 0, m;
    var esc = function (s) { return s.replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var openSpan = function (style) { out += '<span style="' + style + '">'; stack.push('span'); };
    var closeOne = function () { if (stack.length) { stack.pop(); out += '</span>'; } };
    var shortOpen = 0;
    while ((m = re.exec(src))) {
      out += esc(src.slice(last, m.index)).replace(/\n/g, '<br>');
      last = re.lastIndex;
      if (m[4]) { while (shortOpen) { closeOne(); shortOpen--; } var c4 = hex2rgb(m[4].slice(0, 7).length === 4 ? m[4].slice(0, 4) : m[4].slice(0, 7)); if (c4) { openSpan('color:' + rgb2hex(c4)); shortOpen = 1; } continue; }
      var closing = m[1] === '/', name = m[2].toLowerCase(), val = (m[3] || '').trim();
      if (name === 'sprite') { out += '<span class="tg-sprite" title="game picture">▣</span>'; continue; }
      if (closing) { if (['color', 'b', 'i', 'size'].indexOf(name) >= 0) closeOne(); continue; }
      if (name === 'color') { var c = hex2rgb(val.replace(/^=?/, '').slice(0, 7)); openSpan(c ? 'color:' + rgb2hex(c) : ''); }
      else if (name === 'b') openSpan('font-weight:800');
      else if (name === 'i') openSpan('font-style:italic');
      else if (name === 'size') { var n = Number(val); openSpan(sizes && isFinite(n) && n > 0 ? 'font-size:' + Math.min(60, n) / 30 + 'em' : ''); }
    }
    out += esc(src.slice(last)).replace(/\n/g, '<br>');
    while (stack.length) closeOne();
    return out;
  }

  // A picture as coloured text art, the way some members draw theirs: each row is runs of one glyph with
  // short colour tags. img: { width, height, data } (RGBA). cols: characters a row. Gives { text, rows, cols, length }.
  function art(img, cols, o) {
    o = o || {};
    var glyph = o.glyph || '8', aspect = o.aspect || 2.1, rows = Math.max(1, Math.round(img.height / img.width * cols / aspect));
    var lines = [];
    for (var r = 0; r < rows; r++) {
      var line = '', prev = '';
      for (var c = 0; c < cols; c++) {
        var x0 = Math.floor(c * img.width / cols), x1 = Math.max(x0 + 1, Math.floor((c + 1) * img.width / cols));
        var y0 = Math.floor(r * img.height / rows), y1 = Math.max(y0 + 1, Math.floor((r + 1) * img.height / rows));
        var sum = [0, 0, 0], a = 0, n = 0;
        for (var y = y0; y < y1; y++) for (var x = x0; x < x1; x++) { var i = (y * img.width + x) * 4; sum[0] += img.data[i]; sum[1] += img.data[i + 1]; sum[2] += img.data[i + 2]; a += img.data[i + 3]; n++; }
        var px = a / n < 64 ? null : sum.map(function (v) { return v / n; });
        if (!px) { line += ' '; continue; }   // a space shows no colour, so it keeps the run's tag
        var t = '<' + rgb2hex(px, true) + '>';
        if (t !== prev) { line += t; prev = t; }
        line += glyph;
      }
      lines.push(line.replace(/\s+$/, ''));
    }
    var head = '<align=left><size=' + (o.size || 3.75) + '><cspace=0.08px><line-height=' + (o.lineHeight || 2.3) + '>\n';
    var text = head + lines.join('\n');
    return { text: text, rows: rows, cols: cols, length: text.length };
  }

  var api = { MAX_SEEN: MAX_SEEN, hex2rgb: hex2rgb, rgb2hex: rgb2hex, compact: compact, build: build, preview: preview, art: art };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.POWTextCore = api;
})(typeof window !== 'undefined' ? window : this);
