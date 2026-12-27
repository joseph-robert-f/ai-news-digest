import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aiThreads, isAi, toThread, topComments } from './hacker-news.mjs';

const hit = (id, title, points, more = {}) => ({ objectID: String(id), title, points, num_comments: 5, created_at_i: 1000 + id, url: `https://a.com/${id}`, ...more });
const item = (id, title, score, more = {}) => ({ id, title, score, descendants: 5, time: 1000 + id, url: `https://a.com/${id}`, type: 'story', ...more });

test('Finds AI titles and leaves other titles out', () => {
  for (const title of ['Claude Opus 5.6', 'Show HN: An LLM in 200 lines', 'New A.I. law', 'GPT-6.3 is out', 'I stopped vibe coding', 'Nvidia earnings', 'Run open-weight models at home', 'Opus had silently removed full protein sequences', 'GPT5 is here', 'Qwen3-32B on a laptop', 'AIs are weird',
    'Getting Started with Open Models', 'No reason to use Fable 5.2', '4k malicious agent skills', 'Google Antigravity on iOS', '100B-token GLM-5.4 run']) assert.ok(isAi({ title }), title);
  for (const title of ['Maintaining old trains', 'SQLite 4 released', 'Why Rust is hard', 'Air travel in 2026', 'The trail of the email', 'Haiku OS beta 6', 'A fable for adults']) assert.ok(!isAi({ title }), title);
  assert.ok(isAi({ title: 'A new way to work', url: 'https://www.anthropic.com/news/x' }));
  assert.ok(!isAi({ title: 'A new way to work', url: 'https://notanthropic.com/x' }));
  assert.ok(!isAi({ title: 'A new way to work', url: 'https://netflix.ai.com/x' }));
});

test('Makes the same thread from both APIs, as plain text', () => {
  const want = { id: 7, time: 1007, title: 'AI & "you" <b>', thread: 'https://news.ycombinator.com/item?id=7', url: 'https://a.com/7', points: 50, comments: 5 };
  assert.deepEqual(toThread(hit(7, 'AI &amp; \u001b\u202e&quot;you&quot; <b>', 50)), want);
  assert.deepEqual(toThread(item(7, 'AI &amp; &quot;you&quot; &lt;b&gt;', 50)), want);
  assert.equal(toThread(hit(7, 'Ask HN: AI?', 50, { url: 'javascript:alert(1)' })).url, '');
  assert.equal(toThread(hit(7, 'AI', 50, { url: 'https://a.com/\u001b[2J' })).url, '');
  assert.equal(toThread(null), null);
  for (const bad of [{ objectID: 'x' }, { title: '' }, { dead: true }]) assert.equal(toThread(hit(7, 'AI', 50, bad)), null);
});

test('Sorts by points, and uses the official API when the search is down', async () => {
  const search = async () => ({ hits: [null, hit(1, 'AI one', 50), hit(2, 'AI two', 90), hit(3, 'Trains', 500)] });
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
  const listOnly = async (url) => { if (url.endsWith('/beststories.json')) return [1, 2]; throw new Error('down'); };
  await assert.rejects(aiThreads(1000, 2000, listOnly), /most threads/);
});

test('Reads comments and replies as plain text, in the order of the site', async () => {
  const data = {
    1: item(1, 'AI one', 50, { kids: [9, 8, 7] }),
    9: { id: 9, text: '&gt; Their words<p>It&#x27;s <i>good</i> <a href="https:&#x2F;&#x2F;b.com">b</a>', kids: [4, 5, 6] },
    8: { id: 8, deleted: true }, 7: { id: 7, text: 'x'.repeat(900) },
    4: { id: 4, text: 'No.' }, 5: { id: 5, text: 'Yes.' }, 6: { id: 6, text: 'Third.' },
  };
  const get = async (url) => data[/item\/(\d+)/.exec(url)[1]] ?? null;
  const r = await topComments(1, get);
  assert.deepEqual(r.comments[0], { text: "> Their words / It's good b", replies: 3, answers: ['No.', 'Yes.'] });
  assert.equal(r.comments[1].text, `${'x'.repeat(500)} [cut]`);
  assert.deepEqual([r.comments.length, r.all], [2, 3]);
  assert.equal(await topComments(55, get), null);
});
