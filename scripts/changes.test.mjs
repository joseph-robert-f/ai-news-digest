import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { checkChanges, rewordedNow, wellFormed } from './lib/changes.mjs';
import { easternNow, listEditions } from './lib/digest.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const rules = JSON.parse(await read('scripts/edition-rules.json'));

// The front page holds these functions, so test the code that readers run.
const code = /<script id="changes-logic">([\s\S]*?)<\/script>/.exec(await read('index.html'))[1];
const { usableChanges, changesForReader, changesForEdition, tell } = new Function(`${code}; return { usableChanges, changesForReader, changesForEdition, tell };`)();

const ceo = {
  topic: 'Nvidia CEO',
  was: [{ edition: '2026-11-13', says: 'Huang has resigned' }, { edition: '2026-11-16', says: 'The resignation is unconfirmed' }, { edition: '2026-11-29', says: 'Huang is a former CEO' }],
  now: { says: 'The board reinstated Huang', date: '2026-11-23', edition: '2026-11-24', source: 'https://nvidia.com/news/1' },
};
const LATEST = '2026-12-27';
const lines = (read_, told = {}, list = [ceo], latest = LATEST) => changesForReader(list, (d) => read_.includes(d), told, latest).map((l) => `${l.was} -> ${l.now.says}`);

test('A reader sees a change only if they read the old statement last', () => {
  assert.deepEqual(lines([]), []);
  assert.deepEqual(lines(['2026-11-12', '2026-12-26']), []);
  assert.deepEqual(lines(['2026-11-13']), ['Huang has resigned -> The board reinstated Huang']);
  assert.deepEqual(lines(['2026-11-16', '2026-11-13']), ['The resignation is unconfirmed -> The board reinstated Huang']);
  assert.deepEqual(lines(['2026-11-13', '2026-11-24']), [], 'they read the correction');
  assert.deepEqual(lines(['2026-11-24', '2026-11-29']), ['Huang is a former CEO -> The board reinstated Huang'], 'a later edition was wrong again');
});

test('A line stays until the next edition, and does not come back', () => {
  const told = { 'Nvidia CEO': { says: ceo.now.says, on: LATEST, done: false } };
  assert.equal(lines(['2026-11-13'], told).length, 1);
  assert.equal(lines(['2026-11-13'], told, [ceo], '2026-12-28').length, 0);
  assert.equal(lines(['2026-11-13'], { 'Nvidia CEO': { says: ceo.now.says, on: LATEST, done: true } }).length, 0, 'after "Got it"');
});

test('A line comes back if a later edition was wrong again', () => {
  const told = { 'Nvidia CEO': { says: ceo.now.says, on: '2026-11-24', done: true } };
  assert.equal(lines(['2026-11-13'], told, [ceo], '2026-11-30').length, 0);
  assert.deepEqual(lines(['2026-11-13', '2026-11-29'], told, [ceo], '2026-11-30'), ['Huang is a former CEO -> The board reinstated Huang']);
  told['Nvidia CEO'].on = '2026-11-30';
  assert.equal(lines(['2026-11-13', '2026-11-29'], told, [ceo], '2026-12-01').length, 0);
});

test('An old tab does not replace a newer record', () => {
  const l = [{ topic: 'A', was: 'x', now: { says: 'new' } }];
  const after = (first) => { const told = { A: first }; tell(told, l, '2026-12-27', false); return told.A; };
  assert.deepEqual(after({ says: 'newer', on: '2026-12-28', done: false }), { says: 'newer', on: '2026-12-28', done: false });
  assert.equal(after({ says: 'new', on: '2026-12-27', done: true }).done, true);
  assert.equal(after({ says: 'old', on: '2026-12-26', done: true }).says, 'new');
  assert.deepEqual(after(3), { says: 'new', on: '2026-12-27', done: false });
});

test('A statement that is true again is left out', () => {
  const rule = { ...ceo, was: [{ edition: '2026-12-05', says: 'The rule is in force', trueAgain: true }, { edition: '2026-12-12', says: 'A court blocked the rule' }] };
  const [usable] = usableChanges({ changes: [rule] });
  assert.deepEqual(changesForEdition([usable], '2026-12-05'), []);
  assert.deepEqual(lines(['2026-12-05'], {}, [usable]), []);
  assert.equal(lines(['2026-12-05', '2026-12-12'], {}, [{ ...usable, now: { ...usable.now, edition: undefined } }]).length, 1);
  assert.deepEqual(usableChanges({ changes: [{ ...ceo, was: [rule.was[0]] }] }), []);
});

