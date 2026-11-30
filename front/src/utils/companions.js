/* اسم باقة التذكرة حسب عدد المرافقين (الباقات صارت ديناميكية لكل حفل). */
export function companionsLabel(n) {
  const count = Number(n);
  if (!Number.isFinite(count) || count < 0) return '—';
  if (count === 0) return 'خريج فقط';
  if (count === 1) return 'خريج + مرافق واحد';
  if (count === 2) return 'خريج + مرافقان';
  if (count <= 10) return `خريج + ${count} مرافقين`;
  return `خريج + ${count} مرافقاً`;
}

/* الدرع: '' عندما لا يرسل الخادم القيمة */
export function shieldLabel(hasShield) {
  if (typeof hasShield !== 'boolean') return '';
  return hasShield ? 'مع درع' : 'بدون درع';
}

/* اسم الباقة في صفحات الإدارة */
export function packageLabel(companions, hasShield) {
  const shield = shieldLabel(hasShield);
  return shield ? `${companionsLabel(companions)} · ${shield}` : companionsLabel(companions);
}

/* اسم الباقة كما يراه الطالب: «خريج + مرافقان + درع» */
export function studentPackageTitle(companions, hasShield) {
  const base = Number(companions) === 0 ? 'خريج' : companionsLabel(companions);
  return hasShield === true ? `${base} + درع` : base;
}

/* مفتاح الباقة داخل الحفل: العدد وحده لم يعد كافياً */
export const packageKey = (companions, hasShield) => `${Number(companions)}-${hasShield ? 'shield' : 'plain'}`;
