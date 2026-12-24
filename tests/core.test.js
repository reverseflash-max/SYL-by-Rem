/* Run: node tests/core.test.js
   These tests are the challenge test, in code: add a person and they are
   on the map, connect two people and change it, spoiler rules, and the
   page helper never inventing people out of thin air. */
'use strict';
const assert = require('assert');
const Core = require('../app/src/main/assets/www/core.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed += 1; console.log('ok - ' + name); }
  catch (err) { console.error('FAIL - ' + name + '\n  ' + err.message); process.exitCode = 1; }
}

function freshBook() {
  const lib = Core.emptyLibrary();
  const book = { id: 'book-1', title: 'Test', author: '', totalChapters: 60, currentChapter: 9, cloth: 'cloth', finished: false };
  lib.books.push(book);
  return { lib, book };
}

test('adding Vin puts Vin on the map (the test Claude failed)', () => {
  const { lib, book } = freshBook();
  const result = Core.addCharacter(lib, book, 'Vin');
  assert.strictEqual(result.created, true);
  assert.ok(Core.visibleCharacters(lib, book).some(c => c.name === 'Vin'),
    'Vin must be in the visible cast, which is what the map draws');
});

test('adding the same name twice makes no twin', () => {
  const { lib, book } = freshBook();
  Core.addCharacter(lib, book, 'Mara Venn');
  const again = Core.addCharacter(lib, book, 'mara venn');
  assert.strictEqual(again.created, false);
  assert.strictEqual(Core.charactersOf(lib, book.id).length, 1);
});

test('adding a first name finds the full name instead of a twin', () => {
  const { lib, book } = freshBook();
  Core.addCharacter(lib, book, 'Vin Venture');
  const result = Core.addCharacter(lib, book, 'Vin');
  assert.strictEqual(result.created, false);
  assert.strictEqual(result.character.name, 'Vin Venture');
  assert.strictEqual(Core.charactersOf(lib, book.id).length, 1);
});

test('connect two people, then change that connection', () => {
  const { lib, book } = freshBook();
  const a = Core.addCharacter(lib, book, 'Mara').character;
  const b = Core.addCharacter(lib, book, 'Tomas').character;
  const first = Core.connect(lib, book, a.id, b.id, 'travelling together');
  assert.strictEqual(first.created, true);
  const changed = Core.connect(lib, book, b.id, a.id, 'sister');
  assert.strictEqual(changed.created, false, 'same pair updates, never stacks');
  assert.strictEqual(Core.connectionsOf(lib, book.id).length, 1);
  assert.strictEqual(changed.connection.label, 'sister');
  assert.strictEqual(changed.connection.kind, 'family');
});

test('your own chapter 9 note is never hidden from you', () => {
  const { lib, book } = freshBook(); // reader is at chapter 9
  const mara = Core.addCharacter(lib, book, 'Mara', { note: 'Has the scar.' }).character;
  const tomas = Core.addCharacter(lib, book, 'Tomas').character;
  Core.connect(lib, book, mara.id, tomas.id, 'sister');
  book.currentChapter = 3; // ribbon moved backwards, rereading
  assert.strictEqual(Core.visibleCharacters(lib, book).length, 2,
    'reader-added people stay visible whatever the ribbon says');
  assert.strictEqual(Core.visibleConnections(lib, book).length, 1);
});

test('imported facts from later chapters wait behind the ribbon, unnamed', () => {
  const { lib, book } = freshBook();
  const a = Core.addCharacter(lib, book, 'Mara').character;
  const b = Core.addCharacter(lib, book, 'The Captain').character;
  Core.connect(lib, book, a.id, b.id, 'secretly his daughter',
    { source: 'import', chapter: 41 });
  assert.strictEqual(Core.visibleConnections(lib, book).length, 0);
  assert.strictEqual(Core.hiddenCount(lib, book).connections, 1,
    'counted, so nobody silently vanishes, but never named');
  book.currentChapter = 41;
  assert.strictEqual(Core.visibleConnections(lib, book).length, 1,
    'reaching the chapter reveals it');
});