test('A second change starts from what the strip said', () => {
  const again = { ...ceo, was: [...ceo.was, { edition: '2026-11-24', says: ceo.now.says }], now: { ...ceo.now, says: 'Huang retired', date: '2027-01-05', edition: '2027-01-06' } };
  const told = { 'Nvidia CEO': { says: ceo.now.says, on: LATEST } };
  assert.deepEqual(lines(['2026-11-13'], told, [again], '2027-01-06'), ['The board reinstated Huang -> Huang retired']);
});

test('A change that no edition reported is still shown', () => {
  const { edition, ...now } = ceo.now;
  assert.equal(edition, '2026-11-24');
  assert.equal(lines(['2026-11-13', '2026-11-24', '2026-12-26'], {}, [{ ...ceo, now }]).length, 1);
});

test('An old edition lists only what it said itself', () => {
  assert.deepEqual(changesForEdition([ceo], '2026-11-16').map((l) => l.was), ['The resignation is unconfirmed']);
  assert.deepEqual(changesForEdition([ceo], '2026-11-24'), []);
});

test('A bad entry does not hide the good ones, and the newest change is first', () => {
  const newer = { ...ceo, topic: 'Newer', now: { ...ceo.now, date: '2026-12-01', edition: undefined } };
  const bad = [null, 4, {}, { ...ceo, was: [] }, { ...ceo, was: 'x' }, { ...ceo, was: [null] }, { ...ceo, now: { ...ceo.now, source: 'javascript:alert(1)' } },
    { ...ceo, now: { ...ceo.now, date: 'soon' } }, { ...ceo, topic: { a: 1 } }, { ...ceo, now: { ...ceo.now, edition: '../x' } }];
  assert.deepEqual(usableChanges({ changes: [...bad, ceo, newer] }).map((c) => c.topic), ['Newer', 'Nvidia CEO']);
  for (const x of [null, [], {}, { changes: {} }, 'x']) assert.deepEqual(usableChanges(x), []);
  assert.deepEqual(changesForReader([{ ...ceo, topic: 'constructor' }], () => true, {}, LATEST).length, 1);
});

// ---------------------------------------------------------------- the check of the file

const page = (date, text, href = 'https://nvidia.com/news/1') => ({ date, html: `<html><body><main><p>${text}</p><a href="${href}">x</a></main></body></html>` });
const editions = [page('2026-11-13', 'He resigned'), page('2026-11-16', 'Unclear'), page('2026-11-24', 'Reinstated 331-0'), page('2026-11-29', 'Former')];
const check = (changes, more = {}) => checkChanges({ data: { changes }, editions, today: LATEST, rules, ...more });
const has = (list, re) => assert.ok(list.some((m) => re.test(m)), `expected ${re} in:\n${list.join('\n') || '(empty)'}`);
const withNow = (x) => [{ ...ceo, now: { ...ceo.now, ...x } }];
const withWas = (...was) => [{ ...ceo, was }];

test('A good file passes', () => {
  assert.deepEqual(check([ceo]), []);
  assert.deepEqual(check(withNow({ says: 'The board voted 331-0 for Huang', source: 'https://www.nvidia.com/news/1/?utm_source=x' })), []);
  assert.deepEqual(check([]), []);
});

