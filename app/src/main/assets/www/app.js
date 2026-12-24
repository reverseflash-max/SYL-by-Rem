/* SYL by Rem. The cast map is the app; everything else serves it. */
(function () {
  'use strict';
  var Core = window.SYLCore;
  var bridge = window.AndroidBridge || null;

  var CLOTHS = {
    cloth: '#1E4636', ink: '#26324A', oxblood: '#5A2730',
    slate: '#3E4A4A', ochre: '#7A5A24', plum: '#4A3049'
  };
  var MATERIALS = [
    { id: 'cloth', name: 'Green cloth', colour: '#1E4636' },
    { id: 'ink', name: 'Ink', colour: '#26324A' },
    { id: 'oxblood', name: 'Oxblood', colour: '#5A2730' },
    { id: 'paper', name: 'Paper', colour: '#E9E7DE' }
  ];
  var LABEL_SUGGESTIONS = ['Sister', 'Brother', 'Mother', 'Father', 'Married',
    'Serves', 'Follows', 'Loves', 'Hates', 'Owes a debt', 'Travelling together', 'Friends'];

  /* ---------- state and saving ---------- */

  function loadLibrary() {
    try {
      var raw = bridge && bridge.load ? bridge.load() : localStorage.getItem('syl-rem-library');
      if (raw) return Core.sanitiseLibrary(JSON.parse(raw));
    } catch (err) { /* a damaged save must never brick the app */ }
    return Core.emptyLibrary();
  }

  var lib = loadLibrary();
  var ui = {
    screen: lib.books.length ? 'books' : 'welcome',
    focusId: null,
    highlightId: null,
    groupFilter: null,
    search: '',
    connectFromId: null,
    map: { x: 0, y: 0, k: 1, fittedFor: null },
    sheet: null,
    toastTimer: null
  };

  function save() {
    var raw = JSON.stringify(lib);
    try {
      if (bridge && bridge.save) bridge.save(raw);
      else localStorage.setItem('syl-rem-library', raw);
    } catch (err) { toast('SYL could not save just then. Your cast is still on screen.'); }
  }

  function currentBook() {
    return Core.bookById(lib, lib.settings.currentBookId) || lib.books[0] || null;
  }

  function esc(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function groupColour(character) {
    var group = lib.groups.find(function (g) { return g.id === character.group; });
    return group ? group.colour : '#6B7268';
  }

  function todayString(offsetDays) {
    var date = new Date();
    date.setDate(date.getDate() + (offsetDays || 0));
    return date.getFullYear() + '-' +
      String(date.getMonth() + 1).padStart(2, '0') + '-' +
      String(date.getDate()).padStart(2, '0');
  }

  function toast(words, actionLabel, action) {
    var el = document.getElementById('toast');
    el.innerHTML = '<div class="words">' + esc(words) + '</div>' +
      (actionLabel ? '<button type="button" id="toast-action">' + esc(actionLabel) + '</button>' : '');
    el.hidden = false;
    if (actionLabel) {
      document.getElementById('toast-action').addEventListener('click', function () {
        hideToast(); if (action) action();
      });
    }
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(hideToast, 6000);
  }
  function hideToast() { document.getElementById('toast').hidden = true; }

  /* ---------- sample library ---------- */

  function addSampleLibrary() {
    var sample = window.SYL_SAMPLE;
    if (!sample) return null;
    var existing = lib.books.find(function (b) { return b.sample; });
    if (existing) { lib.settings.currentBookId = existing.id; return existing; }
    var book = {
      id: 'sample-book', title: sample.book.title, author: sample.book.author,
      totalChapters: sample.book.totalChapters, currentChapter: sample.book.currentChapter,
      cloth: 'cloth', sample: true, finished: false
    };
    lib.books.push(book);
    sample.groups.forEach(function (g) {
      lib.groups.push({ id: 'sample-' + g.id, bookId: book.id, name: g.name, colour: g.colour });
    });
    sample.characters.forEach(function (c) {
      lib.characters.push({
        id: 'sample-' + c.id, bookId: book.id, name: c.name,
        group: c.group ? 'sample-' + c.group : null,
        role: c.role || '', note: c.note || '',
        firstChapter: c.firstChapter, lastChapter: c.lastChapter,
        x: null, y: null, source: 'reader'
      });
    });
    sample.connections.forEach(function (c, index) {
      lib.connections.push({
        id: 'sample-thread-' + index, bookId: book.id,
        a: 'sample-' + c.a, b: 'sample-' + c.b, label: c.label,
        kind: Core.guessKind(c.label), chapter: c.chapter, source: c.source
      });
    });
    /* A reading year for the sample, ending today, so the library card can be
       judged as it will actually look. Removing the sample removes it. */
    var pattern = [1, 0, 2, 1, 0, 0, 3, 1, 2, 0, 1, 1, 0, 2, 4, 0, 1, 0, 2, 1];
    for (var i = 0; i < 220; i++) {
      var chapters = pattern[i % pattern.length];
      if (chapters > 0) {
        lib.readingLog.push({
          id: 'sample-read-' + i, bookId: book.id,
          date: todayString(-(219 - i)), chapters: chapters
        });
      }
    }
    lib.settings.currentBookId = book.id;
    save();
    return book;
  }

  function removeSampleLibrary() {
    var sample = lib.books.find(function (b) { return b.sample; });
    if (!sample) return;
    lib.books = lib.books.filter(function (b) { return b.id !== sample.id; });
    lib.characters = lib.characters.filter(function (c) { return c.bookId !== sample.id; });
    lib.connections = lib.connections.filter(function (c) { return c.bookId !== sample.id; });
    lib.groups = lib.groups.filter(function (g) { return g.bookId !== sample.id; });
    lib.readingLog = lib.readingLog.filter(function (e) { return e.bookId !== sample.id; });
    lib.settings.currentBookId = lib.books.length ? lib.books[0].id : null;
    save();
  }

  /* ---------- rendering shell ---------- */

  function render() {
    document.body.dataset.material = lib.settings.material || 'cloth';
    document.body.dataset.screen = ui.screen;
    var screen = document.getElementById('screen');
    screen.className = ui.screen === 'cast' ? 'map-screen' : '';
    if (ui.screen === 'welcome') screen.innerHTML = welcomeHtml();
    else if (ui.screen === 'books') screen.innerHTML = booksHtml();
    else if (ui.screen === 'cast') screen.innerHTML = castHtml();
    else if (ui.screen === 'year') screen.innerHTML = yearHtml();
    else if (ui.screen === 'settings') screen.innerHTML = settingsHtml();
    renderTabs();
    bindScreen();
    if (ui.screen === 'cast') initMap();
  }

  function renderTabs() {
    var tabs = document.getElementById('tabs');
    if (ui.screen === 'welcome') { tabs.innerHTML = ''; tabs.style.display = 'none'; return; }
    tabs.style.display = 'flex';
    var items = [['books', 'Books'], ['cast', 'Cast'], ['year', 'Year']];
    tabs.innerHTML = items.map(function (item) {
      var current = ui.screen === item[0] || (item[0] === 'books' && ui.screen === 'settings');
      return '<button type="button" data-tab="' + item[0] + '"' +
        (current ? ' aria-current="page"' : '') + '>' + item[1] + '</button>';
    }).join('');
    tabs.querySelectorAll('[data-tab]').forEach(function (button) {
      button.addEventListener('click', function () {
        var target = button.dataset.tab;
        if (target === 'cast' && !currentBook()) { openAddBook(); return; }
        ui.screen = target;
        ui.connectFromId = null;
        render();
      });
    });
  }

  function go(screen) { ui.screen = screen; render(); }

  /* ---------- welcome ---------- */

  function welcomeHtml() {
    return '<div class="welcome">' +
      '<div class="wordmark">SYL</div>' +
      '<h1>Remember everyone in the book you are reading.</h1>' +
      '<p>One map of the cast and how they connect. It grows as you read, ' +
      'and it never looks anything up, so it cannot spoil the ending.</p>' +
      '<svg class="welcome-map" viewBox="0 0 340 150" aria-hidden="true">' +
      '<path d="M62,78 Q120,30 178,62" stroke="#C9A227" fill="none" stroke-width="2"/>' +
      '<path d="M62,78 Q150,128 238,96" stroke="#B3402E" fill="none" stroke-width="2"/>' +
      '<path d="M178,62 Q220,54 238,96" stroke="#7D94B0" fill="none" stroke-width="2"/>' +
      '<circle cx="62" cy="78" r="24" fill="#5B7A4F"/><circle cx="62" cy="78" r="31" fill="none" stroke="#D3AC3C" stroke-width="2"/>' +
      '<circle cx="178" cy="62" r="20" fill="#3F6B6B"/><circle cx="238" cy="96" r="17" fill="#8A5A44"/>' +
      '<text x="62" y="84" text-anchor="middle" class="welcome-initials">MV</text>' +
      '<text x="178" y="68" text-anchor="middle" class="welcome-initials">TV</text>' +
      '<text x="238" y="102" text-anchor="middle" class="welcome-initials">CR</text>' +
      '<text x="62" y="126" text-anchor="middle" class="welcome-name">Mara</text>' +
      '<text x="178" y="104" text-anchor="middle" class="welcome-name">Tomas</text>' +
      '<text x="238" y="132" text-anchor="middle" class="welcome-name">Captain Rook</text></svg>' +
      '<button type="button" class="primary" id="welcome-add">Add a book</button>' +
      '<button type="button" class="secondary" id="welcome-sample">See a sample cast first</button>' +
      '<div class="ribbon-strip" aria-hidden="true"></div></div>';
  }

  /* ---------- books ---------- */

  function coverHtml(book, big) {
    var colour = CLOTHS[book.cloth] || CLOTHS.cloth;
    var progress = book.totalChapters
      ? Math.min(100, Math.round((book.currentChapter / book.totalChapters) * 100)) : 0;
    return '<div class="cover" style="background:' + colour + '">' +
      '<div class="cover-ribbon" style="height:' + Math.max(12, progress) + '%"></div>' +
      (big && book.totalChapters
        ? '<div class="cover-ribbon-label" style="top:' + Math.max(12, progress) + '%">chapter ' +
          book.currentChapter + '</div>' : '') +
      '<div class="cover-title">' + esc(book.title) + '</div>' +
      (book.author ? '<div class="cover-author">' + esc(book.author) + '</div>' : '') +
      (book.sample ? '<div class="cover-sample">Sample cast, invented book</div>' : '') +
      '</div>';
  }

  function booksHtml() {
    var book = currentBook();
    if (!book) return welcomeHtml();
    var cast = Core.visibleCharacters(lib, book);
    var hidden = Core.hiddenCount(lib, book);
    var forgetting = Core.aboutToForget(lib, book, 3);
    var others = lib.books.filter(function (b) { return b.id !== book.id; });

    var html = '<div class="top-row"><div class="wordmark">SYL</div>' +
      '<button type="button" class="text-button" id="open-settings">Settings</button></div>' +
      '<div class="page">' + coverHtml(book, true);

    html += '<div class="chapter-control">' +
      '<div class="chapter-line"><div class="chapter-words">' +
      (book.finished
        ? 'You finished this book.'
        : 'You are at <strong>chapter ' + book.currentChapter + '</strong>' +
          (book.totalChapters ? ' of ' + book.totalChapters : '')) +
      '</div><div class="stepper">' +
      '<button type="button" id="chapter-down" aria-label="One chapter back">−</button>' +
      '<button type="button" id="chapter-up" aria-label="One chapter on">+</button>' +
      '</div></div>';
    if (book.totalChapters) {
      html += '<input type="range" class="ribbon-range" id="chapter-range" min="1" max="' +
        book.totalChapters + '" value="' + book.currentChapter + '" aria-label="Chapter you have reached">';
    }
    html += '</div>';

    html += '<button type="button" class="primary" id="open-cast">Open the cast' +
      (cast.length ? ' (' + cast.length + ' people)' : '') + '</button>';

    if (hidden.total > 0 && !book.finished) {
      html += '<div class="waiting-line"><strong>' + hidden.total +
        (hidden.total === 1 ? ' thing waits' : ' things wait') +
        ' past chapter ' + book.currentChapter + '.</strong> ' +
        'Imported facts SYL is holding back until you get there. ' +
        'Anything you added yourself is always shown.</div>';
    }

    if (forgetting.length) {
      html += '<h2 class="section-title">About to forget</h2>' +
        '<p class="section-note">Their ink is fading on the map. Tap for a ten-second refresher.</p>';
      html += forgetting.map(function (c) {
        return '<button type="button" class="forget-row" data-person="' + c.id + '">' +
          '<span class="avatar" style="background:' + groupColour(c) + ';opacity:' +
          Core.inkFor(c, book).toFixed(2) + '">' + esc(initials(c.name)) + '</span>' +
          '<span class="who"><span class="name">' + esc(c.name) + '</span><br>' +
          '<span class="why">' + esc(c.role || 'Not seen since chapter ' + c.lastChapter) +
          ' · last seen chapter ' + c.lastChapter + '</span></span></button>';
      }).join('');
    }

    html += '<h2 class="section-title">Your shelf</h2>';
    html += others.map(function (other) {
      var count = Core.visibleCharacters(lib, other).length;
      return '<button type="button" class="shelf-row" data-book="' + other.id + '">' +
        '<span class="mini-cover" style="background:' + (CLOTHS[other.cloth] || CLOTHS.cloth) + '"></span>' +
        '<span class="who"><span class="name">' + esc(other.title) + '</span><br>' +
        '<span class="why">' + (other.author ? esc(other.author) + ' · ' : '') +
        'chapter ' + other.currentChapter + ' · ' + count + ' people</span></span></button>';
    }).join('');
    html += '<div style="margin-top:18px"><button type="button" class="secondary" id="add-book">Add a book</button></div>';
    if (!lib.books.some(function (b) { return b.sample; })) {
      html += '<div style="margin-top:10px"><button type="button" class="secondary" id="add-sample">Look at the sample cast</button></div>';
    }
    html += '</div>';
    return html;
  }

  function setChapter(book, next) {
    var before = book.currentChapter;
    var max = book.totalChapters || 9999;
    book.currentChapter = Math.max(1, Math.min(max, next));
    book.finished = book.totalChapters ? book.currentChapter >= book.totalChapters && book.finished : book.finished;
    if (book.currentChapter > before) {
      Core.logReading(lib, book.id, todayString(0), book.currentChapter - before);
      var revealed = Core.hiddenCount(lib, Object.assign({}, book, { currentChapter: before })).total -
        Core.hiddenCount(lib, book).total;
      save(); render();
      if (revealed > 0) {
        toast(revealed + (revealed === 1 ? ' held-back fact is' : ' held-back facts are') +
          ' now on the map.', 'See the cast', function () { go('cast'); });
      }
    } else {
      save(); render();
    }
  }

  /* ---------- cast map ---------- */

  function castHtml() {
    var book = currentBook();
    if (!book) return welcomeHtml();
    var cast = Core.visibleCharacters(lib, book);
    var threads = Core.visibleConnections(lib, book);
    var hidden = Core.hiddenCount(lib, book);
    var groups = Core.groupsOf(lib, book.id);

    var html = '<div class="cast-head">' +
      '<div class="book-name">' + esc(book.title) + '</div>' +
      '<div class="cast-count">' + cast.length + (cast.length === 1 ? ' person' : ' people') +
      ' · ' + threads.length + (threads.length === 1 ? ' connection' : ' connections') +
      ' · chapter ' + book.currentChapter + '</div>' +
      '<div class="search-wrap"><input type="text" id="cast-search" placeholder="Who are you looking for?" ' +
      'value="' + esc(ui.search) + '" autocomplete="off">' +
      '<div class="search-results" id="search-results" hidden></div></div></div>';

    if (groups.length) {
      html += '<div class="chip-row" role="group" aria-label="Filter by group">' +
        '<button type="button" class="chip" data-group="" aria-pressed="' + (!ui.groupFilter) + '">Everyone</button>' +
        groups.map(function (g) {
          return '<button type="button" class="chip" data-group="' + g.id + '" aria-pressed="' +
            (ui.groupFilter === g.id) + '"><span class="dot" style="background:' + g.colour + '"></span>' +
            esc(g.name) + '</button>';
        }).join('') + '</div>';
    }

    html += '<div id="map-wrap">';
    if (ui.connectFromId) {
      var from = Core.characterById(lib, ui.connectFromId);
      html += '<div class="connect-banner"><span>Tap the person ' +
        esc(from ? from.name : '') + ' connects to, or search for them</span>' +
        '<button type="button" id="cancel-connect">Cancel</button></div>';
    } else if (hidden.total > 0 && !book.finished) {
      html += '<div class="map-waiting">' + hidden.total +
        ' held back past chapter ' + book.currentChapter + '</div>';
    }
    html += '<svg id="map" role="img" aria-label="Map of the cast and how they connect"></svg>';
    html += '<div class="map-tools">' +
      '<button type="button" id="map-fit">Fit</button>' +
      ((ui.focusId || ui.highlightId) ? '<button type="button" id="map-unfocus">Everyone</button>' : '') +
      '</div>';
    if (!cast.length) {
      html += '<div class="map-empty"><div class="stitched" aria-hidden="true"></div>' +
        '<h2>Nobody here yet.</h2>' +
        '<p>Add the first person you meet. Just a name is enough, and they ' +
        'appear here straight away.</p></div>';
    }
    html += '</div>';

    html += '<div class="cast-actions">' +
      '<div class="capture-row">' +
      '<button type="button" id="capture-photo">Photo a page<small>tap the names</small></button>' +
      '<button type="button" id="capture-say">Say it<small>“Mara is Tomas’s sister”</small></button>' +
      '<button type="button" id="capture-paste">Paste a page<small>or a cast list</small></button>' +
      '</div>' +
      '<button type="button" class="primary" id="add-someone">+ Someone new</button>' +
      '</div>';
    return html;
  }

  /* Deterministic layout: group clusters on a ring, then a short force
     settle. Positions are saved on each person, so the map stays where
     your memory left it. Only people without a position get placed. */
  function layoutCast(book, cast, threads) {
    var needsLayout = cast.some(function (c) { return c.x == null || c.y == null; });
    if (!needsLayout) return;
    var groups = Core.groupsOf(lib, book.id);
    var anchors = {};
    groups.forEach(function (g, i) {
      var angle = (i / Math.max(1, groups.length)) * Math.PI * 2 - Math.PI / 2;
      var radius = groups.length > 1 ? 330 : 0;
      anchors[g.id] = { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
    });
    var perGroupCount = {};
    cast.forEach(function (c, i) {
      if (c.x != null && c.y != null) return;
      var anchor = anchors[c.group] || { x: 0, y: 0 };
      var n = perGroupCount[c.group || 'none'] = (perGroupCount[c.group || 'none'] || 0) + 1;
      var angle = n * 2.399963; /* golden angle, even spread, no clumps */
      var radius = 34 * Math.sqrt(n);
      c.x = anchor.x + Math.cos(angle) * radius;
      c.y = anchor.y + Math.sin(angle) * radius;
      if (!c.group && cast.length > 12) {
        c.x = Math.cos(i * 2.399963) * 120;
        c.y = Math.sin(i * 2.399963) * 120;
      }
    });
    /* Settle only when a lot of people arrived at once (the sample, a
       pasted cast list). One new person should not move everyone else. */
    var unplaced = cast.filter(function (c) { return c.justPlaced; }).length;
    if (cast.length > 14 && (unplaced > 4 || cast.every(function (c) { return c.justPlaced; }))) {
      settleLayout(cast, threads, anchors);
    }
    cast.forEach(function (c) { delete c.justPlaced; });
    save();
  }

  function settleLayout(cast, threads, anchors) {
    var byId = {};
    cast.forEach(function (c) { byId[c.id] = c; });
    for (var step = 0; step < 260; step++) {
      var cooling = 1 - step / 260;
      for (var i = 0; i < cast.length; i++) {
        for (var j = i + 1; j < cast.length; j++) {
          var a = cast[i], b = cast[j];
          var dx = b.x - a.x, dy = b.y - a.y;
          var distSq = dx * dx + dy * dy + 0.01;
          var dist = Math.sqrt(distSq);
          var push = Math.min(2.4, 2600 / distSq) * cooling;
          if (dist < 74) push += (74 - dist) * 0.05 * cooling;
          var ux = dx / dist, uy = dy / dist;
          a.x -= ux * push; a.y -= uy * push;
          b.x += ux * push; b.y += uy * push;
        }
      }
      threads.forEach(function (t) {
        var a = byId[t.a], b = byId[t.b];
        if (!a || !b) return;
        var dx = b.x - a.x, dy = b.y - a.y;
        var dist = Math.sqrt(dx * dx + dy * dy) + 0.01;
        var pull = (dist - 150) * 0.008 * cooling;
        var ux = dx / dist, uy = dy / dist;
        a.x += ux * pull; a.y += uy * pull;
        b.x -= ux * pull; b.y -= uy * pull;
      });
      cast.forEach(function (c) {
        var anchor = anchors[c.group];
        if (anchor) { c.x += (anchor.x - c.x) * 0.006 * cooling; c.y += (anchor.y - c.y) * 0.006 * cooling; }
        c.x += (0 - c.x) * 0.0015 * cooling;
        c.y += (0 - c.y) * 0.0015 * cooling;
      });
    }
  }

  function nodeRadius(character, degree, castSize) {
    var base = castSize <= 8 ? 27 : castSize <= 20 ? 21 : 16;
    return base + Math.min(9, degree * 1.1);
  }

  function initMap() {
    var book = currentBook();
    var wrap = document.getElementById('map-wrap');
    var svg = document.getElementById('map');
    if (!book || !wrap || !svg) return;
    var cast = Core.visibleCharacters(lib, book);
    var threads = Core.visibleConnections(lib, book);
    cast.forEach(function (c) { if (c.x == null) c.justPlaced = true; });
    layoutCast(book, cast, threads);

    if (ui.map.fittedFor !== book.id + ':' + cast.length) {
      fitMap(wrap, cast);
      ui.map.fittedFor = book.id + ':' + cast.length;
    }
    drawMap(book, cast, threads);
    bindMapGestures(book, cast, threads);
  }

  function fitMap(wrap, cast) {
    var rect = wrap.getBoundingClientRect();
    if (!cast.length || rect.width === 0) { ui.map = { x: rect.width / 2, y: rect.height / 2, k: 1, fittedFor: ui.map.fittedFor }; return; }
    var xs = cast.map(function (c) { return c.x; });
    var ys = cast.map(function (c) { return c.y; });
    var minX = Math.min.apply(null, xs) - 70, maxX = Math.max.apply(null, xs) + 70;
    var minY = Math.min.apply(null, ys) - 70, maxY = Math.max.apply(null, ys) + 70;
    var k = Math.min(rect.width / (maxX - minX), rect.height / (maxY - minY), 1.6);
    ui.map.k = Math.max(0.18, k);
    ui.map.x = rect.width / 2 - ((minX + maxX) / 2) * ui.map.k;
    ui.map.y = rect.height / 2 - ((minY + maxY) / 2) * ui.map.k;
  }

  function flyTo(character, zoom) {
    var wrap = document.getElementById('map-wrap');
    if (!wrap || !character) return;
    var rect = wrap.getBoundingClientRect();
    var targetK = zoom || Math.max(ui.map.k, 1.15);
    var start = { x: ui.map.x, y: ui.map.y, k: ui.map.k };
    var end = {
      k: targetK,
      x: rect.width / 2 - character.x * targetK,
      y: rect.height / 2 - character.y * targetK
    };
    var started = performance.now();
    function frame(now) {
      var t = Math.min(1, (now - started) / 420);
      var eased = 1 - Math.pow(1 - t, 3);
      ui.map.x = start.x + (end.x - start.x) * eased;
      ui.map.y = start.y + (end.y - start.y) * eased;
      ui.map.k = start.k + (end.k - start.k) * eased;
      moveMapWorld();
      if (t < 1) requestAnimationFrame(frame);
      else {
        var book = currentBook();
        if (book) drawMap(book, Core.visibleCharacters(lib, book), Core.visibleConnections(lib, book));
      }
    }
    requestAnimationFrame(frame);
  }

  /* Pan, pinch and fly only move the world group. Rebuilding the whole
     SVG every frame made the map repaint 70 people and 120 threads per
     frame, which stalls software rasterisers and wastes battery. */
  function moveMapWorld() {
    var world = document.getElementById('map-world');
    if (world) {
      world.setAttribute('transform',
        'translate(' + ui.map.x + ',' + ui.map.y + ') scale(' + ui.map.k + ')');
    }
  }

  function drawMap(book, cast, threads) {
    var svg = document.getElementById('map');
    if (!svg || !book) return;
    var degree = {};
    threads.forEach(function (t) {
      degree[t.a] = (degree[t.a] || 0) + 1;
      degree[t.b] = (degree[t.b] || 0) + 1;
    });
    var byId = {};
    cast.forEach(function (c) { byId[c.id] = c; });

    var focusNeighbours = null;
    if (ui.focusId && byId[ui.focusId]) {
      focusNeighbours = {};
      focusNeighbours[ui.focusId] = true;
      threads.forEach(function (t) {
        if (t.a === ui.focusId) focusNeighbours[t.b] = true;
        if (t.b === ui.focusId) focusNeighbours[t.a] = true;
      });
    }

    var parts = ['<g id="map-world" transform="translate(' + ui.map.x + ',' + ui.map.y + ') scale(' + ui.map.k + ')">'];

    /* group names sit behind their cluster, like a chapter heading */
    if (!ui.focusId && cast.length > 14) {
      Core.groupsOf(lib, book.id).forEach(function (g) {
        var members = cast.filter(function (c) { return c.group === g.id; });
        if (members.length < 3) return;
        var cx = members.reduce(function (s, c) { return s + c.x; }, 0) / members.length;
        var top = Math.min.apply(null, members.map(function (c) { return c.y; }));
        parts.push('<text class="group-label" x="' + cx + '" y="' + (top - 42) +
          '" text-anchor="middle">' + esc(g.name) + '</text>');
      });
    }

    threads.forEach(function (t) {
      var a = byId[t.a], b = byId[t.b];
      if (!a || !b) return;
      var inFocus = !focusNeighbours || (focusNeighbours[t.a] && focusNeighbours[t.b] &&
        (t.a === ui.focusId || t.b === ui.focusId));
      var dimmedByGroup = ui.groupFilter && a.group !== ui.groupFilter && b.group !== ui.groupFilter;
      var opacity = inFocus ? (dimmedByGroup ? 0.08 : 0.62) : 0.05;
      var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      var dx = b.x - a.x, dy = b.y - a.y;
      var dist = Math.sqrt(dx * dx + dy * dy) || 1;
      var bend = Math.min(26, dist * 0.09);
      var cx = mx - (dy / dist) * bend, cy = my + (dx / dist) * bend;
      var path = 'M' + a.x + ',' + a.y + ' Q' + cx + ',' + cy + ' ' + b.x + ',' + b.y;
      parts.push('<path class="thread" d="' + path + '" stroke="' + Core.kindColour(t.kind) +
        '" stroke-width="' + (inFocus && ui.focusId ? 2.6 : 1.7) + '" opacity="' + opacity + '"/>');
      if (ui.focusId && inFocus && threads.filter(function (x) { return x.a === ui.focusId || x.b === ui.focusId; }).length <= 7) {
        parts.push('<text class="thread-label" x="' + cx + '" y="' + (cy - 5) +
          '" text-anchor="middle">' + esc(t.label) + '</text>');
      }
    });

    cast.forEach(function (c) {
      var r = nodeRadius(c, degree[c.id] || 0, cast.length);
      var ink = Core.inkFor(c, book);
      var inFocus = !focusNeighbours || focusNeighbours[c.id];
      var dimmedByGroup = ui.groupFilter && c.group !== ui.groupFilter;
      var opacity = inFocus ? (dimmedByGroup ? 0.16 : 1) : 0.14;
      var showLabel = cast.length <= 24 || ui.map.k > 0.62 ||
        (degree[c.id] || 0) >= 6 || c.id === ui.focusId || c.id === ui.highlightId || (focusNeighbours && focusNeighbours[c.id]);
      var labelOpacity = showLabel ? Math.max(0.5, ink) * opacity : 0;
      var firstName = c.name.split(' ')[0];
      var label = cast.length > 30 && ui.map.k < 0.9 && c.id !== ui.focusId && c.id !== ui.highlightId ? firstName : c.name;
      parts.push(
        '<g class="person" data-person="' + c.id + '" opacity="' + opacity + '">' +
        ((c.id === ui.focusId || c.id === ui.highlightId)
          ? '<circle cx="' + c.x + '" cy="' + c.y + '" r="' + (r + 7) +
            '" fill="none" stroke="#D3AC3C" stroke-width="2.5"/>' : '') +
        '<circle cx="' + c.x + '" cy="' + c.y + '" r="' + r + '" fill="' + groupColour(c) +
        '" fill-opacity="' + (0.35 + ink * 0.65).toFixed(2) + '"/>' +
        '<text class="initials" x="' + c.x + '" y="' + (c.y + r * 0.36) +
        '" text-anchor="middle" font-size="' + Math.round(r * 0.82) + '" opacity="' +
        (0.45 + ink * 0.55).toFixed(2) + '">' + esc(initials(c.name)) + '</text>' +
        '<text x="' + c.x + '" y="' + (c.y + r + 17) + '" text-anchor="middle" font-size="12.5" opacity="' +
        labelOpacity.toFixed(2) + '">' + esc(label) + '</text>' +
        '</g>'
      );
    });

    parts.push('</g>');
    svg.innerHTML = parts.join('');
  }

  function bindMapGestures(book, cast, threads) {
    var wrap = document.getElementById('map-wrap');
    var svg = document.getElementById('map');
    if (!wrap || !svg) return;
    var pointers = new Map();
    var drag = null;
    var pinch = null;
    var moved = 0;

    function toWorld(event) {
      var rect = wrap.getBoundingClientRect();
      return {
        x: (event.clientX - rect.left - ui.map.x) / ui.map.k,
        y: (event.clientY - rect.top - ui.map.y) / ui.map.k
      };
    }
    function personAt(event) {
      var world = toWorld(event);
      var best = null, bestDist = 1e9;
      cast.forEach(function (c) {
        var d = Math.hypot(c.x - world.x, c.y - world.y);
        var threshold = Math.max(30 / ui.map.k, 26);
        if (d < threshold && d < bestDist) { best = c; bestDist = d; }
      });
      return best;
    }
    var redrawQueued = false;
    function threadAt(event) {
      var world = toWorld(event);
      var byId = {};
      cast.forEach(function (c) { byId[c.id] = c; });
      var best = null, bestDist = 16 / ui.map.k + 8;
      threads.forEach(function (t) {
        var a = byId[t.a], b = byId[t.b];
        if (!a || !b) return;
        var dx = b.x - a.x, dy = b.y - a.y;
        var lenSq = dx * dx + dy * dy || 1;
        var u = Math.max(0, Math.min(1,
          ((world.x - a.x) * dx + (world.y - a.y) * dy) / lenSq));
        var d = Math.hypot(world.x - (a.x + u * dx), world.y - (a.y + u * dy));
        if (d < bestDist) { bestDist = d; best = t; }
      });
      return best;
    }
    function redraw() {
      if (redrawQueued) return;
      redrawQueued = true;
      requestAnimationFrame(function () {
        redrawQueued = false;
        drawMap(book, cast, threads);
      });
    }

    svg.addEventListener('pointerdown', function (event) {
      event.preventDefault();
      try { svg.setPointerCapture(event.pointerId); } catch (err) { /* older WebViews */ }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      moved = 0;
      if (pointers.size === 2) {
        var pts = Array.from(pointers.values());
        pinch = {
          dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
          k: ui.map.k, x: ui.map.x, y: ui.map.y,
          cx: (pts[0].x + pts[1].x) / 2, cy: (pts[0].y + pts[1].y) / 2
        };
        drag = null;
      } else {
        var person = personAt(event);
        drag = {
          person: person, startX: event.clientX, startY: event.clientY,
          mapX: ui.map.x, mapY: ui.map.y,
          personX: person ? person.x : 0, personY: person ? person.y : 0,
          draggingPerson: false
        };
      }
    });

    svg.addEventListener('pointermove', function (event) {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch && pointers.size === 2) {
        var pts = Array.from(pointers.values());
        var dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        var rect = wrap.getBoundingClientRect();
        var newK = Math.max(0.16, Math.min(3.2, pinch.k * (dist / pinch.dist)));
        var cx = pinch.cx - rect.left, cy = pinch.cy - rect.top;
        ui.map.x = cx - ((cx - pinch.x) / pinch.k) * newK;
        ui.map.y = cy - ((cy - pinch.y) / pinch.k) * newK;
        ui.map.k = newK;
        moved = 99;
        moveMapWorld();
        return;
      }
      if (!drag) return;
      var dx = event.clientX - drag.startX, dy = event.clientY - drag.startY;
      moved = Math.max(moved, Math.hypot(dx, dy));
      if (drag.person && moved > 14 && !ui.connectFromId) drag.draggingPerson = true;
      if (drag.draggingPerson) {
        drag.person.x = drag.personX + dx / ui.map.k;
        drag.person.y = drag.personY + dy / ui.map.k;
        redraw();
      } else if (!drag.person || ui.connectFromId) {
        ui.map.x = drag.mapX + dx;
        ui.map.y = drag.mapY + dy;
        moveMapWorld();
      }
    });

    function endPointer(event) {
      event.preventDefault();
      var wasPinch = !!pinch;
      pointers.delete(event.pointerId);
      if (pointers.size < 2) pinch = null;
      if (wasPinch || !drag) { drag = null; return; }
      var person = drag.person;
      var wasDraggingPerson = drag.draggingPerson;
      drag = null;
      if (wasDraggingPerson) { save(); redraw(); return; }
      if (moved > 8) return; /* it was a pan */
      if (person) {
        if (ui.connectFromId && person.id !== ui.connectFromId) {
          var fromId = ui.connectFromId;
          ui.connectFromId = null;
          openConnectionEditor(fromId, person.id, null);
          render();
          return;
        }
        ui.focusId = person.id;
        redraw();
        openPerson(person.id);
        return;
      }
      var thread = threadAt(event);
      if (thread) { openConnectionEditor(thread.a, thread.b, thread); return; }
      if (ui.focusId || ui.highlightId) { ui.focusId = null; ui.highlightId = null; render(); }
    }
    svg.addEventListener('pointerup', endPointer);
    svg.addEventListener('pointercancel', endPointer);

    svg.addEventListener('wheel', function (event) {
      event.preventDefault();
      var rect = wrap.getBoundingClientRect();
      var cx = event.clientX - rect.left, cy = event.clientY - rect.top;
      var newK = Math.max(0.16, Math.min(3.2, ui.map.k * (event.deltaY < 0 ? 1.12 : 0.89)));
      ui.map.x = cx - ((cx - ui.map.x) / ui.map.k) * newK;
      ui.map.y = cy - ((cy - ui.map.y) / ui.map.k) * newK;
      ui.map.k = newK;
      redraw();
    }, { passive: false });
  }

  /* ---------- sheets ---------- */

  function openSheet(html) {
    var sheet = document.getElementById('sheet');
    var backdrop = document.getElementById('sheet-backdrop');
    sheet.innerHTML = '<div class="sheet-grab" aria-hidden="true"></div>' + html;
    sheet.hidden = false;
    backdrop.hidden = false;
    sheet.scrollTop = 0;
    var openedAt = Date.now();
    backdrop.onclick = function () {
      /* A tap on the map that opens this sheet also sends a follow-up
         click. Without this guard that click lands on the backdrop and
         closes the sheet the reader just asked for. */
      if (Date.now() - openedAt < 450) return;
      closeSheet();
    };
    /* Keep the field being typed in visible above the keyboard. The sheet
       shrinks with the visual viewport instead of hiding behind it. */
    if (window.visualViewport) {
      var fit = function () {
        sheet.style.maxHeight = Math.round(window.visualViewport.height * 0.92) + 'px';
      };
      fit();
      window.visualViewport.addEventListener('resize', fit);
      sheet._fitCleanup = function () {
        window.visualViewport.removeEventListener('resize', fit);
        sheet.style.maxHeight = '';
      };
    }
    sheet.querySelectorAll('input, textarea').forEach(function (field) {
      field.addEventListener('focus', function () {
        setTimeout(function () { field.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 240);
      });
    });
  }

  function closeSheet() {
    var sheet = document.getElementById('sheet');
    if (sheet._fitCleanup) sheet._fitCleanup();
    sheet.hidden = true;
    sheet.innerHTML = '';
    document.getElementById('sheet-backdrop').hidden = true;
    ui.sheet = null;
  }

  function sheetField(id) {
    var el = document.getElementById(id);
    return el ? el.value.trim() : '';
  }

  /* ---------- add a book ---------- */

  function openAddBook() {
    var chosenCloth = 'cloth';
    openSheet(
      '<h2 class="sheet-title">Add a book</h2>' +
      '<p class="sheet-sub">Title is enough. Everything else can wait.</p>' +
      '<div class="field"><label for="book-title">Title</label>' +
      '<input type="text" id="book-title" autocomplete="off" placeholder="The book in your hand">' +
      '<div class="error" id="book-title-error" hidden>Give it a title, even a short one.</div></div>' +
      '<div class="field"><label for="book-author">Author, if you like</label>' +
      '<input type="text" id="book-author" autocomplete="off"></div>' +
      '<div class="field"><label for="book-chapters">How many chapters?</label>' +
      '<input type="number" id="book-chapters" min="1" max="999" inputmode="numeric" placeholder="Leave blank if you do not know"></div>' +
      '<div class="field"><label for="book-at">Chapter you are at</label>' +
      '<input type="number" id="book-at" min="1" max="999" inputmode="numeric" value="1"></div>' +
      '<div class="field"><label>Binding</label><div class="swatch-row" id="cloth-row">' +
      Object.keys(CLOTHS).map(function (key) {
        return '<button type="button" class="swatch" data-cloth="' + key +
          '" style="background:' + CLOTHS[key] + '" aria-pressed="' + (key === chosenCloth) +
          '" aria-label="' + key + ' binding"></button>';
      }).join('') + '</div></div>' +
      '<div class="sheet-actions"><button type="button" class="primary" id="book-save">Add this book</button>' +
      '<button type="button" class="secondary" id="sheet-cancel">Not now</button></div>'
    );
    document.getElementById('cloth-row').addEventListener('click', function (event) {
      var button = event.target.closest('[data-cloth]');
      if (!button) return;
      chosenCloth = button.dataset.cloth;
      document.querySelectorAll('#cloth-row .swatch').forEach(function (s) {
        s.setAttribute('aria-pressed', String(s.dataset.cloth === chosenCloth));
      });
    });
    document.getElementById('sheet-cancel').addEventListener('click', closeSheet);
    document.getElementById('book-save').addEventListener('click', function () {
      var title = sheetField('book-title');
      if (!title) {
        document.getElementById('book-title-error').hidden = false;
        document.getElementById('book-title').focus();
        return;
      }
      var total = parseInt(sheetField('book-chapters'), 10);
      var at = parseInt(sheetField('book-at'), 10) || 1;
      var book = {
        id: Core.uid('book'), title: title, author: sheetField('book-author'),
        totalChapters: total > 0 ? total : null,
        currentChapter: total > 0 ? Math.min(at, total) : at,
        cloth: chosenCloth, sample: false, finished: false
      };
      lib.books.push(book);
      lib.settings.currentBookId = book.id;
      ui.map.fittedFor = null;
      ui.focusId = null;
      ui.groupFilter = null;
      save();
      closeSheet();
      go('cast');
      toast('“' + title + '” is on your shelf. Add the first person you meet.');
    });
    setTimeout(function () { document.getElementById('book-title').focus(); }, 80);
  }

  /* ---------- add someone: name only, straight onto the map ---------- */

  function placeNewPerson(book, character) {
    var cast = Core.visibleCharacters(lib, book);
    var anchor = ui.focusId ? Core.characterById(lib, ui.focusId) : null;
    var placed = cast.filter(function (c) { return c.id !== character.id && c.x != null; });
    var baseX = anchor && anchor.x != null ? anchor.x
      : placed.length ? placed.reduce(function (sum, c) { return sum + c.x; }, 0) / placed.length : 0;
    var baseY = anchor && anchor.y != null ? anchor.y
      : placed.length ? placed.reduce(function (sum, c) { return sum + c.y; }, 0) / placed.length : 0;
    if (!placed.length) { character.x = 0; character.y = 0; return; }
    for (var ring = 0; ring < 30; ring++) {
      var radius = 78 + ring * 30;
      var slots = 10 + ring * 4;
      for (var slot = 0; slot < slots; slot++) {
        var angle = (slot / slots) * Math.PI * 2 + ring * 0.7;
        var x = baseX + Math.cos(angle) * radius;
        var y = baseY + Math.sin(angle) * radius;
        var clear = placed.every(function (other) {
          return Math.hypot(other.x - x, other.y - y) > 60;
        });
        if (clear) { character.x = x; character.y = y; return; }
      }
    }
    character.x = baseX + 140; character.y = baseY + 140;
  }

  function addSomeoneAndShow(name, role, groupId) {
    var book = currentBook();
    var result = Core.addCharacter(lib, book, name, { role: role || '', group: groupId || null });
    if (!result.character) return null;
    if (result.created) placeNewPerson(book, result.character);
    ui.focusId = null;
    ui.highlightId = result.character.id;
    ui.map.fittedFor = book.id + ':' + Core.visibleCharacters(lib, book).length;
    save();
    go('cast');
    if (Core.visibleCharacters(lib, book).length > 24) {
      var wrap = document.getElementById('map-wrap');
      fitMap(wrap, Core.visibleCharacters(lib, book));
      drawMap(book, Core.visibleCharacters(lib, book), Core.visibleConnections(lib, book));
    } else {
      flyTo(result.character, Math.max(ui.map.k, 1.05));
    }
    if (result.created) {
      toast(result.character.name + ' is on the map.', 'Connect them', function () {
        startConnect(result.character.id);
      });
    } else {
      toast(result.character.name + ' is already on the map. Here they are.');
    }
    return result.character;
  }

  function openAddSomeone() {
    var book = currentBook();
    var groups = Core.groupsOf(lib, book.id);
    var chosenGroup = ui.groupFilter || null;
    openSheet(
      '<h2 class="sheet-title">Someone new</h2>' +
      '<p class="sheet-sub">Just a name is enough. They go straight on the map, ' +
      'and you can connect them after.</p>' +
      '<div class="field"><label for="person-name">Name</label>' +
      '<input type="text" id="person-name" autocomplete="off" placeholder="Who did you just meet?">' +
      '<div class="error" id="person-name-error" hidden>A name, even a nickname, is all SYL needs.</div></div>' +
      '<div class="field"><label for="person-role">Who are they, in a few words? <span style="color:var(--muted);font-weight:500">Optional</span></label>' +
      '<input type="text" id="person-role" autocomplete="off" placeholder="The ferry captain with the scar"></div>' +
      (groups.length
        ? '<div class="field"><label>Which group?</label><div class="chip-row" id="person-groups">' +
          '<button type="button" class="chip" data-group="" aria-pressed="' + (!chosenGroup) + '">No group</button>' +
          groups.map(function (g) {
            return '<button type="button" class="chip" data-group="' + g.id + '" aria-pressed="' +
              (chosenGroup === g.id) + '"><span class="dot" style="background:' + g.colour + '"></span>' +
              esc(g.name) + '</button>';
          }).join('') + '</div></div>'
        : '') +
      '<div class="sheet-actions"><button type="button" class="primary" id="person-save">Put them on the map</button>' +
      '<button type="button" class="secondary" id="sheet-cancel">Not now</button></div>'
    );
    var groupRow = document.getElementById('person-groups');
    if (groupRow) {
      groupRow.addEventListener('click', function (event) {
        var button = event.target.closest('[data-group]');
        if (!button) return;
        chosenGroup = button.dataset.group || null;
        groupRow.querySelectorAll('.chip').forEach(function (chip) {
          chip.setAttribute('aria-pressed', String((chip.dataset.group || null) === chosenGroup));
        });
      });
    }
    document.getElementById('sheet-cancel').addEventListener('click', closeSheet);
    function submit() {
      var name = sheetField('person-name');
      if (!name) {
        document.getElementById('person-name-error').hidden = false;
        document.getElementById('person-name').focus();
        return;
      }
      var role = sheetField('person-role');
      closeSheet();
      addSomeoneAndShow(name, role, chosenGroup);
    }
    document.getElementById('person-save').addEventListener('click', submit);
    document.getElementById('person-name').addEventListener('keydown', function (event) {
      if (event.key === 'Enter') submit();
    });
    setTimeout(function () { document.getElementById('person-name').focus(); }, 80);
  }

  /* ---------- who is this again? ---------- */

  function openPerson(characterId) {
    var book = currentBook();
    var person = Core.characterById(lib, characterId);
    if (!book || !person) return;
    var connections = Core.connectionsFor(lib, book, person.id);
    var groups = Core.groupsOf(lib, book.id);
    var group = groups.find(function (g) { return g.id === person.group; });
    var ink = Core.inkFor(person, book);

    var html = '<div class="person-head">' +
      '<span class="avatar" style="background:' + groupColour(person) + '">' + esc(initials(person.name)) + '</span>' +
      '<div><h2 class="sheet-title">' + esc(person.name) + '</h2>' +
      '<div class="person-facts">' + (group ? esc(group.name) + ' · ' : '') +
      'first met chapter ' + person.firstChapter + ' · last seen chapter ' + person.lastChapter +
      '</div></div></div>';

    if (person.role) html += '<p class="role-line">' + esc(person.role) + '</p>';
    if (person.note) html += '<p class="note-line">' + esc(person.note) + '</p>';
    if (ink < 0.8 && !book.finished) {
      html += '<p class="faded-line"><strong>Their ink is fading.</strong> ' +
        'You have not seen them since chapter ' + person.lastChapter + '.</p>';
    }

    html += '<h3 class="section-title">How they connect</h3>';
    if (connections.length) {
      html += connections.map(function (entry) {
        return '<button type="button" class="connection-row" data-thread="' + entry.connection.id + '">' +
          '<span class="avatar" style="background:' + groupColour(entry.other) + ';width:38px;height:38px;font-size:14px">' +
          esc(initials(entry.other.name)) + '</span>' +
          '<span class="who"><span class="name">' + esc(entry.other.name) + '</span><br>' +
          '<span class="why">' + esc(entry.connection.label) + ' · tap to change</span></span></button>';
      }).join('');
    } else {
      html += '<p class="section-note">No connections yet. Connect them to someone and ' +
        'the map starts to mean something.</p>';
    }

    html += '<div class="field"><label for="person-role-edit">Who are they, in a few words?</label>' +
      '<input type="text" id="person-role-edit" value="' + esc(person.role || '') +
      '" placeholder="The one who owes everyone money"></div>' +
      '<div class="field"><label for="person-note-edit">Your note</label>' +
      '<textarea id="person-note-edit" placeholder="Anything you want to remember. SYL never hides your own notes.">' +
      esc(person.note || '') + '</textarea></div>';

    if (groups.length) {
      html += '<div class="field"><label>Group</label><div class="chip-row" id="person-group-edit">' +
        '<button type="button" class="chip" data-group="" aria-pressed="' + (!person.group) + '">No group</button>' +
        groups.map(function (g) {
          return '<button type="button" class="chip" data-group="' + g.id + '" aria-pressed="' +
            (person.group === g.id) + '"><span class="dot" style="background:' + g.colour + '"></span>' +
            esc(g.name) + '</button>';
        }).join('') + '</div></div>';
    }

    html += '<div class="sheet-actions">' +
      '<button type="button" class="primary" id="person-connect">Connect ' + esc(person.name.split(' ')[0]) + ' to someone</button>' +
      '<button type="button" class="secondary" id="person-seen">Seen in chapter ' + book.currentChapter + '</button>' +
      '<button type="button" class="secondary" id="person-save">Save changes</button>' +
      '<button type="button" class="quiet-danger" id="person-remove">Remove ' + esc(person.name.split(' ')[0]) + ' from the cast</button>' +
      '</div>';

    openSheet(html);

    var groupRow = document.getElementById('person-group-edit');
    if (groupRow) {
      groupRow.addEventListener('click', function (event) {
        var button = event.target.closest('[data-group]');
        if (!button) return;
        person.group = button.dataset.group || null;
        save();
        groupRow.querySelectorAll('.chip').forEach(function (chip) {
          chip.setAttribute('aria-pressed', String((chip.dataset.group || null) === person.group));
        });
        if (ui.screen === 'cast') {
          var b = currentBook();
          drawMap(b, Core.visibleCharacters(lib, b), Core.visibleConnections(lib, b));
        }
      });
    }

    document.querySelectorAll('#sheet [data-thread]').forEach(function (row) {
      row.addEventListener('click', function () {
        var thread = lib.connections.find(function (c) { return c.id === row.dataset.thread; });
        if (thread) openConnectionEditor(thread.a, thread.b, thread);
      });
    });

    document.getElementById('person-connect').addEventListener('click', function () {
      closeSheet();
      startConnect(person.id);
    });
    document.getElementById('person-seen').addEventListener('click', function () {
      person.lastChapter = Math.max(person.lastChapter || 0, book.currentChapter);
      save();
      closeSheet();
      render();
      toast(person.name + ' is back in fresh ink.');
    });
    document.getElementById('person-save').addEventListener('click', function () {
      person.role = sheetField('person-role-edit');
      person.note = sheetField('person-note-edit');
      save();
      closeSheet();
      render();
      toast('Saved.');
    });
    var removeButton = document.getElementById('person-remove');
    removeButton.addEventListener('click', function () {
      if (removeButton.dataset.armed) {
        Core.removeCharacter(lib, person.id);
        if (ui.focusId === person.id) ui.focusId = null;
        save();
        closeSheet();
        render();
        toast(person.name + ' is off the cast.');
      } else {
        removeButton.dataset.armed = '1';
        removeButton.textContent = 'Tap again to remove ' + person.name + ' and their connections';
      }
    });
  }

  function startConnect(fromId) {
    ui.connectFromId = fromId;
    ui.focusId = null;
    ui.highlightId = fromId;
    go('cast');
    var from = Core.characterById(lib, fromId);
    var book = currentBook();
    if (book && Core.visibleCharacters(lib, book).length > 24) {
      /* Show the whole cast, so the second person is actually tappable. */
      fitMap(document.getElementById('map-wrap'), Core.visibleCharacters(lib, book));
      drawMap(book, Core.visibleCharacters(lib, book), Core.visibleConnections(lib, book));
    } else if (from) {
      flyTo(from, Math.max(ui.map.k, 0.95));
    }
  }

  /* ---------- connection editor ---------- */

  function openConnectionEditor(aId, bId, existing) {
    var book = currentBook();
    var a = Core.characterById(lib, aId);
    var b = Core.characterById(lib, bId);
    if (!book || !a || !b) return;
    var chosenLabel = existing ? existing.label : '';

    openSheet(
      '<h2 class="sheet-title">' + esc(a.name) + ' and ' + esc(b.name) + '</h2>' +
      '<p class="sheet-sub">' + (existing
        ? 'Change how they connect, or remove the thread.'
        : 'How do they connect? Tap one, or write your own.') + '</p>' +
      '<div class="chip-row" id="label-chips">' +
      LABEL_SUGGESTIONS.map(function (label) {
        return '<button type="button" class="chip" data-label="' + esc(label) +
          '" aria-pressed="' + (chosenLabel === label) + '">' + esc(label) + '</button>';
      }).join('') + '</div>' +
      '<div class="field"><label for="connection-label">Or in your own words</label>' +
      '<input type="text" id="connection-label" value="' + esc(chosenLabel) +
      '" placeholder="Owes her a boat, secretly married, hunting him..."></div>' +
      '<div class="sheet-actions">' +
      '<button type="button" class="primary" id="connection-save">' +
      (existing ? 'Save this connection' : 'Connect them') + '</button>' +
      (existing ? '<button type="button" class="quiet-danger" id="connection-remove">Remove this connection</button>' : '') +
      '<button type="button" class="secondary" id="sheet-cancel">Not now</button></div>'
    );

    var labelInput = document.getElementById('connection-label');
    document.getElementById('label-chips').addEventListener('click', function (event) {
      var button = event.target.closest('[data-label]');
      if (!button) return;
      labelInput.value = button.dataset.label;
      document.querySelectorAll('#label-chips .chip').forEach(function (chip) {
        chip.setAttribute('aria-pressed', String(chip === button));
      });
    });
    document.getElementById('sheet-cancel').addEventListener('click', closeSheet);
    document.getElementById('connection-save').addEventListener('click', function () {
      var label = labelInput.value.trim() || 'Connected';
      var result = Core.connect(lib, book, aId, bId, label);
      ui.focusId = aId;
      save();
      closeSheet();
      go('cast');
      toast(a.name.split(' ')[0] + ' and ' + b.name.split(' ')[0] + ': ' + label + '.');
      return result;
    });
    var remove = document.getElementById('connection-remove');
    if (remove) {
      remove.addEventListener('click', function () {
        lib.connections = lib.connections.filter(function (c) { return c.id !== existing.id; });
        save();
        closeSheet();
        go('cast');
        toast('Thread removed.');
      });
    }
  }

  /* ---------- capture: photo, paste, say it ----------
     The page helper is on-device text reading plus name-spotting rules.
     It only sees what the reader hands it. No generative AI, no network,
     nothing added without a tap. */

  function pageHelperGate(next) {
    if (lib.settings.pageHelper) { next(); return; }
    openSheet(
      '<h2 class="sheet-title">The page helper</h2>' +
      '<p class="sheet-sub">SYL can read a photographed or pasted page on this phone ' +
      'and point at the names, so you tap instead of type.</p>' +
      '<p class="prose"><strong>What it is:</strong> text reading and name-spotting rules, ' +
      'running on your phone. <strong>What it is not:</strong> it does not know the book, ' +
      'it never goes online, and it cannot spoil an ending it has never seen. ' +
      'Nothing is added until you tap a name.</p>' +
      '<div class="sheet-actions">' +
      '<button type="button" class="primary" id="helper-on">Turn the page helper on</button>' +
      '<button type="button" class="secondary" id="sheet-cancel">Keep typing names myself</button></div>'
    );
    document.getElementById('helper-on').addEventListener('click', function () {
      lib.settings.pageHelper = true;
      save();
      next();
    });
    document.getElementById('sheet-cancel').addEventListener('click', closeSheet);
  }

  function openPastePage() {
    pageHelperGate(function () {
      openSheet(
        '<h2 class="sheet-title">Paste a page</h2>' +
        '<p class="sheet-sub">A page from an ebook, or the cast list at the front of the book. ' +
        'SYL points at the names; you tap the ones to keep.</p>' +
        '<div class="field"><label for="paste-text">The page</label>' +
        '<textarea id="paste-text" placeholder="Paste it here"></textarea></div>' +
        '<div class="sheet-actions">' +
        '<button type="button" class="primary" id="paste-find">Find the names</button>' +
        '<button type="button" class="secondary" id="sheet-cancel">Not now</button></div>'
      );
      document.getElementById('sheet-cancel').addEventListener('click', closeSheet);
      document.getElementById('paste-find').addEventListener('click', function () {
        var text = document.getElementById('paste-text').value;
        if (!text.trim()) { toast('Paste a page first, then SYL will find the names.'); return; }
        reviewFoundNames(text, null);
      });
      setTimeout(function () { document.getElementById('paste-text').focus(); }, 80);
    });
  }

  function openPhotoPage() {
    pageHelperGate(function () {
      if (bridge && bridge.photographPage) {
        toast('Point the camera at the page. Fill the frame with text.');
        bridge.photographPage();
      } else {
        openSheet(
          '<h2 class="sheet-title">Photo a page</h2>' +
          '<p class="sheet-sub">In the Android app this opens the camera and reads the page ' +
          'on the phone. In this browser preview, paste the page instead.</p>' +
          '<div class="sheet-actions">' +
          '<button type="button" class="primary" id="photo-to-paste">Paste a page instead</button>' +
          '<button type="button" class="secondary" id="sheet-cancel">Not now</button></div>'
        );
        document.getElementById('photo-to-paste').addEventListener('click', openPastePage);
        document.getElementById('sheet-cancel').addEventListener('click', closeSheet);
      }
    });
  }

  /* Called by the Android shell with {text, image} after a page photo. */
  window.onPagePhoto = function (payload) {
    try {
      var data = typeof payload === 'string' ? JSON.parse(payload) : payload;
      if (!data || !data.text || !data.text.trim()) {
        toast('SYL could not read that page. Try again with the page flat and well lit.');
        return;
      }
      reviewFoundNames(data.text, data.image || null);
    } catch (err) {
      toast('That photo did not come through. Try once more.');
    }
  };
  window.onPagePhotoCancelled = function () { toast('No photo taken. Nothing added.'); };

  function reviewFoundNames(text, imageDataUrl) {
    var book = currentBook();
    var found = Core.spotNames(text);
    if (!found.length) {
      openSheet(
        '<h2 class="sheet-title">No names spotted</h2>' +
        '<p class="sheet-sub">SYL looks for capitalised names that repeat or sit next to a title. ' +
        'This page did not give it enough. Add people by name instead, it takes seconds.</p>' +
        '<div class="sheet-actions">' +
        '<button type="button" class="primary" id="found-manual">Add someone by name</button>' +
        '<button type="button" class="secondary" id="sheet-cancel">Not now</button></div>'
      );
      document.getElementById('found-manual').addEventListener('click', openAddSomeone);
      document.getElementById('sheet-cancel').addEventListener('click', closeSheet);
      return;
    }
    var selected = {};
    found.forEach(function (entry) {
      selected[entry.name] = !Core.findCharacterByName(lib, book.id, entry.name);
    });
    var suggestions = Core.suggestConnections(text, found.map(function (f) { return f.name; }));
    var suggestedOn = {};
    suggestions.forEach(function (s, i) { suggestedOn[i] = false; });

    function draw() {
      var chosen = found.filter(function (f) { return selected[f.name]; });
      openSheet(
        '<h2 class="sheet-title">Names on this page</h2>' +
        '<p class="sheet-sub">Tap to keep or drop. Nothing joins the cast until you say so.</p>' +
        (imageDataUrl ? '<img class="page-photo" src="' + imageDataUrl + '" alt="The page you photographed">' : '') +
        '<div class="found-names" id="found-names">' +
        found.map(function (entry) {
          var already = !!Core.findCharacterByName(lib, book.id, entry.name);
          return '<button type="button" class="chip' + (selected[entry.name] ? ' selected' : '') +
            (already ? ' already' : '') + '" data-name="' + esc(entry.name) + '" aria-pressed="' +
            !!selected[entry.name] + '">' + esc(entry.name) +
            (already ? ' · already here' : '') + '</button>';
        }).join('') + '</div>' +
        (suggestions.length
          ? '<h3 class="section-title">In the same scene</h3>' +
            '<p class="section-note">They shared a paragraph. Connect them if that means something.</p>' +
            suggestions.map(function (s, i) {
              return '<button type="button" class="suggest-row" data-suggest="' + i +
                '" aria-pressed="' + !!suggestedOn[i] + '"><span class="tick">' +
                (suggestedOn[i] ? '✓' : '') + '</span><span>' + esc(s.a) + ' and ' + esc(s.b) +
                '</span></button>';
            }).join('')
          : '') +
        '<div class="sheet-actions">' +
        '<button type="button" class="primary" id="found-add" ' + (chosen.length ? '' : 'disabled') + '>' +
        (chosen.length
          ? 'Put ' + chosen.length + (chosen.length === 1 ? ' person' : ' people') + ' on the map'
          : 'Tap a name to keep it') + '</button>' +
        '<button type="button" class="secondary" id="sheet-cancel">None of these</button></div>'
      );
      document.getElementById('found-names').addEventListener('click', function (event) {
        var button = event.target.closest('[data-name]');
        if (!button) return;
        selected[button.dataset.name] = !selected[button.dataset.name];
        draw();
      });
      document.querySelectorAll('[data-suggest]').forEach(function (row) {
        row.addEventListener('click', function () {
          var i = Number(row.dataset.suggest);
          suggestedOn[i] = !suggestedOn[i];
          draw();
        });
      });
      document.getElementById('sheet-cancel').addEventListener('click', closeSheet);
      document.getElementById('found-add').addEventListener('click', function () {
        var added = [];
        chosen.forEach(function (entry) {
          var result = Core.addCharacter(lib, book, entry.name, {});
          if (result.created) { placeNewPerson(book, result.character); added.push(result.character); }
        });
        suggestions.forEach(function (s, i) {
          if (!suggestedOn[i]) return;
          var a = Core.findCharacterByName(lib, book.id, s.a);
          var b = Core.findCharacterByName(lib, book.id, s.b);
          if (a && b) Core.connect(lib, book, a.id, b.id, 'In the same scene');
        });
        save();
        closeSheet();
        ui.map.fittedFor = null;
        go('cast');
        toast(added.length
          ? added.length + (added.length === 1 ? ' person is' : ' people are') + ' on the map.'
          : 'They were already on the map.');
      });
    }
    draw();
  }

  function openSayIt() {
    openSheet(
      '<h2 class="sheet-title">Say it</h2>' +
      '<p class="sheet-sub">One person, or how two people connect. ' +
      '“Mara Venn.” “Mara is Tomas’s sister.” “Mara hates the captain.”</p>' +
      '<div class="field"><label for="say-text">What you said</label>' +
      '<input type="text" id="say-text" autocomplete="off" placeholder="Tap the microphone, or type it the way you would say it"></div>' +
      '<div class="sheet-actions">' +
      '<button type="button" class="primary" id="say-listen">Tap and speak</button>' +
      '<button type="button" class="secondary" id="say-use">Use what is written above</button>' +
      '<button type="button" class="secondary" id="sheet-cancel">Not now</button></div>'
    );
    document.getElementById('sheet-cancel').addEventListener('click', closeSheet);
    document.getElementById('say-use').addEventListener('click', function () {
      useSpoken(document.getElementById('say-text').value);
    });
    document.getElementById('say-listen').addEventListener('click', function () {
      if (bridge && bridge.listen) {
        toast('Listening. Say the name, or how they connect.');
        bridge.listen();
        return;
      }
      var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!Recognition) {
        toast('No microphone here. Type it the way you would say it.');
        document.getElementById('say-text').focus();
        return;
      }
      var recognition = new Recognition();
      recognition.lang = 'en-IN';
      recognition.onresult = function (event) {
        var said = event.results[0][0].transcript;
        document.getElementById('say-text').value = said;
        useSpoken(said);
      };
      recognition.onerror = function () { toast('SYL did not catch that. Type it instead.'); };
      recognition.start();
      toast('Listening. Say the name, or how they connect.');
    });
  }

  /* Called by the Android shell with the spoken words. */
  window.onSpoken = function (said) {
    var field = document.getElementById('say-text');
    if (field) field.value = said;
    useSpoken(said);
  };
  window.onSpokenCancelled = function () { toast('Nothing heard. Nothing added.'); };

  function useSpoken(said) {
    var book = currentBook();
    var parsed = Core.parseSpoken(said);
    if (!parsed.names.length) {
      toast('SYL could not pick a name out of that. Try just the name.');
      return;
    }
    if (parsed.names.length === 1) {
      closeSheet();
      addSomeoneAndShow(parsed.names[0], '', null);
      return;
    }
    var a = Core.addCharacter(lib, book, parsed.names[0], {});
    var b = Core.addCharacter(lib, book, parsed.names[1], {});
    if (a.created) placeNewPerson(book, a.character);
    if (b.created) placeNewPerson(book, b.character);
    save();
    closeSheet();
    if (parsed.label) {
      Core.connect(lib, book, a.character.id, b.character.id, parsed.label);
      save();
      ui.focusId = a.character.id;
      go('cast');
      flyTo(a.character, Math.max(ui.map.k, 1.0));
      toast(a.character.name + ' and ' + b.character.name + ': ' + parsed.label + '. Both on the map.');
    } else {
      openConnectionEditor(a.character.id, b.character.id, null);
      go('cast');
    }
  }

  /* ---------- year: a library card, stamped ----------
     Not a grid, and not the plant Vikram mentioned as an example to
     Igris. A date-due card from the back of a library book: every day
     you read gets an ink stamp, slightly crooked, the way real stamps
     land. Finished books get a RETURNED stamp. The card fills up. */

  function yearHtml() {
    var year = new Date().getFullYear();
    var stats = Core.yearStats(lib, year);
    var book = currentBook();
    var sampleOnly = lib.books.length && lib.books.every(function (b) { return b.sample; });

    var html = '<div class="top-row"><div class="wordmark">SYL</div>' +
      '<button type="button" class="text-button" id="open-settings">Settings</button></div>' +
      '<div class="page"><h1 style="font-size:28px;font-weight:400">Your year in reading</h1>' +
      '<p class="section-note" style="margin-top:6px">Stamped on the card, ' +
      'one for each day you read. No streak to break, no grid to fill.</p>';

    html += libraryCardHtml(stats, year);

    html += '<div class="year-totals">' +
      '<div class="total"><div class="number">' + stats.daysRead + '</div><div class="label">days read</div></div>' +
      '<div class="total"><div class="number">' + stats.chapters + '</div><div class="label">chapters</div></div>' +
      '<div class="total"><div class="number">' + stats.booksFinished + '</div><div class="label">books finished</div></div>' +
      '</div>';

    if (sampleOnly) {
      html += '<p class="prose">This card belongs to the sample cast. ' +
        'Add your own book and the stamps start being yours.</p>';
    }
    if (book && !book.finished) {
      html += '<div style="margin-top:22px"><button type="button" class="primary" id="read-today">' +
        'I read today</button></div>' +
        '<p class="section-note" style="margin-top:10px">Stamps today for “' + esc(book.title) +
        '”. Moving your chapter ribbon counts too.</p>';
    }
    if (!stats.daysRead) {
      html += '<p class="prose">A clean card. Read a chapter, move the ribbon, ' +
        'and the first stamp lands.</p>';
    }
    html += '</div>';
    return html;
  }

  function libraryCardHtml(stats, year) {
    var months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    var inks = ['#33526B', '#7A2E2E', '#2E5A44', '#4A3A63'];
    var byDay = {};
    stats.entries.forEach(function (entry) {
      if (!byDay[entry.date]) byDay[entry.date] = { date: entry.date, chapters: 0, bookId: entry.bookId };
      byDay[entry.date].chapters += entry.chapters || 0;
    });
    var days = Object.keys(byDay).sort().map(function (d) { return byDay[d]; });
    var shown = days.slice(-28);
    var finished = lib.books.filter(function (b) {
      return b.finished && b.finishedDate && b.finishedDate.indexOf(String(year)) === 0;
    });

    var html = '<div class="library-card" role="img" aria-label="Library card with ' +
      stats.daysRead + ' date stamps for days read in ' + year + '">' +
      '<div class="library-card-head"><span>DATE DUE</span><span>' + year + '</span></div>';
    if (!shown.length) {
      html += '<div class="library-card-empty">No stamps yet</div>';
    }
    shown.forEach(function (day, index) {
      var parts = day.date.split('-');
      var stamp = parts[2] + ' ' + months[Number(parts[1]) - 1] + ' ' + parts[0];
      var book = Core.bookById(lib, day.bookId);
      var tilt = ((index * 37) % 5) - 2;
      html += '<div class="stamp-row">' +
        '<span class="stamp" style="color:' + inks[index % inks.length] +
        ';border-color:' + inks[index % inks.length] + ';transform:rotate(' + tilt + 'deg)">' +
        stamp + '</span>' +
        '<span class="stamp-book">' + esc(book ? book.title : '') +
        (day.chapters ? ' · ' + day.chapters + (day.chapters === 1 ? ' chapter' : ' chapters') : '') +
        '</span></div>';
    });
    finished.forEach(function (book) {
      html += '<div class="stamp-row"><span class="stamp returned">RETURNED</span>' +
        '<span class="stamp-book">' + esc(book.title) + '</span></div>';
    });
    if (days.length > shown.length) {
      html += '<div class="library-card-more">and ' + (days.length - shown.length) +
        ' earlier stamps this year</div>';
    }
    html += '</div>';
    return html;
  }

  /* ---------- settings ---------- */

  function settingsHtml() {
    var hasSample = lib.books.some(function (b) { return b.sample; });
    var html = '<div class="top-row"><div class="wordmark">SYL</div>' +
      '<button type="button" class="text-button" id="settings-back">Done</button></div>' +
      '<div class="page"><h1 style="font-size:28px;font-weight:400">Settings</h1>';

    html += '<h2 class="section-title">Material</h2>' +
      '<p class="section-note">Pick a binding. The map and the ribbon stay the same.</p>' +
      '<div class="material-row">' + MATERIALS.map(function (material) {
        return '<div class="material-choice"><button type="button" class="swatch" data-material="' +
          material.id + '" style="background:' + material.colour + '" aria-pressed="' +
          (lib.settings.material === material.id) + '" aria-label="' + material.name + '"></button><br>' +
          material.name + '</div>';
      }).join('') + '</div>';

    html += '<h2 class="section-title">Page helper</h2>' +
      '<div class="setting-row"><div class="words"><div class="name">Read photographed and pasted pages</div>' +
      '<div class="why">On this phone only. It points at names so you tap instead of type. ' +
      'It does not know the book and never goes online.</div></div>' +
      '<button type="button" class="switch" id="helper-switch" role="switch" aria-checked="' +
      !!lib.settings.pageHelper + '" aria-label="Page helper"></button></div>';

    html += '<h2 class="section-title">Spoilers</h2>' +
      '<p class="prose"><strong>SYL only holds back other people’s knowledge.</strong> ' +
      'Imported facts from chapters you have not reached wait behind your ribbon, ' +
      'counted but never named. Anything you added yourself is always shown, ' +
      'even if you move the ribbon backwards. SYL has no internet permission, ' +
      'so nothing can look the ending up.</p>';

    html += '<h2 class="section-title">Your data</h2>' +
      '<p class="section-note">Everything lives on this phone. Export a backup before ' +
      'changing phones.</p>' +
      '<div style="display:grid;gap:10px;margin-top:12px">' +
      '<button type="button" class="secondary" id="export-backup">Export a backup</button>' +
      '<button type="button" class="secondary" id="import-backup">Import a backup</button>' +
      (hasSample ? '<button type="button" class="secondary" id="remove-sample">Remove the sample cast</button>' : '') +
      '</div>';

    html += '<p class="prose" style="margin-top:30px">SYL by Rem, version 1.0. ' +
      'Built for one reader, one book at a time, in bed at midnight.</p>';
    html += '</div>';
    return html;
  }

  function exportBackup() {
    var raw = JSON.stringify(lib, null, 2);
    if (bridge && bridge.shareBackup) { bridge.shareBackup(raw); return; }
    var blob = new Blob([raw], { type: 'application/json' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'syl-backup.json';
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 4000);
    toast('Backup downloaded.');
  }

  function importBackupText(text) {
    try {
      var imported = Core.sanitiseLibrary(JSON.parse(text));
      if (!imported.books.length) { toast('That file has no books in it. Nothing changed.'); return; }
      lib = imported;
      ui.map.fittedFor = null;
      ui.focusId = null;
      save();
      go('books');
      toast('Backup imported. ' + lib.books.length +
        (lib.books.length === 1 ? ' book' : ' books') + ' on your shelf.');
    } catch (err) {
      toast('SYL could not read that backup. Nothing changed.');
    }
  }
  window.onBackupImported = importBackupText;

  /* ---------- screen bindings ---------- */

  function on(id, event, handler) {
    var el = document.getElementById(id);
    if (el) el.addEventListener(event, handler);
  }

  function bindScreen() {
    on('welcome-add', 'click', openAddBook);
    on('welcome-sample', 'click', function () {
      addSampleLibrary();
      ui.map.fittedFor = null;
      go('cast');
      toast('This is the sample cast: 72 people, chapter 40. Tap anyone.');
    });
    on('open-settings', 'click', function () { go('settings'); });
    on('settings-back', 'click', function () { go('books'); });
    on('add-book', 'click', openAddBook);
    on('add-sample', 'click', function () {
      addSampleLibrary();
      ui.map.fittedFor = null;
      go('cast');
    });
    on('open-cast', 'click', function () { go('cast'); });

    var book = currentBook();
    if (book) {
      on('chapter-up', 'click', function () {
        if (book.totalChapters && book.currentChapter >= book.totalChapters) {
          book.finished = true;
          book.finishedDate = todayString(0);
          save(); render();
          toast('Finished. Everything held back is on the map now.', 'See the cast', function () { go('cast'); });
          return;
        }
        setChapter(book, book.currentChapter + 1);
      });
      on('chapter-down', 'click', function () {
        book.finished = false;
        setChapter(book, book.currentChapter - 1);
      });
      on('chapter-range', 'change', function (event) {
        setChapter(book, Number(event.target.value));
      });
    }

    document.querySelectorAll('[data-person]').forEach(function (row) {
      if (row.closest('#map')) return;
      row.addEventListener('click', function () {
        ui.focusId = row.dataset.person;
        go('cast');
        var person = Core.characterById(lib, row.dataset.person);
        if (person) flyTo(person, 1.2);
        openPerson(row.dataset.person);
      });
    });
    document.querySelectorAll('[data-book]').forEach(function (row) {
      row.addEventListener('click', function () {
        lib.settings.currentBookId = row.dataset.book;
        ui.focusId = null;
        ui.groupFilter = null;
        ui.map.fittedFor = null;
        save();
        render();
      });
    });

    /* cast screen */
    on('add-someone', 'click', openAddSomeone);
    on('capture-photo', 'click', openPhotoPage);
    on('capture-paste', 'click', openPastePage);
    on('capture-say', 'click', openSayIt);
    on('cancel-connect', 'click', function () { ui.connectFromId = null; render(); });
    on('map-fit', 'click', function () {
      var b = currentBook();
      var wrap = document.getElementById('map-wrap');
      fitMap(wrap, Core.visibleCharacters(lib, b));
      drawMap(b, Core.visibleCharacters(lib, b), Core.visibleConnections(lib, b));
    });
    on('map-unfocus', 'click', function () { ui.focusId = null; ui.highlightId = null; render(); });

    document.querySelectorAll('.chip[data-group]').forEach(function (chip) {
      if (chip.closest('#sheet')) return;
      chip.addEventListener('click', function () {
        ui.groupFilter = chip.dataset.group || null;
        render();
      });
    });

    var search = document.getElementById('cast-search');
    if (search && book) {
      search.addEventListener('input', function () {
        ui.search = search.value;
        var results = document.getElementById('search-results');
        var query = Core.normaliseName(search.value);
        if (!query) { results.hidden = true; results.innerHTML = ''; return; }
        var matches = Core.visibleCharacters(lib, book)
          .filter(function (c) { return Core.normaliseName(c.name).indexOf(query) !== -1; })
          .slice(0, 7);
        if (!matches.length) {
          results.innerHTML = '<button type="button" id="search-add">Nobody called that yet. ' +
            'Add “' + esc(search.value.trim()) + '”</button>';
          results.hidden = false;
          document.getElementById('search-add').addEventListener('click', function () {
            var name = search.value.trim();
            ui.search = '';
            addSomeoneAndShow(name, '', null);
          });
          return;
        }
        results.innerHTML = matches.map(function (c) {
          return '<button type="button" data-found="' + c.id + '">' +
            '<span class="avatar" style="background:' + groupColour(c) + ';width:36px;height:36px;font-size:13px">' +
            esc(initials(c.name)) + '</span><span><strong>' + esc(c.name) + '</strong>' +
            (c.role ? '<br><span class="role">' + esc(c.role) + '</span>' : '') + '</span></button>';
        }).join('');
        results.hidden = false;
        results.querySelectorAll('[data-found]').forEach(function (row) {
          row.addEventListener('click', function () {
            var person = Core.characterById(lib, row.dataset.found);
            ui.search = '';
            if (ui.connectFromId && person.id !== ui.connectFromId) {
              var fromId = ui.connectFromId;
              ui.connectFromId = null;
              render();
              openConnectionEditor(fromId, person.id, null);
              return;
            }
            ui.focusId = person.id;
            render();
            flyTo(person, 1.25);
            openPerson(person.id);
          });
        });
      });
    }

    /* year */
    on('read-today', 'click', function () {
      var b = currentBook();
      if (!b) return;
      Core.logReading(lib, b.id, todayString(0), 0);
      save(); render();
      toast('Stamped. Happy reading.');
    });

    /* settings */
    document.querySelectorAll('[data-material]').forEach(function (button) {
      button.addEventListener('click', function () {
        lib.settings.material = button.dataset.material;
        save(); render();
        window.onAndroidBack = function () {
    var sheet = document.getElementById('sheet');
    if (sheet && !sheet.hidden) { closeSheet(); return true; }
    if (ui.connectFromId) { ui.connectFromId = null; render(); return true; }
    if (ui.screen !== 'books' && ui.screen !== 'welcome') { go('books'); return true; }
    return false;
  };

  if (bridge && bridge.setMaterial) bridge.setMaterial(button.dataset.material);
      });
    });
    on('helper-switch', 'click', function (event) {
      lib.settings.pageHelper = !lib.settings.pageHelper;
      save();
      event.currentTarget.setAttribute('aria-checked', String(lib.settings.pageHelper));
      toast(lib.settings.pageHelper
        ? 'Page helper on. It reads only what you hand it.'
        : 'Page helper off. Names by hand, as before.');
    });
    on('export-backup', 'click', exportBackup);
    on('import-backup', 'click', function () {
      if (bridge && bridge.pickBackup) { bridge.pickBackup(); return; }
      document.getElementById('import-file').click();
    });
    on('remove-sample', 'click', function () {
      removeSampleLibrary();
      ui.screen = lib.books.length ? 'books' : 'welcome';
      render();
      toast('Sample cast removed. Your books were not touched.');
    });
  }

  document.getElementById('import-file').addEventListener('change', function (event) {
    var file = event.target.files[0];
    if (!file) return;
    file.text().then(importBackupText);
    event.target.value = '';
  });

  /* Shared text from another app arrives here: a page, a cast list. */
  window.onSharedText = function (text) {
    if (!currentBook()) {
      toast('Add a book first, then share that page again.');
      return;
    }
    lib.settings.pageHelper = true;
    save();
    go('cast');
    reviewFoundNames(text, null);
  };

  window.onAndroidBack = function () {
    var sheet = document.getElementById('sheet');
    if (sheet && !sheet.hidden) { closeSheet(); return true; }
    if (ui.connectFromId) { ui.connectFromId = null; render(); return true; }
    if (ui.screen !== 'books' && ui.screen !== 'welcome') { go('books'); return true; }
    return false;
  };

  if (bridge && bridge.setMaterial) bridge.setMaterial(lib.settings.material || 'cloth');
  render();
})();
