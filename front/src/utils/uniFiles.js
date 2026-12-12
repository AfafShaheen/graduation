/* ملفات البيانات: تجميعها تحت الحفلات والبحث فيها — دوال نقية بلا React */

export const UNLINKED_NAME = 'غير مربوطة بحفل';

// The same letters a person mixes up on a keyboard are one letter to the search.
const unify = (text) =>
  String(text || '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .trim();

export const studentsCount = (file) =>
  (file.colleges || []).reduce((sum, college) => sum + (college.rows || 0), 0);

/** The files under their ceremonies (in the ceremonies' order), the unlinked ones last. */
export function groupByEvent(files, events, query = '') {
  const term = unify(query);
  const names = new Map(events.map((ev) => [String(ev.id), ev.name]));
  const order = events.map((ev) => String(ev.id));
  const groups = new Map();

  for (const file of files) {
    const key = file.event_id == null ? '' : String(file.event_id);
    const name = key ? names.get(key) || file.event_name || `حفل #${key}` : UNLINKED_NAME;
    const haystack = [name, file.original_name, ...(file.colleges || []).map((c) => c.name)];
    if (term && !haystack.some((text) => unify(text).includes(term))) continue;
    if (!groups.has(key)) {
      groups.set(key, { eventId: key ? file.event_id : null, name, files: [], students: 0 });
    }
    const group = groups.get(key);
    group.files.push(file);
    group.students += studentsCount(file);
  }

  const position = (group) => {
    if (group.eventId == null) return Number.MAX_SAFE_INTEGER;
    const index = order.indexOf(String(group.eventId));
    return index === -1 ? order.length : index;
  };
  return [...groups.values()].sort((a, b) => position(a) - position(b));
}

/** One line saying what became of an uploaded (or linked) file. */
export function outcomeOf(res) {
  const errors = Array.isArray(res?.errors) ? res.errors : [];
  if (errors.length > 0) return { ok: false, text: `لم يُستورد: ${errors.length} خطأ`, errors };
  const imp = res?.import;
  if (!imp) return { ok: true, text: 'رُفع دون ربط بحفل', errors };
  const added = imp.added ?? 0;
  const updated = imp.updated ?? 0;
  const total = imp.total ?? 0;
  const registered = imp.skipped_registered ?? 0;
  let text = added + updated === 0
    ? `لم يُضَف ولم يُحدَّث أي سجل من أصل ${total}`
    : `أُضيف ${added}، حُدّث ${updated} من أصل ${total}`;
  if (registered > 0) text += `، ولم يُعدَّل ${registered} لأن أصحابها سجّلوا بالفعل`;
  return { ok: true, text, errors };
}
