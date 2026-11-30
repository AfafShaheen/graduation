import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { shieldLabel, packageLabel, studentPackageTitle, packageKey } from '../src/utils/companions.js';
import { buildPackagesPayload, nextCompanions } from '../src/utils/packageForm.js';
import { packageTotals } from '../src/utils/packageStats.js';
import {
  TICKET_TYPE_OPTIONS,
  SHIELD_OPTIONS,
  buildRosterFilterQuery,
  filtersFromSearch,
} from '../src/utils/roster.js';

const read = (path) => fs.readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const toNum = (v) => Number(String(v).replace(/,/g, '')) || 0;
const row = (companions, shield, price, extra = {}) => ({ id: `${companions}-${shield}`, companions: String(companions), shield, price, ...extra });

test('a package is named by its companions and its shield', () => {
  assert.equal(shieldLabel(true), 'مع درع');
  assert.equal(shieldLabel(false), 'بدون درع');
  assert.equal(shieldLabel(undefined), '');
  assert.equal(packageLabel(2, true), 'خريج + مرافقان · مع درع');
  assert.equal(packageLabel(0, false), 'خريج فقط · بدون درع');
  assert.equal(packageLabel(3, undefined), 'خريج + 3 مرافقين');
  assert.equal(studentPackageTitle(2, true), 'خريج + مرافقان + درع');
  assert.equal(studentPackageTitle(2, false), 'خريج + مرافقان');
  assert.equal(studentPackageTitle(0, true), 'خريج + درع');
  assert.equal(studentPackageTitle(0, false), 'خريج');
  assert.notEqual(packageKey(2, true), packageKey(2, false));
});

test('the ceremony form sends the shield and accepts the six packages', () => {
  const list = [
    row(0, false, '100'), row(1, false, '125'), row(2, false, '150'),
    row(0, true, '150'), row(2, true, '200'), row(3, true, '250'),
  ];
  const { errors, payload } = buildPackagesPayload(list, toNum);
  assert.deepEqual(errors, []);
  assert.deepEqual(payload[0], { companions_count: 0, has_shield: false, price: 100 });
  assert.equal(payload.length, 6);
});

test('the same companions with the same shield twice, an empty count or more than 10 are refused', () => {
  assert.match(buildPackagesPayload([row(2, true, '1'), row(2, true, '2')], toNum).errors.join(), /مكرّرة/);
  assert.match(buildPackagesPayload([row('', false, '1')], toNum).errors.join(), /بين 0 و 10/);
  assert.match(buildPackagesPayload([row(11, false, '1')], toNum).errors.join(), /بين 0 و 10/);
  assert.match(buildPackagesPayload([row(2, false, '-5')], toNum).errors.join(), /سالبة/);
});

test('a saved package is sent back with the price the server gave', () => {
  const saved = row(2, true, '200', { saved: true, savedPrice: '200.50' });
  assert.equal(buildPackagesPayload([saved], toNum, { locked: true }).payload[0].price, '200.50');
  // before registration starts the field is editable, so what is typed wins
  assert.equal(buildPackagesPayload([saved], toNum).payload[0].price, 200);
});

test('a new package row starts on a free number of the same shield choice', () => {
  assert.equal(nextCompanions([row(2, true, '1'), row(3, true, '1')]), '2');
  assert.equal(nextCompanions([row(2, false, '1'), row(3, false, '1')]), '4');
});

test('the statistics add up shield and companions for each state', () => {
  const totals = packageTotals([
    { companions_count: 0, has_shield: false, tickets: 4, processing: 1, unpaid: 0 },
    { companions_count: 2, has_shield: true, tickets: 3, processing: 0, unpaid: 2 },
    { companions_count: 3, has_shield: true, tickets: 1, processing: 5, unpaid: 0 },
  ]);
  const by = Object.fromEntries(totals.map((t) => [t.key, [t.tickets, t.processing, t.unpaid]]));
  assert.deepEqual(by.withShield, [4, 5, 2]);
  assert.deepEqual(by.withoutShield, [4, 1, 0]);
  assert.deepEqual(by.withCompanions, [4, 5, 2]);
  assert.deepEqual(by.withoutCompanions, [4, 1, 0]);
  assert.deepEqual(by.companions, [9, 15, 4]); // people, not tickets
  assert.deepEqual(by.all, [8, 6, 2]);
});

test('the roster filters by shield and by every number of companions', () => {
  assert.deepEqual(TICKET_TYPE_OPTIONS.map((o) => o.value), ['none', 'one', 'two', 'three']);
  assert.deepEqual(SHIELD_OPTIONS.map((o) => o.value), ['with', 'without']);
  assert.equal(buildRosterFilterQuery({ shield: 'without' }).shield, 'without');
  assert.equal(filtersFromSearch('?shield=with').shield, 'with');
});

test('every screen that names a package shows the shield', () => {
  for (const file of [
    'pages/student/SelectTicket.jsx', 'pages/student/ShamCashPayment.jsx', 'pages/student/OrderStatus.jsx',
    'pages/student/MyTicket.jsx', 'pages/admin/AdminPaymentRequests.jsx',
    'pages/admin/roster/RosterTable.jsx', 'pages/admin/roster/RosterDrawer.jsx',
  ]) {
    assert.match(read(file), /packageLabel|studentPackageTitle/, file);
  }
  const select = read('pages/student/SelectTicket.jsx');
  assert.ok(select.includes('has_shield') && select.includes('لا تشمل الدرع') && select.includes('روب التخرج'));
});
