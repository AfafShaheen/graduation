import React, { useState, useEffect } from 'react';
import '../../style/AdminAddCeremony.css';
import { ceremonyFieldErrors, cleanCeremonyName } from '../../utils/ceremonyChecks';
import { normalizeLocal, windowErrors, toServerDateTime } from '../../utils/ceremonyWindow.js';
import AdminSidebar from '../../components/AdminSidebar';
import { createAdminEvent, updateAdminEvent } from './hooks/useAdminEvents.js';
import { ApiError, listColleges, listUniversityFiles, linkUniversityFile, adminBlob, downloadBlob } from '../../api/admin.js';
import useFormDraft from '../../hooks/useFormDraft';
import { buildPackagesPayload, nextCompanions } from '../../utils/packageForm';
import { studentPackageTitle } from '../../utils/companions';
import CollegeCatalogField from '../../components/CollegeCatalogField';
import { BATCH_BADGE } from '../../config/brand';
import { cleanServerMessage } from '../../utils/cleanServerMessage.js';
import UploadErrorsTable from '../../components/UploadErrorsTable';

/* مفاتيح مسودة نموذج الحفل الجديد (localStorage) */
const CEREMONY_DRAFT_KEYS = [
  'name',
  'date',
  'start',
  'end',
  'whatsapp',
  'packages',
  'collegeIds',
].map((k) => `adm.cer.${k}`);

function clearCeremonyDrafts() {
  try {
    CEREMONY_DRAFT_KEYS.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    /* التخزين غير متاح، نتجاهل */
  }
}

