import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { groupByEvent, studentsCount, outcomeOf } from '../src/utils/uniFiles.js';

const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf-8');

const events = [{ id: 1, name: 'حفل الهندسة' }, { id: 2, name: 'حفل الطبية' }];
const file = (id, eventId, name, colleges = []) => ({
  id, event_id: eventId, original_name: name, colleges,
});
const files = [
  file(10, 2, 'طب.xlsx', [{ name: 'كلية الطب', rows: 5 }]),
  file(11, 1, 'مدني.xlsx', [{ name: 'الهندسة المدنية', rows: 3 }, { name: 'العمارة', rows: 2 }]),
  file(12, null, 'جديد.xlsx'),
  file(13, 1, 'معلوماتية.xlsx', [{ name: 'المعلوماتية', rows: 7 }]),
];

test('files sit under their ceremony, the unlinked ones in their own group', () => {
  const groups = groupByEvent(files, events, '');
  assert.deepEqual(groups.map((g) => g.name), ['حفل الهندسة', 'حفل الطبية', 'غير مربوطة بحفل']);
  assert.deepEqual(groups[0].files.map((f) => f.id), [11, 13]);
  assert.equal(groups[0].students, 12);
  assert.equal(groups[2].eventId, null);
});

test('one search over the file names, the colleges and the ceremonies', () => {
  const ids = (q) => groupByEvent(files, events, q).flatMap((g) => g.files.map((f) => f.id));
  assert.deepEqual(ids('معلوماتيه'), [13], 'the spelling variants are one letter');
  assert.deepEqual(ids('العمارة'), [11]);
  assert.deepEqual(ids('الطبيه'), [10]);
  assert.deepEqual(ids('لا شيء'), []);
});

test('a file counts the students it holds now, and an upload says what happened', () => {
  assert.equal(studentsCount(files[1]), 5);
  assert.equal(outcomeOf({ import: { added: 3, updated: 1, total: 4 }, errors: [] }).text, 'أُضيف 3، حُدّث 1 من أصل 4');
  assert.equal(outcomeOf({ errors: [{}, {}] }).ok, false);
  assert.equal(outcomeOf({ errors: [], import: null }).text, 'رُفع دون ربط بحفل');
});

test('the page takes many files at once and adds a student with a way back', () => {
  const page = read('pages/admin/AdminUniversityFiles.jsx');
  assert.ok(page.includes('multiple') && page.includes('for (const file of picked)'));
  assert.ok(page.includes('groupByEvent(files, events, query)') && page.includes('aria-expanded'));
  assert.ok(page.includes('<AddStudentForm') && page.includes('deleteUniversityRecord(added.record_id)'));
  const form = read('pages/admin/AddStudentForm.jsx');
  assert.ok(form.includes('addUniversityStudent(file.id') && form.includes('إضافة وإدخال التالي'));
});
