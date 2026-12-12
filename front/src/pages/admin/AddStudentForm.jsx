import React, { useEffect, useRef, useState } from 'react';
import { addUniversityStudent, getMajors, ApiError } from '../../api/admin.js';

const EMPTY = {
  university_id: '',
  first_name: '',
  last_name: '',
  father_name: '',
  gender: '',
  gpa: '',
  major_id: '',
  top_status: '',
  phone: '',
};

/** One student added by hand to an imported file; the server applies the file's own rules. */
export default function AddStudentForm({ file, colleges, onAdded, onClose }) {
  const [collegeId, setCollegeId] = useState(
    () => String(file.colleges?.[0]?.college_id ?? colleges[0]?.id ?? '')
  );
  const [majors, setMajors] = useState([]);
  const [values, setValues] = useState(EMPTY);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const firstField = useRef(null);

  useEffect(() => {
    firstField.current?.focus();
  }, []);

  useEffect(() => {
    let cancel = false;
    setMajors([]);
    if (!collegeId) return undefined;
    getMajors(Number(collegeId))
      .then((res) => {
        if (!cancel) setMajors(Array.isArray(res) ? res : res?.items || []);
      })
      .catch(() => {
        /* التخصص اختياري */
      });
    return () => {
      cancel = true;
    };
  }, [collegeId]);

  const set = (name) => (e) => setValues((v) => ({ ...v, [name]: e.target.value }));

  const submit = async (keepOpen) => {
    const required = ['university_id', 'first_name', 'last_name', 'father_name', 'gender', 'gpa'];
    if (!collegeId || required.some((name) => !values[name].trim())) {
      setError('املأ كل الحقول المطلوبة (الهاتف والتخصص والأوائل اختيارية).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const added = await addUniversityStudent(file.id, {
        ...values,
        college_id: Number(collegeId),
        major_id: values.major_id ? Number(values.major_id) : null,
        top_status: values.top_status || null,
        phone: values.phone.trim() || null,
      });
      onAdded(added, keepOpen);
      if (keepOpen) {
        setValues(EMPTY);
        firstField.current?.focus();
      }
    } catch (err) {
      setError(err instanceof ApiError && err.message ? err.message : 'تعذّرت إضافة الطالب.');
    } finally {
      setBusy(false);
    }
  };

  const field = (name, label, props = {}) => (
    <label className="uf-field">
      <span className="uf-field-label">{label}</span>
      <input className="uf-select" value={values[name]} onChange={set(name)} {...props} />
    </label>
  );

  return (
    <form
      className="uf-panel"
      aria-label={`إضافة طالب إلى ${file.original_name}`}
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
    >
      <p className="uf-panel-title">إضافة طالب إلى {file.original_name}</p>
      <div className="uf-form-grid">
        <label className="uf-field">
          <span className="uf-field-label">الكلية</span>
          <select
            className="uf-select"
            value={collegeId}
            onChange={(e) => {
              setCollegeId(e.target.value);
              setValues((v) => ({ ...v, major_id: '' }));
            }}
          >
            {colleges.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        {field('university_id', 'الرقم الجامعي', { ref: firstField, inputMode: 'numeric' })}
        {field('first_name', 'الاسم')}
        {field('last_name', 'الكنية')}
        {field('father_name', 'اسم الأب')}
        <label className="uf-field">
          <span className="uf-field-label">الجنس</span>
          <select className="uf-select" value={values.gender} onChange={set('gender')}>
            <option value="">اختر...</option>
            <option value="ذكر">ذكر</option>
            <option value="أنثى">أنثى</option>
          </select>
        </label>
        {field('gpa', 'المعدل', { inputMode: 'decimal' })}
        <label className="uf-field">
          <span className="uf-field-label">التخصص (اختياري)</span>
          <select className="uf-select" value={values.major_id} onChange={set('major_id')}>
            <option value="">بدون</option>
            {majors.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </label>
        <label className="uf-field">
          <span className="uf-field-label">من الأوائل (اختياري)</span>
          <select className="uf-select" value={values.top_status} onChange={set('top_status')}>
            <option value="">لم يُحدَّد</option>
            <option value="الأول">الأول</option>
            <option value="الثاني">الثاني</option>
            <option value="الثالث">الثالث</option>
          </select>
        </label>
        {field('phone', 'رقم الهاتف (اختياري)', { inputMode: 'tel' })}
      </div>

      {error && <p className="uf-error" role="alert">{error}</p>}

      <div className="uf-item-actions">
        <button type="submit" className="uf-btn primary" disabled={busy}>إضافة</button>
        <button type="button" className="uf-btn ghost" disabled={busy} onClick={() => submit(true)}>
          إضافة وإدخال التالي
        </button>
        <button type="button" className="uf-btn ghost" onClick={onClose}>إغلاق</button>
      </div>
    </form>
  );
}