/* الباقات: كل بند = { id, companions (عدد المرافقين), shield (مع درع), price (السعر كنص), saved } */
const newPackageId = () => `pkg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const makePackage = (companions = '2', price = '') => ({
  id: newPackageId(),
  companions,
  shield: false,
  price,
});

/* باقة بديلة ثابتة: بتضمن وجود بطاقة واحدة على الأقل حتى لو المسودة فاضية */
// Server error keys that have a spot next to a form field (see errFor below).
const FIELD_ERROR_KEYS = new Set([
  'name', 'event_date', 'event_time', 'registration_start', 'registration_end',
  'college_names', 'colleges', 'whatsapp_group_link', 'packages', 'companions_count', 'price',
]);

const FALLBACK_PACKAGE = { id: 'pkg-fallback', companions: '2', shield: false, price: '' };

/* مقارنة مجموعتَي معرّفات بغض النظر عن الترتيب */
const sameIdSet = (a, b) => {
  const left = Array.isArray(a) ? a : [];
  const right = Array.isArray(b) ? b : [];
  if (left.length !== right.length) return false;
  return left.every((id) => right.includes(id));
};

/* تحويل الباقات القادمة من الخادم (أو من المسودة) إلى الشكل المحلي */
const toLocalPackages = (list) => {
  const source = Array.isArray(list) ? list : [];
  const items = source
    .filter((p) => p && typeof p === 'object')
    .map((p) => ({
      id: p.id || newPackageId(),
      companions: String(p.companions ?? p.companions_count ?? ''),
      shield: Boolean(p.shield ?? p.has_shield),
      saved: Boolean(p.saved),
      savedPrice: p.savedPrice,
      price: p.price != null && p.price !== '' ? String(p.price) : '',
    }));
  return items.length ? items : [makePackage()];
};

export default function AdminAddCeremony({
  adminName = 'مسؤول الاتحاد',
  adminRole = 'الاتحاد الوطني لطلبة سورية',
  ceremony = null,
  eventId = null,
  registrationStarted = false,
  onCancel,
  onSubmitSuccess,
  onNavigate,
  onLogout,
}) {
  const isEdit = !!ceremony;
  // الحفل الجديد يحفظ مسودة في localStorage؛ التعديل لا يحفظ مسودة.
  const draftKey = (name) => (isEdit ? null : `adm.cer.${name}`);

  const [ceremonyName, setCeremonyName] = useFormDraft(
    draftKey('name'),
    ceremony?.ceremonyName || '',
    { storage: 'local' },
  );
  const [ceremonyDate, setCeremonyDate] = useFormDraft(
    draftKey('date'),
    ceremony?.ceremonyDate || '',
    { storage: 'local' },
  );
  const [startDate, setStartDate] = useFormDraft(
    draftKey('start'),
    ceremony?.startDate || '',
    { storage: 'local' },
  );
  const [endDate, setEndDate] = useFormDraft(
    draftKey('end'),
    ceremony?.endDate || '',
    { storage: 'local' },
  );
  const [whatsappLink, setWhatsappLink] = useFormDraft(
    draftKey('whatsapp'),
    ceremony?.whatsappLink || '',
    { storage: 'local' },
  );
  const [packages, setPackages] = useFormDraft(
    draftKey('packages'),
    toLocalPackages(ceremony?.packages),
    { storage: 'local' },
  );

  // قائمة الباقات المعروضة (دايماً فيها بند واحد على الأقل)
  const packageList =
    Array.isArray(packages) && packages.length > 0 ? packages : [FALLBACK_PACKAGE];
  const [fieldErrors, setFieldErrors] = useState({});
  const [navOpen, setNavOpen] = useState(false); // القائمة الجانبية على الشاشات الصغيرة

  // ملفات بيانات الخريجين المرفوعة سابقاً (لربط أحدها بالحفل)
  const [dataFiles, setDataFiles] = useState([]);
  const [filesLoading, setFilesLoading] = useState(true);
  const [filesError, setFilesError] = useState('');
  const [selectedFileIds, setSelectedFileIds] = useState([]); // several files may feed one ceremony
  const [fileQuery, setFileQuery] = useState(''); // narrows the drop-down when there are many files
  const [linkBusy, setLinkBusy] = useState(false);
  const [fileResults, setFileResults] = useState({}); // id -> { state: 'ok' | 'failed', text, errors }
  const [createdEventId, setCreatedEventId] = useState(null); // set when the ceremony exists but a file failed

  // تصدير الأسماء المسجّلة إلى Excel
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState('');

  // تحميل قائمة ملفات بيانات الخريجين
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await listUniversityFiles();
        const items = Array.isArray(res) ? res : res?.items || [];
        if (!alive) return;
        setDataFiles(items);
        // في وضع التعديل: preselect الملف المرتبط بهذا الحفل
        if (isEdit && eventId != null) {
          setSelectedFileIds(
            items.filter((f) => String(f.event_id) === String(eventId)).map((f) => String(f.id)),
          );
        }
      } catch {
        if (alive) setFilesError('تعذّر تحميل ملفات بيانات الخريجين.');
      } finally {
        if (alive) setFilesLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [isEdit, eventId]);

  // كتالوج الكليات المركزي (يُحمّل مرة واحدة عند فتح النموذج)
  const [catalogColleges, setCatalogColleges] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await listColleges();
        const items = Array.isArray(data) ? data : data?.items || [];
        if (alive) setCatalogColleges(items.filter((c) => c && c.id != null));
      } catch {
        if (alive) setCatalogColleges([]);
      } finally {
        if (alive) setCatalogLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const [selectedCollegeIds, setSelectedCollegeIds] = useFormDraft(
    draftKey('collegeIds'),
    isEdit ? ceremony?.collegeIds || [] : [],
    { storage: 'local' },
  );
  const [collegeError, setCollegeError] = useState('');

  // إغلاق القائمة بزر Escape
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && setNavOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleCollegeToggle = (id) => {
    setCollegeError('');
    setSelectedCollegeIds((prev) => {
      const list = Array.isArray(prev) ? prev : [];
      return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    });
  };

  const handleCollegeRemove = (id) => {
    setCollegeError('');
    setSelectedCollegeIds((prev) => {
      const list = Array.isArray(prev) ? prev : [];
      return list.filter((x) => x !== id);
    });
  };

  // أسماء الكليات المختارة (للموجودين في الكتالوج)
  const selectedCollegeNames = () => {
    const ids = Array.isArray(selectedCollegeIds) ? selectedCollegeIds : [];
    return catalogColleges.filter((c) => ids.includes(c.id)).map((c) => c.name);
  };

  // مسح المسودة المحفوظة والرجوع إلى نموذج فارغ (لإنشاء حفل جديد فقط)
  const handleClearDraft = () => {
    if (!window.confirm('هل تريد مسح المسودة الحالية والبدء بحفل جديد فارغ؟')) return;
    clearCeremonyDrafts();
    setCeremonyName('');
    setCeremonyDate('');
    setStartDate('');
    setEndDate('');
    setWhatsappLink('');
    setPackages([makePackage()]);
    setSelectedCollegeIds([]);
    setFieldErrors({});
    setSubmitError('');
  };

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const priceToNum = (v) => {
    if (v == null) return 0;
    const s = String(v)
      .replace(/,/g, '')
      .replace(/[\u0660-\u0669]/g, (d) => String.fromCharCode(48 + (d.charCodeAt(0) - 0x0660)));
    const n = parseFloat(s);
    return isNaN(n) ? 0 : n;
  };

  const errFor = (key) => fieldErrors[key];

  // the registration window is checked while he types, not only when he saves
  const startLocal = normalizeLocal(startDate, '00:00');
  const endLocal = normalizeLocal(endDate, '23:59');
  const windowIssues = windowErrors({ ceremony: ceremonyDate, start: startLocal, end: endLocal });
  const dateErr = (key) => windowIssues[key] || errFor(key);

  // بعد بدء التسجيل تُقفل الباقات المحفوظة، وتبقى إضافة باقة جديدة ممكنة (نفس قيد الخادم FR-16)
  const packagesLocked = isEdit && registrationStarted;
  const rowLocked = (pkg) => packagesLocked && Boolean(pkg.saved);

  const addPackage = () => {
    setPackages((prev) => {
      const list = Array.isArray(prev) && prev.length > 0 ? prev : [FALLBACK_PACKAGE];
      return [...list, makePackage(nextCompanions(list))];
    });
  };

  const removePackage = (id) => {
    setPackages((prev) => {
      const list = Array.isArray(prev) ? prev : [];
      if (list.length <= 1) return list;
      return list.filter((p) => p.id !== id);
    });
  };

  const updatePackage = (id, key, value) => {
    setPackages((prev) => {
      const list = Array.isArray(prev) && prev.length > 0 ? prev : [FALLBACK_PACKAGE];
      return list.map((p) => (p.id === id ? { ...p, [key]: value } : p));
    });
  };

  // التحقق من الباقات قبل الإرسال (نفس قيود الخادم)
  const packagesPayload = () => buildPackagesPayload(packageList, priceToNum, { locked: packagesLocked });

  // ربط ملف بيانات خريجين بالحفل: الملف ممكن يكون مرتبط بحفل تاني، فبنأكد قبل النقل
  const confirmReassign = (file) => {
    if (!file || file.event_id == null) return true;
    if (isEdit && String(file.event_id) === String(eventId)) return true;
    return window.confirm(
      `الملف «${file.original_name}» مرتبط حالياً بحفل آخر. ربطه بهذا الحفل سينقل بيانات الخريجين ويلغي ارتباطه بالحفل السابق.\nهل تريد المتابعة؟`,
    );
  };

  const setResult = (fileId, result) =>
    setFileResults((prev) => ({ ...prev, [String(fileId)]: result }));

  // Links ONE file to the ceremony and imports it. Each file has its own result, so a failure of one
  // never hides the others.
  const linkSelectedFile = async (fileId, targetEventId, { skipConfirm = false } = {}) => {
    const file = dataFiles.find((f) => String(f.id) === String(fileId));
    if (!file || targetEventId == null) return false;
    if (!skipConfirm && !confirmReassign(file)) return false;

    setLinkBusy(true);
    setFilesError('');
    setResult(fileId, { state: 'busy', text: 'جارٍ الاستيراد...', errors: [] });
    try {
      const res = await linkUniversityFile(Number(fileId), Number(targetEventId));
      const errors = Array.isArray(res?.errors) ? res.errors : [];
      setDataFiles((prev) =>
        prev.map((f) =>
          String(f.id) === String(fileId)
            ? { ...f, event_id: Number(targetEventId), status: errors.length ? 'failed' : 'imported' }
            : f,
        ),
      );
      if (errors.length > 0) {
        setResult(fileId, { state: 'failed', text: `لم يُستورد: ${errors.length} خطأ في الملف`, errors });
        return false;
      }
      const imp = res?.import;
      const text = imp
        ? `أُضيف ${imp.added ?? 0}، حُدّث ${imp.updated ?? 0}، تُجوهل ${imp.skipped ?? 0} من أصل ${imp.total ?? 0}${
            imp.skipped_registered ? ` · لم يُعدَّل ${imp.skipped_registered} (سجّلوا بالفعل)` : ''
          }`
        : 'تم ربط الملف بالحفل.';
      setResult(fileId, { state: 'ok', text, errors: [] });
      return true;
    } catch (err) {
      const msg =
        err instanceof ApiError && err.status >= 500
          ? `حدث خطأ في الخادم (${err.status}). أرسل وقت المحاولة للدعم. ${new Date().toISOString()}`
          : err instanceof ApiError && err.message
          ? err.message
          : 'تعذّر ربط الملف بالحفل.';
      setResult(fileId, { state: 'failed', text: msg, errors: [] });
      return false;
    } finally {
      setLinkBusy(false);
    }
  };

  // A file is ticked or unticked. New ceremony: it is remembered and linked after the ceremony is saved.
  // Existing ceremony: a ticked file is linked at once (a file linked here already cannot be unticked).
  const handleFileToggle = async (fileId, checked) => {
    const id = String(fileId);
    if (!checked) {
      setSelectedFileIds((prev) => prev.filter((x) => x !== id));
      setFileResults((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    const file = dataFiles.find((f) => String(f.id) === id);
    if (!file) return;
    if (isEdit && eventId != null) {
      const ok = await linkSelectedFile(id, eventId);
      if (ok) setSelectedFileIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      return;
    }
    if (file.event_id != null && !confirmReassign(file)) return;
    setSelectedFileIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  // تصدير الأسماء المسجّلة على الموقع إلى Excel
  const handleExportExcel = async () => {
    setExportError('');
    setExportBusy(true);
    try {
      const query = isEdit && eventId != null ? { event_id: eventId } : {};
      const { blob, filename } = await adminBlob('/api/admin/export', query);
      downloadBlob(blob, filename);
    } catch (err) {
      setExportError(err instanceof ApiError ? err.message : 'تعذّر تصدير الملف، حاول لاحقاً.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (createdEventId != null) return; // already created: only its files need attention
    setSubmitError('');
    setFieldErrors({});
    setCollegeError('');

    if (catalogLoading) {
      setSubmitError('جارٍ تحميل قائمة الكليات، حاول بعد لحظات.');
      return;
    }

    const formErrors = ceremonyFieldErrors({ name: ceremonyName, whatsappLink });
    if (Object.keys(formErrors).length > 0) {
      setFieldErrors(formErrors);
      setSubmitError('يرجى تصحيح الحقول المميّزة بالأحمر ثم إعادة المحاولة.');
      return;
    }

    const collegeNames = selectedCollegeNames();
    if (collegeNames.length === 0) {
      setSubmitError('اختر كلية واحدة على الأقل لهذا الحفل');
      return;
    }

    const collegesChanged =
      isEdit && !sameIdSet(selectedCollegeIds, ceremony?.collegeIds || []);

    const { errors: pkgErrors, payload: pkgPayload } = packagesPayload();
    if (pkgErrors.length > 0) {
      setSubmitError(pkgErrors.join(' '));
      return;
    }

    const eventTime = ceremonyDate && ceremonyDate.length >= 16
      ? `${ceremonyDate.slice(11, 16)}:00`
      : null;

    const dateIssue = windowIssues.registration_end || windowIssues.registration_start;
    if (dateIssue) {
      setSubmitError(dateIssue);
      return;
    }

    const base = {
      name: cleanCeremonyName(ceremonyName),
      event_date: ceremonyDate ? ceremonyDate.slice(0, 10) : ceremonyDate,
      event_time: eventTime,
      seat_prefix: null,
      registration_start: toServerDateTime(startLocal),
      registration_end: toServerDateTime(endLocal),
      whatsapp_group_link: whatsappLink.trim(),
    };

    try {
      setSubmitting(true);
      let result;
      if (isEdit) {
        const payload = { ...base };
        // بعد بدء التسجيل نرسل الباقات فقط عند وجود باقة جديدة (الخادم يقبل الإضافة فقط)
        if (!packagesLocked || packageList.some((p) => !p.saved)) payload.packages = pkgPayload;
        // نرسل الكليات فقط إذا تغيّرت القائمة، حتى ما نلمسها بطلب لا يخصها
        if (collegesChanged) payload.college_names = collegeNames;
        result = await updateAdminEvent(eventId, payload);
      } else {
        result = await createAdminEvent({
          ...base,
          packages: pkgPayload,
          college_names: collegeNames,
        });
      }

      const id = eventId ?? result?.id ?? result?.event_id;

      // ربط ملف بيانات الخريجين بالحفل الجديد (بعد إنشاء الحفل وحصوله على رقم)
      let failedFiles = 0;
      if (!isEdit && id != null) {
        for (const fileId of selectedFileIds) {
          const ok = await linkSelectedFile(fileId, id, { skipConfirm: true });
          if (!ok) failedFiles += 1;
        }
      }
      if (failedFiles > 0) {
        // the ceremony exists: stay here so the errors of each file can be read, and never save it twice
        setCreatedEventId(id);
        clearCeremonyDrafts();
        return;
      }

      clearCeremonyDrafts();
      if (onSubmitSuccess) {
        onSubmitSuccess(result);
      } else {
        alert(isEdit ? 'تم حفظ التعديلات بنجاح!' : 'تم حفظ ونشر الحفل الجديد بنجاح!');
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 422 && err.fieldErrors) {
        const cleaned = {};
        for (const [k, v] of Object.entries(err.fieldErrors)) cleaned[k] = cleanServerMessage(v);
        setFieldErrors(cleaned);
        // Errors about the form as a whole (loc "body", e.g. end date before
        // start date) belong to no field, so the reason goes in the banner.
        const general = Object.entries(cleaned)
          .filter(([k]) => !FIELD_ERROR_KEYS.has(k))
          .map(([, v]) => v)
          .filter(Boolean);
        setSubmitError(
          general.length
            ? general.join(' ')
            : err.message || 'يرجى تصحيح الحقول المميّزة بالأحمر ثم إعادة المحاولة.',
        );
      } else if (collegesChanged && err instanceof ApiError && err.status === 409) {
        setCollegeError(err.message || 'تعذّر تعديل كليات الحفل.');
      } else {
        setSubmitError(
          err instanceof ApiError && err.status >= 500
            ? `حدث خطأ في الخادم (${err.status}). أرسل وقت المحاولة للدعم. ${new Date().toISOString()}`
            : err instanceof ApiError && err.message
            ? err.message
            : 'حدث خطأ غير متوقع.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  // the files already chosen (or showing a result), and the ones still offered in the drop-down
  const fileMeta = (f) => {
    const colleges = (f.colleges || []).map((c) => c.name).filter(Boolean).join('، ');
    const linkedHere = isEdit && String(f.event_id) === String(eventId);
    const elsewhere = f.event_id != null && !linkedHere;
    return `${f.rows_total} صف${colleges ? ` · ${colleges}` : ''}${
      linkedHere ? ' · مرتبط بهذا الحفل' : elsewhere ? ' · مرتبط بحفل آخر' : ''
    }`;
  };
  const chosenFiles = dataFiles.filter(
    (f) => selectedFileIds.includes(String(f.id)) || fileResults[String(f.id)],
  );
  const chosenIds = new Set(chosenFiles.map((f) => String(f.id)));
  const queryText = fileQuery.trim().toLowerCase();
  const availableFiles = dataFiles.filter(
    (f) =>
      !chosenIds.has(String(f.id)) &&
      (!queryText || String(f.original_name || '').toLowerCase().includes(queryText)),
  );

  return (
    <div className="add-cer-app-container">
      {/* الخط التزييني العلوي */}
      <div className="add-cer-top-accent"></div>

      {/* الشريط الجانبي (كومبوننت مشترك) */}
      <AdminSidebar
        activeId="ceremonies"
        open={navOpen}
        onClose={() => setNavOpen(false)}
        onNavigate={onNavigate}
        onLogout={onLogout}
        adminName={adminName}
        adminRole={adminRole}
      />

      {/* الشريط العلوي */}
      <header className="add-cer-topbar">
        <button
          type="button"
          className="add-cer-menu-btn"
          aria-label="فتح القائمة"
          onClick={() => setNavOpen(true)}
        >
          <span className="add-cer-symbol" style={{ fontSize: '24px' }}>menu</span>
        </button>

        <div className="add-cer-topbar-title">
          <h2>{isEdit ? 'تعديل الحفل' : 'إضافة حفل جديد'}</h2>
          <div className="add-cer-breadcrumb">
            <button type="button" onClick={() => onNavigate && onNavigate('dashboard')}>لوحة الإدارة</button>
            <span className="add-cer-symbol" style={{ fontSize: '14px' }}>chevron_left</span>
            <button type="button" onClick={onCancel}>الحفلات</button>
            <span className="add-cer-symbol" style={{ fontSize: '14px' }}>chevron_left</span>
            <span>{isEdit ? 'تعديل الحفل' : 'إضافة حفل جديد'}</span>
          </div>
        </div>
      </header>

      {/* المحتوى الرئيسي */}
      <main className="add-cer-main-canvas">
        <div className="add-cer-form-card">
          <div className="add-cer-card-header">
            <div className="add-cer-header-main">
              <div className="add-cer-header-icon-wrap">
                <span className="add-cer-symbol fill" style={{ fontSize: '26px' }}>celebration</span>
              </div>
              <div>
                <h3>{isEdit ? 'بيانات حفل التخرج' : 'بيانات حفل التخرج الجديد'}</h3>
                <p>
                  {isEdit
                    ? 'عدّل بيانات الحفل والكليات المرتبطة به، مع مراعاة شروط الإضافة والإزالة.'
                    : 'أدخل بيانات الفوج الجديد بهدوء، وستظهر التذاكر فوراً في المنظومة للطلاب.'}
                </p>
              </div>
            </div>

            <div className="add-cer-header-tags">
              <span className="add-cer-tag-pill">
                <span className="add-cer-tag-dot"></span>
                <span>مسودة غير منشورة</span>
              </span>

              <button
                type="button"
                className="add-cer-export-btn"
                onClick={handleExportExcel}
                disabled={exportBusy}
                title={
                  isEdit
                    ? 'تنزيل أسماء الخريجين المسجّلين في هذا الحفل (Excel)'
                    : 'تنزيل كل الأسماء المسجّلة على الموقع (Excel)'
                }
              >
                <span className="add-cer-symbol" style={{ fontSize: '16px' }}>table_chart</span>
                <span>{exportBusy ? 'جارٍ التصدير...' : 'تصدير Excel'}</span>
              </button>

              {!isEdit && (
                <button type="button" className="add-cer-draft-clear" onClick={handleClearDraft}>
                  <span className="add-cer-symbol" style={{ fontSize: '16px' }}>delete_sweep</span>
                  <span>مسح المسودة</span>
                </button>
              )}
            </div>
          </div>

          <form className="add-cer-form" onSubmit={handleSubmit}>
            {/* اسم الحفل */}
            <div className="add-cer-field-group">
              <label className="add-cer-label" htmlFor="ceremony-name">
                اسم الحفل الرسمي <span className="add-cer-req">*</span>
              </label>
              <div className="add-cer-input-wrap">
                <input
                  id="ceremony-name"
                  type="text"
                  className="add-cer-input with-icon-left"
                  value={ceremonyName}
                  onChange={(e) => setCeremonyName(e.target.value)}
                  placeholder={`مثال: حفل كليات الهندسة — ${BATCH_BADGE}`}
                  required
                />
                <span className="add-cer-symbol add-cer-input-icon left">edit_note</span>
              </div>
              {errFor('name') && (
                <p className="add-cer-file-error" role="alert">{errFor('name')}</p>
              )}
              <p className="add-cer-hint">
                هذا الاسم سيظهر في منتصف التذكرة الإلكترونية وعلى شاشات التحقق عند بوابات المدرج.
              </p>
            </div>

            <div className="add-cer-divider"></div>

            {/* المواعيد */}
            <div className="add-cer-field-group" style={{ gap: '16px' }}>
              <div className="add-cer-section-head">
                <h4 className="add-cer-section-title">
                  <span className="add-cer-symbol">event_note</span>
                  <span>المواعيد والجدول الزمني</span>
                </h4>
                <span className="add-cer-hint">بتوقيت دمشق (GMT+3)</span>
              </div>

              <div className="add-cer-grid-3">
                <div className="add-cer-field-group">
                  <label className="add-cer-label" htmlFor="ceremony-date">
                    تاريخ الحفل وموعده <span className="add-cer-req">*</span>
                  </label>
                  <input
                    id="ceremony-date"
                    type="datetime-local"
                    className="add-cer-input"
                    value={ceremonyDate}
                    onChange={(e) => setCeremonyDate(e.target.value)}
                    required
                  />
                  {errFor('event_date') && (
                    <p className="add-cer-file-error" role="alert">{errFor('event_date')}</p>
                  )}
                  {errFor('event_time') && (
                    <p className="add-cer-file-error" role="alert">{errFor('event_time')}</p>
                  )}
                </div>

                <div className="add-cer-field-group">
                  <label className="add-cer-label" htmlFor="start-date">
                    بداية التسجيل <span className="add-cer-req">*</span>
                  </label>
                  <input
                    id="start-date"
                    type="datetime-local"
                    className="add-cer-input"
                    value={startLocal}
                    onChange={(e) => setStartDate(e.target.value)}
                    aria-invalid={!!dateErr('registration_start')}
                    required
                  />
                  {dateErr('registration_start') && (
                    <p className="add-cer-file-error" role="alert">{dateErr('registration_start')}</p>
                  )}
                </div>

                <div className="add-cer-field-group">
                  <label className="add-cer-label" htmlFor="end-date">
                    نهاية التسجيل <span className="add-cer-req">*</span>
                  </label>
                  <input
                    id="end-date"
                    type="datetime-local"
                    className="add-cer-input"
                    value={endLocal}
                    onChange={(e) => setEndDate(e.target.value)}
                    aria-invalid={!!dateErr('registration_end')}
                    required
                  />
                  {dateErr('registration_end') && (
                    <p className="add-cer-file-error" role="alert">{dateErr('registration_end')}</p>
                  )}
                </div>
              </div>
            </div>

            <div className="add-cer-divider"></div>

            {/* الكليات */}
            <div className="add-cer-field-group" style={{ gap: '14px' }}>
              <div className="add-cer-section-head">
                <h4 className="add-cer-section-title">
                  <span className="add-cer-symbol">account_balance</span>
                  <span>الكليات التابعة لهذا الحفل {!isEdit && <span className="add-cer-req">*</span>}</span>
                </h4>
                <span className="add-cer-hint">
                  {isEdit
                    ? 'أضف كلية جديدة، أو أزل كلية لا يوجد فيها خريجون مسجّلون بهذا الحفل'
                    : 'حدد الكليات المشمولة بهذا الفوج للتوزيع على المدرج'}
                </span>
              </div>

              <CollegeCatalogField
                colleges={catalogColleges}
                selectedIds={selectedCollegeIds}
                onToggle={handleCollegeToggle}
                onRemove={isEdit ? handleCollegeRemove : undefined}
                loading={catalogLoading}
                error={collegeError || errFor('college_names') || errFor('colleges')}
              />
            </div>

            <div className="add-cer-divider"></div>

            {/* واتساب */}
            <div className="add-cer-field-group">
              <label className="add-cer-label" htmlFor="whatsapp-input">
                <span className="add-cer-symbol" style={{ color: '#124d44' }}>chat</span>
                رابط مجموعة واتساب للحفل
              </label>
              <input
                id="whatsapp-input"
                type="url"
                dir="ltr"
                className="add-cer-input ltr"
                value={whatsappLink}
                onChange={(e) => setWhatsappLink(e.target.value)}
                placeholder="https://chat.whatsapp.com/..."
              />
              {errFor('whatsapp_group_link') && (
                <p className="add-cer-file-error" role="alert">{errFor('whatsapp_group_link')}</p>
              )}
              <p className="add-cer-hint with-icon">
                <span className="add-cer-symbol">info</span>
                <span>
                  يصل الرابط تلقائياً إلى الخريج بعد تثبيت الدفع، وننشر فيه مكان الحفل وأي تعليمات طارئة.
                </span>
              </p>
            </div>

            <div className="add-cer-divider"></div>

            {/* التسعير */}
            <div className="add-cer-field-group" style={{ gap: '16px' }}>
              <div className="add-cer-section-head">
                <div>
                  <h4 className="add-cer-section-title">
                    <span className="add-cer-symbol">payments</span>
                    <span>تسعير باقات التذاكر</span>
                  </h4>
                  <p className="add-cer-hint" style={{ marginTop: '2px' }}>
                    حدّد عدد المرافقين وخيار الدرع وسعر كل باقة. كل الباقات تشمل روب التخرج وشهادة الحفل.
                  </p>
                </div>
                <span className="add-cer-currency">العملة: ليرة سورية (ل.س)</span>
              </div>

              <div className="add-cer-pkg-list">
                {packageList.map((pkg, index) => (
                  <div className="add-cer-pkg-card" key={pkg.id}>
                    <div className="add-cer-pkg-head">
                      <div className="add-cer-pkg-title">
                        <span className="add-cer-symbol" style={{ color: '#124d44' }}>confirmation_number</span>
                        <span>{studentPackageTitle(pkg.companions || 0, pkg.shield)}</span>
                      </div>
                      <div className="add-cer-pkg-actions">
                        <span className="add-cer-pkg-badge green">{`باقة ${index + 1}`}</span>
                        {packageList.length > 1 && (
                          <button
                            type="button"
                            className="add-cer-pkg-icon-btn"
                            onClick={() => removePackage(pkg.id)}
                            aria-label="حذف الباقة"
                            title="حذف الباقة"
                            disabled={rowLocked(pkg)}
                          >
                            <span className="add-cer-symbol" style={{ fontSize: '16px' }}>close</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="add-cer-pkg-icon-btn add"
                          onClick={addPackage}
                          aria-label="إضافة باقة"
                          title="إضافة باقة"
                        >
                          <span className="add-cer-symbol" style={{ fontSize: '16px' }}>add</span>
                        </button>
                      </div>
                    </div>

                    <div className="add-cer-pkg-fields">
                      <div className="add-cer-field-group">
                        <label className="add-cer-label" htmlFor={`pkg-companions-${pkg.id}`}>
                          عدد المرافقين
                        </label>
                        <input
                          id={`pkg-companions-${pkg.id}`}
                          type="number"
                          min="0"
                          max="10"
                          step="1"
                          inputMode="numeric"
                          className="add-cer-input add-cer-count-input"
                          value={pkg.companions}
                          onChange={(e) => updatePackage(pkg.id, 'companions', e.target.value)}
                          placeholder="2"
                          disabled={rowLocked(pkg)}
                          required
                        />
                      </div>

                      <div className="add-cer-field-group">
                        <label className="add-cer-label" htmlFor={`pkg-price-${pkg.id}`}>
                          سعر الباقة
                        </label>
                        <div className="add-cer-input-wrap">
                          <input
                            id={`pkg-price-${pkg.id}`}
                            type="text"
                            inputMode="numeric"
                            className="add-cer-input add-cer-price-input"
                            value={pkg.price}
                            onChange={(e) => updatePackage(pkg.id, 'price', e.target.value)}
                            placeholder="مثال: 125,000"
                            disabled={rowLocked(pkg)}
                            required
                          />
                          <span className="add-cer-price-unit">ل.س</span>
                        </div>
                      </div>
                    </div>

                    <div className="add-cer-field-group">
                      <label className="add-cer-label" htmlFor={`pkg-shield-${pkg.id}`}>
                        الدرع
                      </label>
                      <select
                        id={`pkg-shield-${pkg.id}`}
                        className="add-cer-input"
                        value={pkg.shield ? 'with' : 'without'}
                        onChange={(e) => updatePackage(pkg.id, 'shield', e.target.value === 'with')}
                        disabled={rowLocked(pkg)}
                      >
                        <option value="without">بدون درع</option>
                        <option value="with">تشمل الدرع</option>
                      </select>
                    </div>
                    {rowLocked(pkg) && <p className="add-cer-hint">باقة محفوظة: لا تتغيّر بعد بدء التسجيل.</p>}
                  </div>
                ))}
              </div>

              {packagesLocked && (
                <span className="add-cer-warn-pill">
                  <span className="add-cer-symbol">warning</span>
                  <span>بدأ التسجيل: يمكنك إضافة باقات جديدة فقط، والإضافة نهائية بعد الحفظ</span>
                </span>
              )}

              {(errFor('packages') || errFor('companions_count') || errFor('price')) && (
                <p className="add-cer-file-error" role="alert">
                  {errFor('packages') || errFor('companions_count') || errFor('price')}
                </p>
              )}
            </div>

            <div className="add-cer-divider"></div>

            {/* ملف بيانات الخريجين */}
            <div className="add-cer-field-group" style={{ gap: '12px' }}>
              <div className="add-cer-section-head">
                <div>
                  <h4 className="add-cer-section-title">
                    <span className="add-cer-symbol">upload_file</span>
                    <span>ملف بيانات الخريجين</span>
                  </h4>
                  <p className="add-cer-hint" style={{ marginTop: '2px' }}>
                    اختر الملفات التي رفعتها في صفحة «ملفات البيانات» (ملفاً أو أكثر)، وتُستورد أسماء الخريجين منها.
                  </p>
                </div>
              </div>

              {/* chosen files: one row each, with the result of its own import */}
              <div className="add-cer-filelist" role="list" aria-label="الملفات المختارة">
                {filesLoading && <p className="add-cer-hint">جارٍ تحميل الملفات...</p>}
                {!filesLoading && dataFiles.length === 0 && (
                  <p className="add-cer-hint">لا توجد ملفات مرفوعة بعد. ارفع ملفاً من صفحة «ملفات البيانات».</p>
                )}
                {chosenFiles.map((f) => {
                  const id = String(f.id);
                  const linkedHere = isEdit && String(f.event_id) === String(eventId);
                  const result = fileResults[id];
                  return (
                    <div key={f.id} className="add-cer-fileitem" role="listitem">
                      <div className="add-cer-filecheck">
                        <span className="add-cer-filename">{f.original_name}</span>
                        <button
                          type="button"
                          className="add-cer-fileremove"
                          aria-label={`إزالة الملف ${f.original_name}`}
                          disabled={linkBusy || linkedHere || createdEventId != null}
                          onClick={() => handleFileToggle(id, false)}
                        >
                          إزالة
                        </button>
                        <span className="add-cer-filemeta">{fileMeta(f)}</span>
                      </div>
                      {result && (
                        <p className={`add-cer-filestatus ${result.state}`} role={result.state === 'failed' ? 'alert' : 'status'}>
                          {result.text}
                        </p>
                      )}
                      {result?.errors?.length > 0 && (
                        <details className="add-cer-fileerrors">
                          <summary>عرض الأخطاء ({result.errors.length})</summary>
                          <UploadErrorsTable errors={result.errors} count={result.errors.length} />
                        </details>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* the rest of the files sit in a drop-down, so a long list never fills the page */}
              {!filesLoading && dataFiles.length > 0 && createdEventId == null && (
                <div className="add-cer-filepicker">
                  {dataFiles.length > 6 && (
                    <input
                      type="search"
                      className="add-cer-input"
                      placeholder="ابحث باسم الملف"
                      aria-label="ابحث في ملفات البيانات"
                      value={fileQuery}
                      onChange={(e) => setFileQuery(e.target.value)}
                    />
                  )}
                  <select
                    className="add-cer-select"
                    aria-label="إضافة ملف بيانات"
                    value=""
                    disabled={linkBusy || availableFiles.length === 0}
                    onChange={(e) => {
                      if (e.target.value) handleFileToggle(e.target.value, true);
                    }}
                  >
                    <option value="">
                      {availableFiles.length === 0
                        ? fileQuery.trim() ? 'لا ملف بهذا الاسم' : 'لا توجد ملفات أخرى'
                        : chosenFiles.length ? 'إضافة ملف آخر...' : 'اختر ملفاً...'}
                    </option>
                    {availableFiles.map((f) => (
                      <option key={f.id} value={String(f.id)}>
                        {f.original_name} — {fileMeta(f)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {filesError && (
                <p className="add-cer-file-error" role="alert">{filesError}</p>
              )}

              {createdEventId != null && (
                <div className="add-cer-file-error" role="alert">
                  <p style={{ fontWeight: 'bold', margin: '0 0 6px' }}>
                    تم إنشاء الحفل، لكن بعض الملفات لم تُستورد. راجع الأخطاء أعلاه.
                  </p>
                  <p style={{ margin: '0 0 8px' }}>
                    صحّح الملف المرفوض ثم اربطه من «تعديل الحفل»، ولا تحفظ الحفل مرة ثانية.
                  </p>
                  <button
                    type="button"
                    className="add-cer-btn-cancel"
                    onClick={() => (onSubmitSuccess ? onSubmitSuccess({ id: createdEventId }) : window.location.assign('/admin/ceremonies'))}
                  >
                    الانتقال إلى الحفلات
                  </button>
                </div>
              )}

              {exportError && (
                <p className="add-cer-file-error" role="alert">{exportError}</p>
              )}

              <p className="add-cer-hint with-icon">
                <span className="add-cer-symbol">info</span>
                <span>
                  {isEdit
                    ? 'الملف يُربط بالحفل فور اختياره وتُستورد بياناته. يمكنك اختيار أكثر من ملف.'
                    : 'اختر ملفاً أو أكثر. يُحفظ الحفل أولاً، ثم يُربط كل ملف ويُستورد على حدة، وفشل ملف لا يوقف الباقي.'}
                </span>
              </p>
            </div>

            <div className="add-cer-divider"></div>

            {/* رسالة الخطأ العامة */}
            {submitError && (
              <div className="add-cer-file-error" role="alert" style={{ marginBottom: '12px' }}>
                {submitError}
              </div>
            )}

            {/* الأزرار */}
            <div className="add-cer-form-footer">
              <button type="button" className="add-cer-btn-cancel" onClick={onCancel}>
                إلغاء والعودة لقائمة الحفلات
              </button>

              <button
                type="submit"
                className="add-cer-btn-submit"
                disabled={submitting}
              >
                <span>{submitting ? 'جارٍ الحفظ...' : isEdit ? 'حفظ التعديلات' : 'حفظ ونشر الحفل الجديد'}</span>
                <span className="add-cer-symbol" style={{ fontSize: '20px' }}>cloud_upload</span>
              </button>
            </div>
          </form>
        </div>

        <p className="add-cer-footer-note">
          <span className="add-cer-symbol">verified_user</span>
          <span>منظومة إدارة التذاكر الموحدة — جامعة حمص</span>
        </p>
      </main>
    </div>
  );
}

