import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aiThreads, isAi, toThread, topComments } from './hacker-news.mjs';

const hit = (id, title, points, more = {}) => ({ objectID: String(id), title, points, num_comments: 5, created_at_i: 1000 + id, url: `https://a.com/${id}`, ...more });
const item = (id, title, score, more = {}) => ({ id, title, score, descendants: 5, time: 1000 + id, url: `https://a.com/${id}`, type: 'story', ...more });

test('Finds AI titles and leaves other titles out', () => {
  for (const title of ['Claude Opus 5.6', 'Show HN: An LLM in 200 lines', 'New A.I. law', 'GPT-6.3 is out', 'I stopped vibe coding', 'Nvidia earnings', 'Run open-weight models at home']) assert.ok(isAi({ title }), title);
  for (const title of ['Maintaining old trains', 'SQLite 4 released', 'Why Rust is hard', 'Air travel in 2026', 'The trail of the email']) assert.ok(!isAi({ title }), title);
  assert.ok(isAi({ title: 'A new way to work', url: 'https://www.anthropic.com/news/x' }));
  assert.ok(!isAi({ title: 'A new way to work', url: 'https://notanthropic.com/x' }));
});

test('Makes the same thread from both APIs, as plain text', () => {
  const want = { id: 7, time: 1007, title: 'AI & "you"', thread: 'https://news.ycombinator.com/item?id=7', url: 'https://a.com/7', points: 50, comments: 5 };
  assert.deepEqual(toThread(hit(7, 'AI &amp; <b>&quot;you&quot;</b>', 50)), want);
  assert.deepEqual(toThread(item(7, 'AI &amp; &quot;you&quot;', 50)), want);
  assert.equal(toThread(hit(7, 'Ask HN: AI?', 50, { url: 'javascript:alert(1)' })).url, '');
  for (const bad of [{ objectID: 'x' }, { title: '' }, { dead: true }]) assert.equal(toThread(hit(7, 'AI', 50, bad)), null);
});

test('Sorts by points, and uses the official API when the search is down', async () => {
  const search = async () => ({ hits: [hit(1, 'AI one', 50), hit(2, 'AI two', 90), hit(3, 'Trains', 500)] });
  assert.deepEqual((await aiThreads(1000, 2000, search)).threads.map((t) => t.id), [2, 1]);
  const official = async (url) => {
    if (url.includes('algolia')) throw new Error('down');
    if (url.endsWith('/beststories.json')) return [1, 2, 3, 4, 5];
    const id = Number(/item\/(\d+)/.exec(url)[1]);
    if (id === 5) throw new Error('one item fails');
    return [null, item(1, 'AI one', 50), item(2, 'AI few points', 10), item(3, 'AI too old', 90, { time: 5 }), item(4, 'AI four', 70)][id];
  };
  const r = await aiThreads(1000, 2000, official);
  assert.deepEqual(r.threads.map((t) => t.id), [4, 1]);
  assert.match(r.source, /did not answer/);
  await assert.rejects(aiThreads(1000, 2000, async () => { throw new Error('all down'); }));
});

test('Reads the top comments as plain text, in the order of the site', async () => {
  const data = {
    1: item(1, 'AI one', 50, { kids: [9, 8, 7] }),
    9: { id: 9, text: 'First<p>It&#x27;s <i>good</i> <a href="https:&#x2F;&#x2F;b.com">b</a>', kids: [1, 2] },
    8: { id: 8, deleted: true }, 7: { id: 7, text: 'x'.repeat(900) },
  };
  const get = async (url) => data[/item\/(\d+)/.exec(url)[1]] ?? null;
  const r = await topComments(1, get);
  assert.deepEqual(r.comments.map((c) => [c.text.slice(0, 20), c.replies]), [["First It's good b", 2], ['x'.repeat(20), 0]]);
  assert.equal(r.comments[1].text.length, 700);
  assert.equal(await topComments(5, get), null);
});
