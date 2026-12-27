import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findProblem, issueFor } from './edition-watch.mjs';

const DATE = '2027-01-20';
const PATH = '2027/January/a b/20 January.html';
const page = (title, n) => `<html><head><title>AI News Digest — ${title}</title></head><body><main>${'word '.repeat(n)}</main></body></html>`;
const good = page('20 January 2027', 400);
const b64 = (s) => ({ content: Buffer.from(s).toString('base64') });
// `html` is the page on main. `deploys` is newest first: [state, has today's page].
const github = ({ date = DATE, html = good, deploys = [['success', true]] }) => async (path) => {
  const url = new URL(path, 'https://api.test/');
  const ref = url.searchParams.get('ref');
  if (url.pathname === '/contents/digests.json') return b64(JSON.stringify({ digests: [{ date, path: PATH }] }));
  if (url.pathname === '/deployments') return deploys.map((_, i) => ({ id: i, sha: `sha${i}` }));
  const status = url.pathname.match(/^\/deployments\/(\d+)\/statuses$/);
  if (status) return [{ state: deploys[status[1]][0] }];
  assert.equal(decodeURIComponent(url.pathname), `/contents/${PATH}`);
  if (ref === 'main') return html && b64(html);
  return deploys[ref.slice(3)][1] ? b64(good) : null;
};
const problem = (state) => findProblem(DATE, github(state));

test('A deployed edition gives no message', async () => {
  assert.equal(await problem({}), null);
  assert.equal(await problem({ deploys: [['failure', true], ['success', true]] }), null);
});
test('A missing, blank or misdated edition gives one reason', async () => {
  assert.match(await problem({ date: '2027-01-19' }), /no edition/);
  assert.match(await problem({ html: null }), /no edition/);
  assert.match(await findProblem(DATE, async () => null), /no edition/);
  assert.match(await problem({ html: page('20 January 2027', 3) }), /blank/);
  assert.match(await problem({ html: page('19 January 2027', 400) }), /wrong date/);
});
test('An edition that was not deployed gives one reason', async () => {
  assert.match(await problem({ deploys: [['failure', true], ['success', false]] }), /was not deployed with it/);
  assert.match(await problem({ deploys: [['failure', true]] }), /no recent deploy/);
  assert.match(await problem({ deploys: [] }), /no recent deploy/);
});
test('The title is the same all day, so a second run can find it', () => {
  const issue = issueFor(DATE, 'The site has no edition.', { owner: 'someone', repo: 'someone/x' });
  assert.equal(issue.title, 'No AI News Digest on the site for 20 January 2027');
  assert.match(issue.body, /^@someone The site has no edition\./);
});
