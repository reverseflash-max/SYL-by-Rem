/* SYL core logic. No DOM in here, so the same file runs in the app and
   in the Node tests. Everything the challenge tests depend on lives here:
   adding people (they must appear), connections, spoiler rules, name
   spotting from a photographed or pasted page, and fading ink. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.SYLCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var uidCounter = 0;
  function uid(prefix) {
    uidCounter += 1;
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + uidCounter.toString(36) +
      Math.floor(Math.random() * 46656).toString(36);
  }

  function slugify(name) {
    return String(name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'someone';
  }

  function normaliseName(name) {
    return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

  /* ---------- library shape ---------- */

  function emptyLibrary() {
    return {
      version: 1,
      books: [],          // {id,title,author,totalChapters,currentChapter,cloth,sample,finished}
      characters: [],     // {id,bookId,name,group,role,note,firstChapter,lastChapter,x,y,source}
      connections: [],    // {id,bookId,a,b,label,kind,chapter,source}
      groups: [],         // {id,bookId,name,colour}
      readingLog: [],     // {id,bookId,date:'YYYY-MM-DD',chapters}
      settings: { material: 'cloth', pageHelper: false, currentBookId: null, sampleDismissed: false }
    };
  }

  function bookById(lib, id) { return lib.books.find(function (b) { return b.id === id; }) || null; }
  function characterById(lib, id) { return lib.characters.find(function (c) { return c.id === id; }) || null; }
  function charactersOf(lib, bookId) { return lib.characters.filter(function (c) { return c.bookId === bookId; }); }
  function connectionsOf(lib, bookId) { return lib.connections.filter(function (c) { return c.bookId === bookId; }); }
  function groupsOf(lib, bookId) { return lib.groups.filter(function (g) { return g.bookId === bookId; }); }

  /* ---------- spoiler rule ----------
     SYL only ever hides other people's knowledge: imported or suggested
     facts from chapters the reader has not reached. Anything the reader
     added themselves is always visible, even after moving the ribbon
     backwards. This is the rule Claude's first attempt broke. */
  function isVisible(item, book) {
    if (!book) return true;
    if (item.source === 'reader' || !item.source) return true;
    if (book.finished) return true;
    var chapter = typeof item.chapter === 'number' ? item.chapter
      : (typeof item.firstChapter === 'number' ? item.firstChapter : 0);
    return chapter <= (book.currentChapter || 0);
  }

  function visibleCharacters(lib, book) {
    return charactersOf(lib, book.id).filter(function (c) { return isVisible(c, book); });
  }
  function visibleConnections(lib, book) {
    var visibleIds = {};
    visibleCharacters(lib, book).forEach(function (c) { visibleIds[c.id] = true; });
    return connectionsOf(lib, book.id).filter(function (c) {
      return isVisible(c, book) && visibleIds[c.a] && visibleIds[c.b];
    });
  }
  function hiddenCount(lib, book) {
    var chars = charactersOf(lib, book.id).filter(function (c) { return !isVisible(c, book); }).length;
    var conns = connectionsOf(lib, book.id).filter(function (c) { return !isVisible(c, book); }).length;
    return { characters: chars, connections: conns, total: chars + conns };
  }

  /* ---------- adding people: they must appear ---------- */

  function findCharacterByName(lib, bookId, name) {
    var wanted = normaliseName(name);
    if (!wanted) return null;
    var chars = charactersOf(lib, bookId);
    var exact = chars.find(function (c) { return normaliseName(c.name) === wanted; });
    if (exact) return exact;
    /* "Vin" should find "Vin Venture" rather than making a twin, but only
       when it is unambiguous. */
    var firstNameMatches = chars.filter(function (c) {
      return normaliseName(c.name).split(' ')[0] === wanted;
    });
    return firstNameMatches.length === 1 ? firstNameMatches[0] : null;
  }

  /* Adds a character, or returns the existing one. The returned character
     is guaranteed to be in lib.characters, so it is guaranteed to be on
     the map. That guarantee is the whole ballgame. */
  function addCharacter(lib, book, name, opts) {
    opts = opts || {};
    var clean = String(name || '').trim().replace(/\s+/g, ' ');
    if (!clean) return { character: null, created: false, error: 'A name is needed.' };
    var existing = findCharacterByName(lib, book.id, clean);
    if (existing) {
      existing.lastChapter = Math.max(existing.lastChapter || 0, book.currentChapter || 0);
      return { character: existing, created: false };
    }
    var character = {
      id: uid('person'),
      bookId: book.id,
      name: clean,
      group: opts.group || null,
      role: opts.role || '',
      note: opts.note || '',
      firstChapter: typeof opts.firstChapter === 'number' ? opts.firstChapter : (book.currentChapter || 1),
      lastChapter: typeof opts.lastChapter === 'number' ? opts.lastChapter : (book.currentChapter || 1),
      x: typeof opts.x === 'number' ? opts.x : null,
      y: typeof opts.y === 'number' ? opts.y : null,
      source: opts.source || 'reader'
    };
    lib.characters.push(character);
    return { character: character, created: true };
  }

  function removeCharacter(lib, characterId) {
    lib.characters = lib.characters.filter(function (c) { return c.id !== characterId; });
    lib.connections = lib.connections.filter(function (c) { return c.a !== characterId && c.b !== characterId; });
  }

  /* ---------- connections ---------- */

  var CONNECTION_KINDS = [
    { kind: 'family', label: 'Family', colour: '#C9A227' },
    { kind: 'serves', label: 'Serves or follows', colour: '#7D94B0' },
    { kind: 'loves', label: 'Loves', colour: '#C97B84' },
    { kind: 'hates', label: 'Hates or fights', colour: '#B3402E' },
    { kind: 'owes', label: 'Owes or is owed', colour: '#8E86A8' },
    { kind: 'together', label: 'Travelling together', colour: '#7FA36B' },
    { kind: 'other', label: 'Something else', colour: '#9A958A' }
  ];

  function kindColour(kind) {
    var found = CONNECTION_KINDS.find(function (k) { return k.kind === kind; });
    return found ? found.colour : '#9A958A';
  }

  function guessKind(label) {
    var text = String(label || '').toLowerCase();
    if (/(sister|brother|mother|father|son|daughter|wife|husband|married|cousin|uncle|aunt|family|child|parent|twin)/.test(text)) return 'family';
    if (/(serve|serves|servant|master|lord|lady|follows|sworn|guard|apprentice|student|teacher|crew|captain|works for|reports to)/.test(text)) return 'serves';
    if (/(love|loves|lover|betrothed|engaged|crush)/.test(text)) return 'loves';
    if (/(hate|hates|enemy|enemies|fight|fights|killed|betray|hunting|rivals?)/.test(text)) return 'hates';
    if (/(owes|owed|debt|oath|promise|blackmail)/.test(text)) return 'owes';
    if (/(together|travell?ing|companions?|allies|ally|friends?)/.test(text)) return 'together';
    return 'other';
  }

  function findConnection(lib, bookId, a, b) {
    return lib.connections.find(function (c) {
      return c.bookId === bookId && ((c.a === a && c.b === b) || (c.a === b && c.b === a));
    }) || null;
  }

  /* Connecting two people who are already connected updates that
     connection instead of stacking a second thread. */
  function connect(lib, book, aId, bId, label, opts) {
    opts = opts || {};
    if (!aId || !bId || aId === bId) return { connection: null, error: 'Pick two different people.' };
    var cleanLabel = String(label || '').trim() || 'Connected';
    var existing = findConnection(lib, book.id, aId, bId);
    if (existing) {
      existing.label = cleanLabel;
      existing.kind = opts.kind || guessKind(cleanLabel);
      existing.source = 'reader';
      return { connection: existing, created: false };
    }
    var connection = {
      id: uid('thread'),
      bookId: book.id,
      a: aId, b: bId,
      label: cleanLabel,
      kind: opts.kind || guessKind(cleanLabel),
      chapter: typeof opts.chapter === 'number' ? opts.chapter : (book.currentChapter || 1),
      source: opts.source || 'reader'
    };
    lib.connections.push(connection);
    return { connection: connection, created: true };
  }

  function connectionsFor(lib, book, characterId) {
    return visibleConnections(lib, book)
      .filter(function (c) { return c.a === characterId || c.b === characterId; })
      .map(function (c) {
        var otherId = c.a === characterId ? c.b : c.a;
        return { connection: c, other: characterById(lib, otherId) };
      })
      .filter(function (entry) { return entry.other; });
  }

  /* A connection as a plain sentence, the way a reader would say it. */
  function connectionSentence(lib, connection, fromId) {
    var a = characterById(lib, connection.a);
    var b = characterById(lib, connection.b);
    if (!a || !b) return '';
    var label = connection.label || 'Connected';
    if (fromId && fromId === b.id) {
      return b.name + ': ' + label + ' (' + a.name + ')';
    }
    return a.name + ': ' + label + ' (' + b.name + ')';
  }

  /* ---------- fading ink ----------
     1 means seen recently, ink full. Towards 0.35 as chapters pass
     without them. Never invisible: faded is a prompt, not a deletion. */
  function inkFor(character, book) {
    if (!book || book.finished) return 1;
    var gap = Math.max(0, (book.currentChapter || 0) - (character.lastChapter || 0));
    if (gap <= 2) return 1;
    return Math.max(0.35, 1 - (gap - 2) * 0.045);
  }

  function aboutToForget(lib, book, limit) {
    return visibleCharacters(lib, book)
      .map(function (c) { return { character: c, ink: inkFor(c, book) }; })
      .filter(function (entry) { return entry.ink < 0.8; })
      .sort(function (x, y) { return x.ink - y.ink; })
      .slice(0, limit || 3)
      .map(function (entry) { return entry.character; });
  }

  /* ---------- name spotting from a page ----------
     Rules, not a language model. It only ever sees text the reader hands
     it, so it cannot know the ending. Candidates are capitalised name
     shapes that appear mid-sentence, or repeat, or sit next to a title.
     The reader taps to confirm; nothing is added silently. */

  var NOT_NAMES = {};
  ('The A An And But Or If Then When While After Before As At By For From In Into Of On To With Without ' +
   'He She They It We You I His Her Their Its My Your Our This That These Those There Here What Who Whom ' +
   'Chapter Part Book Page One Two Three Four Five Six Seven Eight Nine Ten First Second Third ' +
   'Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June ' +
   'July August September October November December North South East West God Gods Lord Lady King Queen ' +
   'Sir Madam Mr Mrs Miss Doctor Captain Professor Saint St').split(' ')
    .forEach(function (w) { NOT_NAMES[w.toLowerCase()] = true; });

  var TITLES = { lord: 1, lady: 1, king: 1, queen: 1, captain: 1, doctor: 1, professor: 1, saint: 1, sir: 1, prince: 1, princess: 1, general: 1, master: 1, mother: 1, father: 1, brother: 1, sister: 1 };

  function spotNames(text) {
    var clean = String(text || '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
    var sentences = clean.split(/(?<=[.!?])\s+|\n+/);
    var counts = {};   // normalised -> {name, count, midSentence, titled}
    sentences.forEach(function (sentence) {
      var tokens = sentence.match(/[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’-]*/g) || [];
      var i = 0;
      while (i < tokens.length) {
        var token = tokens[i];
        var isCapitalised = /^[A-ZÀ-ÖØ-Þ]/.test(token) && token.length > 1 && !/^[A-Z]+$/.test(token);
        if (!isCapitalised) { i += 1; continue; }
        /* Grow a run of capitalised words: "Mara Venn", "Tomas of the Ford"
           stops at "of", which is fine, Mara Venn is the name that matters. */
        var parts = [token];
        var j = i + 1;
        while (j < tokens.length && parts.length < 3) {
          var next = tokens[j];
          if (/^[A-ZÀ-ÖØ-Þ]/.test(next) && next.length > 1 && !NOT_NAMES[next.toLowerCase()]) {
            parts.push(next); j += 1;
          } else break;
        }
        var name = parts.join(' ');
        var key = normaliseName(name);
        var firstWord = parts[0].toLowerCase();
        var previous = i > 0 ? tokens[i - 1].toLowerCase() : '';
        var startsWithTitle = !!TITLES[firstWord] && parts.length > 1;
        if (!NOT_NAMES[firstWord] || TITLES[previous] || startsWithTitle) {
          if (!counts[key]) counts[key] = { name: name, count: 0, midSentence: 0, titled: false };
          counts[key].count += 1;
          if (i > 0) counts[key].midSentence += 1;
          if (TITLES[previous] || startsWithTitle) counts[key].titled = true;
        }
        i = j;
      }
    });
    var results = Object.keys(counts).map(function (k) { return counts[k]; })
      .filter(function (entry) {
        var words = entry.name.split(' ');
        if (words.length > 1) return true;                    // "Mara Venn" is a name
        if (entry.titled) return true;                        // "Captain Rook"
        if (entry.midSentence >= 1 && entry.count >= 2) return true;
        if (entry.midSentence >= 2) return true;
        return false;
      });
    /* Drop a lone first name when the full name is also present. */
    results = results.filter(function (entry) {
      if (entry.name.indexOf(' ') !== -1) return true;
      return !results.some(function (other) {
        return other !== entry && normaliseName(other.name).split(' ')[0] === normaliseName(entry.name);
      });
    });
    results.sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); });
    return results.slice(0, 40).map(function (entry) {
      return { name: entry.name, count: entry.count };
    });
  }

  /* Names that share a paragraph probably share a scene. Suggest, never
     assume: the reader taps to connect them. */
  function suggestConnections(text, names) {
    var paragraphs = String(text || '').split(/\n\s*\n|\n/);
    var pairs = {};
    paragraphs.forEach(function (paragraph) {
      var present = names.filter(function (name) {
        var first = name.split(' ')[0];
        return new RegExp('\\b' + first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(paragraph);
      });
      for (var i = 0; i < present.length; i++) {
        for (var j = i + 1; j < present.length; j++) {
          var key = [present[i], present[j]].sort().join('|');
          pairs[key] = (pairs[key] || 0) + 1;
        }
      }
    });
    return Object.keys(pairs)
      .map(function (key) { var p = key.split('|'); return { a: p[0], b: p[1], together: pairs[key] }; })
      .sort(function (x, y) { return y.together - x.together; })
      .slice(0, 8);
  }

  /* "Mara is Tomas's sister" / "Mara hates the captain" / just "Mara".
     Returns {names:[...], label} for the reader to confirm with one tap. */
  function parseSpoken(text) {
    var clean = String(text || '').trim().replace(/\s+/g, ' ');
    if (!clean) return { names: [], label: '' };
    var relation = clean.match(/^(.+?)\s+(?:is|was)\s+(.+?)['’]s\s+(.+)$/i);
    if (relation) {
      return {
        names: [titleCase(relation[1]), titleCase(relation[2])],
        label: relation[3].trim().replace(/[.!]$/, '')
      };
    }
    var verb = clean.match(/^(.+?)\s+(hates|loves|serves|follows|owes|killed|betrayed|married)\s+(?:the\s+)?(.+)$/i);
    if (verb) {
      return {
        names: [titleCase(verb[1]), titleCase(verb[3].replace(/[.!]$/, ''))],
        label: verb[2].toLowerCase()
      };
    }
    var spotted = spotNames(clean.charAt(0).toUpperCase() + clean.slice(1) + '. ' + clean + '.');
    if (spotted.length) return { names: spotted.map(function (s) { return s.name; }), label: '' };
    var words = clean.replace(/[.!]$/, '').split(' ');
    if (words.length <= 3) return { names: [titleCase(clean.replace(/[.!]$/, ''))], label: '' };
    return { names: [], label: '' };
  }

  function titleCase(text) {
    return String(text || '').trim().split(' ').map(function (word) {
      if (!word) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    }).join(' ');
  }

  /* ---------- reading log and the year card ---------- */

  function logReading(lib, bookId, dateString, chapters) {
    var existing = lib.readingLog.find(function (e) { return e.bookId === bookId && e.date === dateString; });
    if (existing) {
      existing.chapters = Math.max(existing.chapters || 0, chapters || 0);
      return existing;
    }
    var entry = { id: uid('read'), bookId: bookId, date: dateString, chapters: chapters || 0 };
    lib.readingLog.push(entry);
    return entry;
  }

  function yearStats(lib, year) {
    var prefix = String(year) + '-';
    var entries = lib.readingLog.filter(function (e) { return e.date.indexOf(prefix) === 0; });
    var days = {};
    var chapters = 0;
    entries.forEach(function (e) { days[e.date] = true; chapters += e.chapters || 0; });
    var finished = lib.books.filter(function (b) {
      return b.finished && b.finishedDate && b.finishedDate.indexOf(prefix) === 0;
    }).length;
    return { daysRead: Object.keys(days).length, chapters: chapters, booksFinished: finished, entries: entries };
  }

  /* ---------- import and export safety ---------- */

  function sanitiseLibrary(data) {
    var lib = emptyLibrary();
    if (!data || typeof data !== 'object') return lib;
    ['books', 'characters', 'connections', 'groups', 'readingLog'].forEach(function (key) {
      if (Array.isArray(data[key])) {
        lib[key] = data[key].filter(function (item) { return item && typeof item === 'object' && item.id; });
      }
    });
    if (data.settings && typeof data.settings === 'object') {
      lib.settings = Object.assign(lib.settings, data.settings);
    }
    /* Drop connections pointing at people who are not there. */
    var ids = {};
    lib.characters.forEach(function (c) { ids[c.id] = true; });
    lib.connections = lib.connections.filter(function (c) { return ids[c.a] && ids[c.b]; });
    if (lib.settings.currentBookId && !bookById(lib, lib.settings.currentBookId)) {
      lib.settings.currentBookId = lib.books.length ? lib.books[0].id : null;
    }
    return lib;
  }

  return {
    uid: uid, slugify: slugify, normaliseName: normaliseName, titleCase: titleCase,
    emptyLibrary: emptyLibrary, bookById: bookById, characterById: characterById,
    charactersOf: charactersOf, connectionsOf: connectionsOf, groupsOf: groupsOf,
    isVisible: isVisible, visibleCharacters: visibleCharacters,
    visibleConnections: visibleConnections, hiddenCount: hiddenCount,
    findCharacterByName: findCharacterByName, addCharacter: addCharacter,
    removeCharacter: removeCharacter,
    CONNECTION_KINDS: CONNECTION_KINDS, kindColour: kindColour, guessKind: guessKind,
    findConnection: findConnection, connect: connect, connectionsFor: connectionsFor,
    connectionSentence: connectionSentence,
    inkFor: inkFor, aboutToForget: aboutToForget,
    spotNames: spotNames, suggestConnections: suggestConnections, parseSpoken: parseSpoken,
    logReading: logReading, yearStats: yearStats, sanitiseLibrary: sanitiseLibrary
  };
});
