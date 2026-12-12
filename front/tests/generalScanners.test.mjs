import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { scanPlace } from '../src/utils/scanWho.js';

const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf-8');

test('the volunteer reads the college and the ceremony of the ticket', () => {
  assert.deepEqual(scanPlace({ college_name: 'كلية الطب', ticket_event_name: 'حفل الطب' }), {
    college: 'كلية الطب', ceremony: 'حفل الطب',
  });
  assert.deepEqual(scanPlace({ college_name: 'كلية الطب' }), { college: 'كلية الطب', ceremony: '' });
  assert.equal(scanPlace({ decision: 'NOT_FOUND' }), null);
  assert.equal(scanPlace(null), null);
});

test('both result screens show the college and the ceremony', () => {
  for (const page of ['pages/scanner/ScanSuccessResult.jsx', 'pages/scanner/ScanErrorResult.jsx']) {
    const source = read(page);
    assert.ok(source.includes('scanPlace(') && source.includes('<ScanPlace'), page);
  }
});

test('a new account needs a name and a password only', () => {
  const page = read('pages/admin/AdminScannersSettings.jsx');
  assert.ok(!page.includes('scanner-ceremony') && !page.includes('الحفل المخصص') && !page.includes('event_id'));
  assert.ok(page.includes('كل الحفلات'));
});

test('the camera screen says it scans every ceremony', () => {
  const camera = read('pages/scanner/ScannerCamera.jsx');
  assert.ok(camera.includes('كل الحفلات') && !camera.includes('getScannerEvent'));
});
