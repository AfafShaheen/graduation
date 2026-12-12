import React, { useCallback, useEffect, useRef, useState } from 'react';
import UploadErrorsTable from '../../components/UploadErrorsTable';
import '../../style/AdminDashboard.css';
import '../../style/AdminUniversityFiles.css';
import AdminSidebar from '../../components/AdminSidebar';
import {
  listUniversityFiles,
  uploadUniversityFile,
  linkUniversityFile,
  getEvents,
  ApiError,
  downloadBlob,
  deleteUniversityFile,
  deleteUniversityRecord,
} from '../../api/admin.js';
import AddStudentForm from './AddStudentForm.jsx';
import { groupByEvent, outcomeOf, studentsCount } from '../../utils/uniFiles.js';

const ACCEPTED_EXTENSIONS = ['.xlsx', '.csv'];
const MAX_SIZE_MB = 10;

const STATUS_LABELS = {
  uploaded: 'مرفوع بدون ربط',
  imported: 'مستورد',
  failed: 'فشل الاستيراد',
};

function formatSize(bytes) {
  if (bytes == null) return '—';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(2)} ميغابايت`;
  return `${Math.max(1, Math.round(bytes / 1024))} كيلوبايت`;
}

function apiErrorMessage(err, fallback) {
  if (err instanceof ApiError) {
    if (err.status >= 500) {
      return `حدث خطأ في الخادم (${err.status}). أرسل وقت المحاولة للدعم. ${new Date().toISOString()}`;
    }
    if (err.message) return err.message;
  }
  return fallback;
}

export default function AdminUniversityFiles({
  adminName = 'مسؤول الاتحاد',
  adminRole = 'الاتحاد الوطني لطلبة سورية',
  onNavigate,
  onLogout,
}) {
  const [navOpen, setNavOpen] = useState(false);
  const [files, setFiles] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const errorRef = useRef(null);
  const [busy, setBusy] = useState(false);

  // The alert sits above the file list, while link/delete are triggered far
  // below it: bring it into view so the failure is not missed.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [error]);

  const [uploadEventId, setUploadEventId] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef(null);

  const [linkingId, setLinkingId] = useState(null);
  const [linkEventId, setLinkEventId] = useState('');
  const [report, setReport] = useState(null);
  const [deleteOptionsId, setDeleteOptionsId] = useState(null);

  const [query, setQuery] = useState('');
  const [openGroups, setOpenGroups] = useState(() => new Set());
  const [detailsId, setDetailsId] = useState(null);
  const [addingId, setAddingId] = useState(null);
  const [added, setAdded] = useState(null);
  const [results, setResults] = useState([]);
  const [progress, setProgress] = useState('');

  const loadFiles = useCallback(() => {
    listUniversityFiles()
      .then((res) => {
        const items = Array.isArray(res) ? res : res?.items || [];
        setFiles(items);
      })
      .catch((e) => {
        setError(apiErrorMessage(e, 'تعذّر تحميل ملفات البيانات.'));
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && setNavOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    let cancel = false;
    loadFiles();
    getEvents({ limit: 100 })
      .then((res) => {
        if (cancel) return;
        const items = Array.isArray(res) ? res : res?.items || [];
        setEvents(items);
      })
      .catch(() => {
        /* قائمة الحفلات اختيارية للعرض فقط */
      });
    return () => {
      cancel = true;
    };
  }, [loadFiles]);

  const validateFile = (file) => {
    if (!file) return 'اختر ملفاً أولاً.';
    const name = file.name.toLowerCase();
    if (!ACCEPTED_EXTENSIONS.some((ext) => name.endsWith(ext))) {
      return 'صيغة الملف غير مدعومة. المسموح: xlsx أو csv.';
    }
    if (file.size > MAX_SIZE_MB * 1024 * 1024) {
      return `حجم الملف يتجاوز الحد المسموح (${MAX_SIZE_MB} ميغابايت).`;
    }
    return '';
  };

  const buildReport = (res) => {
    const errors = Array.isArray(res?.errors) ? res.errors : [];
    if (errors.length > 0) {
      const byField = errors.reduce((counts, error) => {
        const field = error?.field || 'عام';
        counts[field] = (counts[field] || 0) + 1;
        return counts;
      }, {});
      return { type: 'error', errors, byField };
    }
    const imp = res?.import;
    if (imp) {
      return {
        type: 'success',
        added: imp.added ?? 0,
        updated: imp.updated ?? 0,
        skipped: imp.skipped ?? 0,
        registered: imp.skipped_registered ?? 0,
        total: imp.total ?? 0,
      };
    }
    return null;
  };

  const downloadErrorsCsv = (errors) => {
    const rows = [['الصف', 'الحقل', 'القيمة الموجودة', 'المشكلة']];
    for (const e of errors) {
      rows.push([e?.row ?? '', e?.field ?? '', e?.value ?? '', e?.message ?? '']);
    }
    const csv = rows
      .map((r) =>
        r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      )
      .join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, 'upload-errors.csv');
  };

  const handleUpload = async (list) => {
    const picked = Array.from(list || []);
    if (picked.length === 0) return;
    setBusy(true);
    setUploadError('');
    setReport(null);
    setResults([]);
    const done = [];
    let last = null;
    for (const file of picked) {
      setProgress(`جارٍ رفع ${done.length + 1} من ${picked.length}: ${file.name}`);
      const invalid = validateFile(file);
      if (invalid) {
        done.push({ name: file.name, ok: false, text: invalid, errors: [] });
      } else {
        try {
          const res = await uploadUniversityFile(file, uploadEventId || null);
          last = res;
          done.push({ name: file.name, ...outcomeOf(res) });
        } catch (err) {
          done.push({ name: file.name, ok: false, text: apiErrorMessage(err, 'تعذّر رفع الملف.'), errors: [] });
        }
      }
      setResults([...done]);
    }
    // a single file keeps its detailed report; several are listed one line each
    if (picked.length === 1 && last) {
      const r = buildReport(last);
      if (r) {
        setReport(r);
        setResults([]);
      }
    }
    if (uploadEventId) setOpenGroups((open) => new Set(open).add(String(uploadEventId)));
    if (fileInputRef.current) fileInputRef.current.value = '';
    setProgress('');
    setBusy(false);
    setDragOver(false);
    loadFiles();
  };

  const handleLink = async (fileId) => {
    if (!linkEventId) {
      setError('اختر الحفل الذي تريد ربط الملف به.');
      return;
    }
    setBusy(true);
    setError('');
    setReport(null);
    try {
      const res = await linkUniversityFile(fileId, Number(linkEventId));
      setOpenGroups((open) => new Set(open).add(String(linkEventId)));
      setLinkingId(null);
      setLinkEventId('');
      loadFiles();
      const r = buildReport(res);
      if (r) setReport(r);
    } catch (err) {
      setError(apiErrorMessage(err, 'تعذّر ربط الملف بالحفل.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (fileId, deleteRecords) => {
    setBusy(true);
    setError('');
    try {
      const res = await deleteUniversityFile(fileId, deleteRecords);
      setDeleteOptionsId(null);
      loadFiles();
      setReport({
        type: 'delete-success',
        message: res?.message || 'تم حذف الملف.',
      });
    } catch (err) {
      setError(apiErrorMessage(err, 'تعذّر حذف الملف.'));
    } finally {
      setBusy(false);
    }
  };

  const handleAdded = (student, keepOpen) => {
    setAdded(student);
    if (!keepOpen) setAddingId(null);
    loadFiles();
  };

  const handleUndo = async () => {
    setBusy(true);
    setError('');
    try {
      await deleteUniversityRecord(added.record_id);
      setAdded(null);
      loadFiles();
    } catch (err) {
      setError(apiErrorMessage(err, 'تعذّر التراجع.'));
    } finally {
      setBusy(false);
    }
  };

  const groups = groupByEvent(files, events, query);
  const collegesOf = (file) =>
    events.find((ev) => String(ev.id) === String(file.event_id))?.colleges ||
    (file.colleges || []).map((c) => ({ id: c.college_id, name: c.name }));
  const isOpen = (key) => query.trim() !== '' || openGroups.has(key) || groups.length === 1;
  const toggleGroup = (key) =>
    setOpenGroups((open) => {
      const next = new Set(open);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const renderDetails = (f) => (
    <div className="uf-panel">
      <div className="uf-item-line">
        <span className="uf-item-key">الكليات داخل الملف:</span>
        <span className="uf-item-val">
          {f.colleges && f.colleges.length > 0
            ? f.colleges.map((c) => `${c.name} (${c.rows})`).join('، ')
            : '—'}
        </span>
      </div>
      <div className="uf-item-line">
        <span className="uf-item-key">نتيجة الاستيراد:</span>
        <span className="uf-item-val">
          {f.status === 'failed' ? (
            <strong style={{ color: '#ba1a1a' }}>
              لم يُستورد شيء: {f.error_count || (f.errors || []).length} خطأ في الملف
            </strong>
          ) : (
            <>
              مضاف {f.rows_imported} · محدّث {f.rows_updated} · متجاهل {f.rows_skipped}
              {f.rows_skipped_registered > 0 && ` · لم يُعدَّل ${f.rows_skipped_registered} (سجّلوا بالفعل)`}
              {` · ${formatSize(f.size_bytes)}`}
            </>
          )}
        </span>
      </div>
      {f.status === 'failed' && (f.errors || []).length > 0 && (
        <details className="uf-item-errors">
          <summary style={{ cursor: 'pointer', fontWeight: 'bold' }}>
            عرض الأخطاء ({f.error_count || f.errors.length})
          </summary>
          <UploadErrorsTable
            errors={f.errors}
            count={f.error_count || f.errors.length}
            onDownload={() => downloadErrorsCsv(f.errors)}
          />
        </details>
      )}

      {linkingId === f.id ? (
        <div className="uf-link-row">
          <select
            className="uf-select"
            aria-label="اختر الحفل"
            value={linkEventId}
            onChange={(e) => setLinkEventId(e.target.value)}
          >
            <option value="">اختر الحفل...</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>{ev.name}</option>
            ))}
          </select>
          <button type="button" className="uf-btn primary" disabled={busy} onClick={() => handleLink(f.id)}>
            تأكيد الربط
          </button>
          <button
            type="button"
            className="uf-btn ghost"
            onClick={() => {
              setLinkingId(null);
              setLinkEventId('');
            }}
          >
            إلغاء
          </button>
        </div>
      ) : (
        <div className="uf-item-actions">
          <button
            type="button"
            className="uf-btn ghost"
            onClick={() => {
              setLinkingId(f.id);
              setLinkEventId(f.event_id ? String(f.event_id) : '');
            }}
          >
            {f.event_id ? 'إعادة الربط' : 'ربط بحفل'}
          </button>
          <button type="button" className="uf-btn danger" disabled={busy} onClick={() => setDeleteOptionsId(f.id)}>
            حذف الملف
          </button>
        </div>
      )}
      {deleteOptionsId === f.id && (
        <div className="uf-delete-options" role="dialog" aria-label="خيارات حذف الملف">
          <p className="uf-delete-title">اختر ماذا تريد حذفه من ملف «{f.original_name}»:</p>
          <p className="uf-delete-warning">حذف السجلات لا يؤثر على سجلات مستوردة من ملفات أخرى.</p>
          <div className="uf-item-actions">
            <button type="button" className="uf-btn danger" disabled={busy} onClick={() => handleDelete(f.id, true)}>
              حذف الملف والسجلات المستوردة
            </button>
            <button type="button" className="uf-btn ghost" disabled={busy} onClick={() => handleDelete(f.id, false)}>
              حذف الملف فقط وإبقاء السجلات
            </button>
            <button type="button" className="uf-btn ghost" disabled={busy} onClick={() => setDeleteOptionsId(null)}>
              إلغاء
            </button>
          </div>
        </div>
      )}
    </div>
  );

  const renderFile = (f) => (
    <li key={f.id} className="uf-file">
      <div className="uf-row">
        <span className="uf-row-name" title={f.original_name}>{f.original_name}</span>
        <span className="uf-row-college">
          {f.colleges?.[0]?.name || '—'}
          {f.colleges?.length > 1 && ` +${f.colleges.length - 1}`}
        </span>
        <span className="uf-row-count">{studentsCount(f)} طالب</span>
        {f.status !== 'imported' && (
          <span className={`uf-badge ${f.status}`}>{STATUS_LABELS[f.status] || f.status}</span>
        )}
        <span className="uf-row-actions">
          {f.status === 'imported' && f.event_id != null && (
            <button
              type="button"
              className="uf-row-btn"
              aria-expanded={addingId === f.id}
              onClick={() => {
                setAdded(null);
                setAddingId(addingId === f.id ? null : f.id);
              }}
            >
              + طالب
            </button>
          )}
          <button
            type="button"
            className="uf-row-btn"
            aria-label={`خيارات ${f.original_name}`}
            aria-expanded={detailsId === f.id}
            onClick={() => {
              setDetailsId(detailsId === f.id ? null : f.id);
              setLinkingId(null);
              setDeleteOptionsId(null);
            }}
          >
            ⋯
          </button>
        </span>
      </div>
      {addingId === f.id && (
        <AddStudentForm file={f} colleges={collegesOf(f)} onAdded={handleAdded} onClose={() => setAddingId(null)} />
      )}
      {detailsId === f.id && renderDetails(f)}
    </li>
  );

  return (
    <div className="adm-app-container">
      <div className="adm-top-accent"></div>

      <AdminSidebar
        activeId="files"
        currentId="files"
        open={navOpen}
        onClose={() => setNavOpen(false)}
        onNavigate={onNavigate}
        onLogout={onLogout}
        adminName={adminName}
        adminRole={adminRole}
      />

      <header className="adm-topbar">
        <button
          type="button"
          className="adm-menu-btn"
          aria-label="فتح القائمة"
          onClick={() => setNavOpen(true)}
        >
          <span className="adm-symbol" style={{ fontSize: '24px' }}>menu</span>
        </button>

        <div className="adm-topbar-title">
          <h2>ملفات البيانات</h2>
          <span>جامعة حمص</span>
        </div>

        <button
          type="button"
          className="uf-back-btn"
          onClick={() => onNavigate && onNavigate('dashboard')}
        >
          <span className="adm-symbol" style={{ fontSize: '18px' }}>arrow_forward</span>
          <span className="uf-back-text">العودة إلى لوحة الإحصائيات</span>
        </button>
      </header>

      <main className="adm-main-canvas">
        <section className="uf-hero">
          <h3 className="uf-hero-title">مركز ملفات البيانات</h3>
          <p className="uf-hero-sub">
            ارفع ملفاً أو عدة ملفات معاً. تظهر الملفات تحت حفلاتها، ويمكنك إضافة طالب إلى أي ملف دون إعادة رفعه.
          </p>
        </section>

        {error && (
          <p className="uf-error" role="alert" ref={errorRef}>{error}</p>
        )}

        <section className="uf-card">
          <h4 className="uf-title">رفع ملفات</h4>

          <div className="uf-upload-row">
            <label className="uf-field">
              <span className="uf-field-label">ربط اختياري بحفل</span>
              <select
                className="uf-select"
                value={uploadEventId}
                onChange={(e) => setUploadEventId(e.target.value)}
              >
                <option value="">بدون ربط (اربطه لاحقاً)</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.name}</option>
                ))}
              </select>
            </label>
          </div>

          <div
            className={`uf-drop ${dragOver ? 'over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              if (!busy) handleUpload(e.dataTransfer.files);
            }}
          >
            <span className="adm-symbol uf-drop-icon">upload_file</span>
            <p className="uf-drop-text">اسحب ملفاً أو عدة ملفات إلى هنا</p>
            <p className="uf-drop-hint">
              الصيغ المسموحة: xlsx / csv — الحد الأقصى {MAX_SIZE_MB} ميغابايت
            </p>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="uf-file-input"
              accept={ACCEPTED_EXTENSIONS.join(',')}
              onChange={(e) => handleUpload(e.target.files)}
            />
            <button
              type="button"
              className="uf-btn primary"
              disabled={busy}
              onClick={() => fileInputRef.current && fileInputRef.current.click()}
            >
              اختيار ملفات
            </button>
          </div>

          {progress && <p className="uf-progress" role="status">{progress}</p>}
          {results.length > 0 && (
            <ul className="uf-results" aria-label="نتيجة كل ملف">
              {results.map((r, i) => (
                <li key={`${r.name}-${i}`} className={r.ok ? 'ok' : 'bad'}>
                  <span className="uf-results-name">{r.name}</span>
                  <span>{r.text}</span>
                  {r.errors.length > 0 && (
                    <button type="button" className="uf-row-btn" onClick={() => downloadErrorsCsv(r.errors)}>
                      تنزيل الأخطاء
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {uploadError && (
            <p className="uf-error" role="alert">{uploadError}</p>
          )}

          {report && report.type === 'error' && (
            <div className="uf-error" role="alert" style={{ marginTop: '12px' }}>
              <p style={{ fontWeight: 'bold', margin: '0 0 8px' }}>
                لم يتم الاستيراد: {report.errors.length} أخطاء في المطابقة.
              </p>
              <p style={{ margin: '0 0 8px' }}>
                راجع الصف والحقل والقيمة الموجودة لمعرفة سبب رفض كل سجل.
              </p>
              <p style={{ margin: '0 0 10px' }}>
                {Object.entries(report.byField)
                  .map(([field, count]) => `${field}: ${count}`)
                  .join(' · ')}
              </p>
              <UploadErrorsTable
                errors={report.errors}
                count={report.errors.length}
                onDownload={() => downloadErrorsCsv(report.errors)}
              />
            </div>
          )}

          {report && report.type === 'success' && (
            <div
              role="status"
              style={{
                marginTop: '12px',
                padding: '10px 12px',
                background: '#eaf6ef',
                color: '#1b7a4b',
                borderRadius: '8px',
                fontWeight: 'bold',
              }}
            >
              {report.added + report.updated === 0
                ? `لم يُضَف ولم يُحدَّث أي سجل من أصل ${report.total} صف.`
                : `أُضيف ${report.added}، حُدّث ${report.updated}، تُجوهل ${report.skipped} من أصل ${report.total}`}
              {report.registered > 0 && (
                <span style={{ display: 'block', fontWeight: 'normal', marginTop: 4 }}>
                  {report.registered} صفاً لم تُعدَّل لأن أصحابها سجّلوا بالفعل (تبقى بياناتهم كما تحقّقوا بها).
                </span>
              )}
            </div>
          )}

          {report && report.type === 'delete-success' && (
            <div
              role="status"
              style={{
                marginTop: '12px',
                padding: '10px 12px',
                background: '#eaf6ef',
                color: '#1b7a4b',
                borderRadius: '8px',
                fontWeight: 'bold',
              }}
            >
              {report.message}
            </div>
          )}
        </section>

        <section className="uf-list-wrap">
          <h4 className="uf-title">الملفات المرفوعة</h4>

          {added && (
            <div className="uf-added" role="status">
              <span>أُضيف {added.full_name} ({added.university_id}).</span>
              <button type="button" className="uf-btn ghost" disabled={busy} onClick={handleUndo}>
                تراجع
              </button>
            </div>
          )}

          {loading ? (
            <p className="uf-empty">جارٍ تحميل الملفات...</p>
          ) : files.length === 0 ? (
            <p className="uf-empty">لا توجد ملفات بعد. ارفع أول ملف من الأعلى.</p>
          ) : (
            <>
              <input
                type="search"
                className="uf-select uf-search"
                aria-label="ابحث بكل الملفات"
                placeholder="ابحث باسم الملف أو الكلية أو الحفل"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {groups.length === 0 && <p className="uf-empty">لا ملفات تطابق البحث.</p>}
              {groups.map((group) => {
                const key = String(group.eventId ?? '');
                const open = isOpen(key);
                return (
                  <div key={key} className="uf-group">
                    <button
                      type="button"
                      className="uf-group-head"
                      aria-expanded={open}
                      onClick={() => toggleGroup(key)}
                    >
                      <span className="adm-symbol" aria-hidden="true">{open ? 'expand_more' : 'chevron_left'}</span>
                      <span className="uf-group-name">{group.name}</span>
                      <span className="uf-group-meta">
                        عدد الملفات: {group.files.length} · الطلاب: {group.students}
                      </span>
                    </button>
                    {open && <ul className="uf-files">{group.files.map(renderFile)}</ul>}
                  </div>
                );
              })}
            </>
          )}
        </section>
      </main>
    </div>
  );
}