test('finishing the book reveals everything imported', () => {
  const { lib, book } = freshBook();
  const a = Core.addCharacter(lib, book, 'Mara').character;
  const b = Core.addCharacter(lib, book, 'Tomas').character;
  Core.connect(lib, book, a.id, b.id, 'married', { source: 'import', chapter: 58 });
  book.finished = true;
  assert.strictEqual(Core.visibleConnections(lib, book).length, 1);
});

test('fading ink: recent is full, long unseen fades but never vanishes', () => {
  const { lib, book } = freshBook();
  book.currentChapter = 40;
  const recent = Core.addCharacter(lib, book, 'Recent', { lastChapter: 39 }).character;
  const old = Core.addCharacter(lib, book, 'Old', { lastChapter: 4 }).character;
  assert.strictEqual(Core.inkFor(recent, book), 1);
  const oldInk = Core.inkFor(old, book);
  assert.ok(oldInk < 0.6 && oldInk >= 0.35, 'faded to ' + oldInk);
  assert.ok(Core.aboutToForget(lib, book).some(c => c.name === 'Old'));
});

test('page helper spots names on a page and ignores sentence starters', () => {
  const page = [
    'The ferry bell rang twice. Mara Venn counted the coins again and',
    'gave half to Tomas. Tomas laughed, but Mara did not. Behind them,',
    'Captain Rook watched the river. The river was rising. When Rook',
    'spoke, Mara Venn turned. Tomas of the Ford said nothing at all.'
  ].join('\n');
  const names = Core.spotNames(page).map(n => n.name);
  assert.ok(names.includes('Mara Venn'), 'found: ' + names.join(', '));
  assert.ok(names.includes('Tomas'), 'found: ' + names.join(', '));
  assert.ok(names.some(n => n.includes('Rook')), 'found: ' + names.join(', '));
  assert.ok(!names.includes('The'), 'no sentence-starter junk');
  assert.ok(!names.includes('When'), 'no sentence-starter junk');
});

test('page helper suggests connections only for people sharing a paragraph', () => {
  const text = 'Mara Venn met Tomas at the ferry.\n\nFar away, Captain Rook slept.';
  const pairs = Core.suggestConnections(text, ['Mara Venn', 'Tomas', 'Captain Rook']);
  assert.strictEqual(pairs.length, 1);
  assert.deepStrictEqual([pairs[0].a, pairs[0].b].sort(), ['Mara Venn', 'Tomas']);
});

test('saying it out loud: "Mara is Tomas\'s sister"', () => {
  const parsed = Core.parseSpoken("Mara is Tomas's sister");
  assert.deepStrictEqual(parsed.names, ['Mara', 'Tomas']);
  assert.strictEqual(parsed.label, 'sister');
  const plain = Core.parseSpoken('Mara Venn');
  assert.deepStrictEqual(plain.names, ['Mara Venn']);
});

test('a damaged import cannot break the library', () => {
  const lib = Core.sanitiseLibrary({
    books: [{ id: 'b1', title: 'X' }],
    characters: [{ id: 'c1', bookId: 'b1', name: 'Mara' }],
    connections: [{ id: 't1', bookId: 'b1', a: 'c1', b: 'ghost', label: 'sister' }],
    settings: { currentBookId: 'missing' }
  });
  assert.strictEqual(lib.connections.length, 0, 'dangling thread dropped');
  assert.strictEqual(lib.settings.currentBookId, 'b1');
  assert.strictEqual(Core.sanitiseLibrary(null).books.length, 0);
  assert.strictEqual(Core.sanitiseLibrary('nonsense').books.length, 0);
});

test('reading log feeds the library card without double counting a day', () => {
  const { lib, book } = freshBook();
  Core.logReading(lib, book.id, '2026-12-24', 2);
  Core.logReading(lib, book.id, '2026-12-24', 3);
  Core.logReading(lib, book.id, '2026-12-25', 1);
  const stats = Core.yearStats(lib, 2026);
  assert.strictEqual(stats.daysRead, 2);
  assert.strictEqual(stats.chapters, 4);
});

console.log('\n' + passed + ' tests passed');
