import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isChunkLoadError, reloadOnce, RELOAD_GUARD_MS } from '../src/utils/chunkReload.js';
import { verificationPollDelay, VERIFICATION_POLL_MS } from '../src/utils/verificationPoll.js';
import { sharedStatsRequest } from '../src/utils/statsRequest.js';

const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf-8');
const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) };
};

test('a page file that disappeared after an upload is recognised', () => {
  for (const message of [
    'Failed to fetch dynamically imported module: https://x/assets/AdminDashboard-1.js',
    'error loading dynamically imported module',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/a.css',
  ]) assert.equal(isChunkLoadError(new Error(message)), true, message);
  assert.equal(isChunkLoadError(new TypeError("Cannot read properties of undefined")), false);
  assert.equal(isChunkLoadError(undefined), false);
});

test('the page reloads once, never in a loop, and not at all without storage', () => {
  const storage = memory();
  let reloads = 0;
  const reload = () => { reloads += 1; };
  assert.equal(reloadOnce(storage, reload, 1000), true);
  assert.equal(reloadOnce(storage, reload, 2000), false);
  assert.equal(reloadOnce(storage, reload, 1000 + RELOAD_GUARD_MS + 1), true);
  assert.equal(reloads, 2);
  const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => {} };
  assert.equal(reloadOnce(broken, reload, 5), false);
  assert.equal(reloads, 2);
});

test('the whole app sits inside an error boundary that offers a reload', () => {
  const main = read('main.jsx');
  assert.ok(main.includes('<ErrorBoundary>') && main.includes('vite:preloadError'));
  const boundary = read('components/ErrorBoundary.jsx');
  assert.ok(boundary.includes('getDerivedStateFromError') && boundary.includes('إعادة تحميل الصفحة'));
});

test('the code page asks less often the longer it waits', () => {
  assert.equal(VERIFICATION_POLL_MS, 15000);
  assert.equal(verificationPollDelay(0), 15000);
  assert.equal(verificationPollDelay(119000), 15000);
  assert.equal(verificationPollDelay(120000), 30000);
  assert.equal(verificationPollDelay(600000), 60000);
  assert.ok(read('pages/student/Otp.jsx').includes('verificationPollDelay('));
});

test('two screens asking for the same statistics send one request', async () => {
  let calls = 0;
  const request = async (path, options) => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 10));
    return { path, query: options?.query ?? null, n: calls };
  };
  const [a, b, other] = await Promise.all([
    sharedStatsRequest(request, null),
    sharedStatsRequest(request, null),
    sharedStatsRequest(request, 7),
  ]);
  assert.equal(calls, 2);
  assert.equal(a, b);
  assert.deepEqual(other.query, { event_id: 7 });
  await sharedStatsRequest(request, null);
  assert.equal(calls, 3, 'a later refresh asks again');
  assert.ok(read('utils/pendingPayments.js').includes('sharedStatsRequest('));
  assert.ok(read('pages/admin/hooks/useAdminStatsV2.js').includes('sharedStatsRequest('));
});
