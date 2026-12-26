import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findProblem, issueFor } from './edition-watch.mjs';

const DATE = '2027-01-20';
const SITE = 'https://site.test/digest/';
const page = (title, n) => `<html><head><title>AI News Digest — ${title}</title></head><body><main>${'word '.repeat(n)}</main></body></html>`;
const site = (digests, html) => async (url) => {
  assert.ok(String(url).startsWith(SITE));
  const isList = url.pathname.endsWith('digests.json');
  if (!isList && html === undefined) return { ok: false, status: 404 };
  return { ok: true, status: 200, json: async () => ({ digests }), text: async () => html };
};
const entry = [{ date: DATE, path: '2027/January/a b/20 January.html' }];

test('A live edition gives no message', async () => {
  assert.equal(await findProblem(SITE, DATE, site(entry, page('20 January 2027', 400))), null);
});
test('A missing, unreadable, blank or misdated edition gives one reason', async () => {
  assert.match(await findProblem(SITE, DATE, site([{ date: '2027-01-19', path: 'x' }])), /no edition/);
  assert.match(await findProblem(SITE, DATE, site(entry)), /HTTP 404/);
  assert.match(await findProblem(SITE, DATE, site(entry, page('20 January 2027', 3))), /blank/);
  assert.match(await findProblem(SITE, DATE, site(entry, page('19 January 2027', 400))), /wrong date/);
  assert.match(await findProblem(SITE, DATE, async () => { throw new Error('offline'); }), /offline/);
});
test('The title is the same all day, so a second run can find it', () => {
  const issue = issueFor(DATE, 'The site has no edition.', { owner: 'someone', repo: 'someone/x' });
  assert.equal(issue.title, 'No AI News Digest on the site for 20 January 2027');
  assert.match(issue.body, /^@someone The site has no edition\./);
});