test('A bad file is reported', () => {
  has(checkChanges({ data: [], editions, today: LATEST, rules }), /must be/);
  has(check([ceo, { ...ceo, topic: 'nvidia ceo' }]), /twice/);
  has(check([null]), /needs "topic"/);
  has(check(withNow({ says: 'The board voted 31-0 for Huang' })), /number 31 is not in/);
  has(check(withNow({ source: 'https://nvidia.com/', edition: undefined })), /not a home page/);
  has(check(withWas({ ...ceo.was[0], trueAgain: 'yes' })), /can only be true/);
  has(check([{ ...ceo, kind: 'x' }]), /"kind" is not a field/);
  has(check(withNow({ source: 'https://other.com/1' })), /one of the links/);
  has(check(withNow({ source: 'http://nvidia.com/news/1' })), /full https/);
  has(check(withNow({ source: 'https://news.ycombinator.com/item?id=1' })), /original report/);
  has(check(withNow({ date: '2027-01-01' })), /not in the future/);
  has(check(withNow({ date: '2026-11-25' })), /older than the event/);
  has(check(withNow({ edition: '2026-11-25' })), /no edition for 2026-11-25/);
  has(check(withNow({ edition: '2026-11-29' })), /cannot be in "was" and in "now"/);
  has(check(withNow({ says: 'The board voted 9-0 for Huang' })), /number 9 is not in/);
  has(check(withNow({ says: 'The board reinstated Huang.' })), /final period/);
  has(check(withNow({ says: '<b>Huang</b> is back' })), /plain text/);
  has(check(withNow({ says: 'word '.repeat(15).trim() })), /2 to 14 words/);
  has(check(withWas({ edition: '2026-11-14', says: 'Huang has resigned' })), /no edition for 2026-11-14/);
  has(check(withWas({ edition: '2026-11-13', says: ceo.now.says })), /same thing/);
});

test('A daily run can add, but it cannot drop what an edition said', () => {
  const old = { changes: [ceo] };
  assert.deepEqual(check([ceo], { old }), []);
  has(check([], { old }), /topic "Nvidia CEO" is gone/);
  has(check(withWas({ ...ceo.was[0], says: 'Huang was promoted' }, ...ceo.was.slice(1)), { old }), /in the same words/);
  has(check([ceo], { old: { changes: [] }, today: '2026-11-29' }), /today's edition cannot be in "was"/);
  assert.deepEqual(check(withNow({ says: 'The board brought Huang back' }), { old }), [], 'a better wording of "now"');
  assert.deepEqual(check([{ ...ceo, was: [{ ...ceo.was[0], trueAgain: true }, ...ceo.was.slice(1)] }], { old }), []);
  has(check(withWas(ceo.was[0], ceo.was[1]), { old }), /what the 2026-11-29 edition said/);
  const next = { says: 'Huang took a new role', date: '2026-11-29', edition: '2026-11-30', source: 'https://nvidia.com/news/1' };
  const more = [...editions, page('2026-11-30', 'New role')];
  has(check([{ ...ceo, now: next }], { old, editions: more }), /must hold what the 2026-11-24 edition said/);
  assert.deepEqual(check([{ ...ceo, was: [...ceo.was, { edition: '2026-11-24', says: ceo.now.says }], now: next }], { old, editions: more }), []);
});

test('A daily run can repair a wrong line on main', () => {
  const bad = { ...ceo, was: [{ ...ceo.was[0], says: `${ceo.was[0].says} for $987B` }, ...ceo.was.slice(1)] };
  has(check([bad]), /number 987 is not in/);
  assert.deepEqual(check([ceo], { old: { changes: [bad] } }), []);
  has(check([], { old: { changes: [bad] } }), /is gone/);
});

test('A new event behind the same edition gets a note, and a corrected date does not', () => {
  const old = { changes: [ceo] };
  assert.equal(rewordedNow({ changes: withNow({ says: 'The board brought Huang back' }) }, old).length, 1);
  assert.deepEqual(rewordedNow(old, old), []);
  assert.deepEqual(rewordedNow(old, undefined), []);
  assert.deepEqual(check(withNow({ date: '2026-11-22' }), { old }), []);
});

test('A bad file on main does not stop the next daily run', () => {
  for (const x of [null, 4, [], {}, { changes: {} }, { changes: [null, 1, {}, { topic: 'A', was: {}, now: {} }, { topic: 'A', was: [null], now: { says: 'x' } }, { topic: 'A', was: [] }] }]) {
    assert.deepEqual(wellFormed(x), []);
    assert.deepEqual(check([ceo], { old: x }), []);
    assert.ok(Array.isArray(checkChanges({ data: x, editions, today: LATEST, rules, old: x })));
  }
});

test('changes.json is correct', async () => {
  assert.deepEqual(checkChanges({ data: JSON.parse(await read('changes.json')), editions: await listEditions(), today: easternNow().date, rules }), []);
});
