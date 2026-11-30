// A key sentence for each point of the guides: a few words that say what is asked, shown in bold above the
// full text. The full text is never shortened or removed; it stays under its key sentence, word for word.
// Short points need no key (the point itself is the sentence), so they are simply absent here.
import { PAYMENT_NOTE_TEXT } from './graduateTexts.js';
import { BEFORE_YOU_START_TEXT } from './fieldHints.js';

export const GUIDE_KEYS = {
  // before
  'الخريجون المسجّلون في سجلات الجامعة لهذا الفوج فقط.': 'لخريجي هذا الفوج فقط',
  'يجب أن تكون كليتك مشمولة بالحفل وأن تكون فترة التسجيل مفتوحة.': 'كليتك مشمولة والتسجيل مفتوح',
  [BEFORE_YOU_START_TEXT]: 'جهّز قبل أن تبدأ',
  'لكل خريج حساب واحد وتذكرة واحدة.': 'حساب واحد لكل خريج',
  'لا تسجّل لصديقك ببريدك، ولا تعطِ بياناتك لأحد.': 'لا تسجّل عن غيرك',
  // package
  'اختر باقة واحدة حسب عدد المرافقين والدرع، ولكل باقة سعرها.': 'باقة واحدة حسب المرافقين والدرع',
  'يحصل كل شخص (أنت ومرافقوك) على رمز QR خاص به.': 'رمز QR لكل شخص',
  'يمكنك تغيير الباقة طالما لم ترسل بيانات الدفع بعد.': 'التغيير ممكن قبل إرسال الدفع',
  // payment
  'امسح رمز QR أو انسخ رقم حساب شام كاش من صفحة الدفع.': 'امسح الرمز أو انسخ رقم الحساب',
  'اكتب المبلغ المطلوب كما يظهر في الصفحة.': 'اكتب المبلغ كما يظهر',
  [PAYMENT_NOTE_TEXT]: 'اكتب الملاحظة: اسمك ورقمك الجامعي',
  'عُد إلى الصفحة وأدخل: رقم العملية، والمبلغ المحوّل، واسم المرسل كما يظهر في إشعار التحويل.': 'أدخل بيانات التحويل في الصفحة',
};

export const guideKeyOf = (text) => GUIDE_KEYS[text] || null;

// How many points a guide has, and how long it takes to read (about 200 words a minute, at least one)
export function guideReading(phaseConfig) {
  const texts = [];
  for (const section of phaseConfig.sections || []) {
    texts.push(...(section.bullets || []), ...(section.steps || []));
  }
  if (phaseConfig.warning?.text) texts.push(phaseConfig.warning.text);
  const words = texts.join(' ').split(/\s+/).filter(Boolean).length;
  return { cards: texts.length, minutes: Math.max(1, Math.ceil(words / 200)) };
}
