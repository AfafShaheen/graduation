// The package rows of the ceremony form (same rules as the API: 0..10 companions, and a number of
// companions may appear once with the shield and once without).

export function buildPackagesPayload(list, priceToNum, { locked = false } = {}) {
  const errors = [];
  const seen = new Set();
  if (list.length === 0) errors.push('لازم تضيف باقة واحدة على الأقل.');
  list.forEach((p, index) => {
    const count = String(p.companions).trim() === '' ? NaN : Number(p.companions);
    if (!Number.isInteger(count) || count < 0 || count > 10) {
      errors.push(`الباقة ${index + 1}: عدد المرافقين لازم يكون بين 0 و 10.`);
    } else {
      const key = `${count}-${Boolean(p.shield)}`;
      if (seen.has(key)) errors.push(`الباقة ${index + 1}: مكرّرة (نفس عدد المرافقين ونفس خيار الدرع).`);
      seen.add(key);
    }
    if (priceToNum(p.price) < 0) errors.push(`الباقة ${index + 1}: السعر ما بيقبل قيمة سالبة.`);
  });
  return {
    errors,
    payload: list.map((p) => ({
      companions_count: Number(p.companions),
      has_shield: Boolean(p.shield),
      // a locked package goes back exactly as the server sent it, so it never counts as "changed"
      price: locked && p.saved ? p.savedPrice : priceToNum(p.price),
    })),
  };
}

// a new row (without the shield) starts on a number no other such row uses: 2 and up, then 0 and 1
export function nextCompanions(list) {
  const used = new Set(list.filter((p) => !p.shield).map((p) => Number(p.companions)));
  return String([2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 1].find((n) => !used.has(n)) ?? 2);
}
