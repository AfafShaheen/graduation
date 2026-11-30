// Adds the per-package rows of the statistics up by shield and by companions, for each ticket state.
// "companions" counts people; every other line counts tickets.
const LINES = [
  { key: 'withShield', label: 'مع درع', pick: (p) => (p.has_shield ? 1 : 0) },
  { key: 'withoutShield', label: 'بدون درع', pick: (p) => (p.has_shield ? 0 : 1) },
  { key: 'withCompanions', label: 'تذاكر مع مرافقين', pick: (p) => (p.companions_count > 0 ? 1 : 0) },
  { key: 'withoutCompanions', label: 'تذاكر بدون مرافقين', pick: (p) => (p.companions_count > 0 ? 0 : 1) },
  { key: 'companions', label: 'عدد المرافقين', pick: (p) => p.companions_count },
  { key: 'all', label: 'مجموع التذاكر', pick: () => 1 },
];

export const PACKAGE_STATES = [
  { key: 'tickets', label: 'مؤكدة' },
  { key: 'processing', label: 'قيد المراجعة' },
  { key: 'unpaid', label: 'لم تدفع' },
];

export function packageTotals(packages = []) {
  return LINES.map(({ key, label, pick }) => {
    const line = { key, label };
    PACKAGE_STATES.forEach((state) => {
      line[state.key] = packages.reduce((sum, p) => sum + pick(p) * (p[state.key] || 0), 0);
    });
    return line;
  });
}
