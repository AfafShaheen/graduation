import StageHeader from '../../components/StageHeader';
import BottomSheet from '../../components/BottomSheet';
import { NO_REFUND_TEXT } from '../../config/graduateTexts';
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import '../../style/SelectTicket.css';
import { packageKey, studentPackageTitle } from '../../utils/companions';
import '../../style/BrandHeader.css';
import { getTicketOptions, selectTicket } from '../../api/graduate';
import { getGraduateToken } from '../../api/session';
import { CEREMONY_TITLE } from '../../config/brand';
import HelpFooter from '../../components/HelpFooter';
import { closesInText } from '../../utils/countdown';
import { registrationNotice } from '../../utils/ceremonyState';

/* صيغة العدد بالعربي: 1 مرافق، 2 مرافقان، 3-10 مرافقين، 11+ مرافقاً */
const companionsText = (n, afterPreposition = false) => {
  if (n === 1) return 'مرافق واحد';
  if (n === 2) return afterPreposition ? 'مرافقَين' : 'مرافقان';
  if (n >= 3 && n <= 10) return `${n.toLocaleString('en-US')} مرافقين`;
  return `${n.toLocaleString('en-US')} مرافقاً`;
};

/* الباك يرجّع باقات الحفل: [{ companions_count, has_shield, price }].
   الباقة يعرّفها عدد المرافقين مع خيار الدرع. */
const buildOption = (o) => {
  const n = Number(o.companions_count);
  const shield = Boolean(o.has_shield);
  return {
    id: packageKey(n, shield),
    companions: n,
    shield,
    title: studentPackageTitle(n, shield),
    price: o.price,
    features: [
      { icon: n > 2 ? 'groups' : n > 0 ? 'group' : 'person', text: n > 0 ? `عدد الحضور: الخريج + ${companionsText(n)}` : 'عدد الحضور: الخريج فقط' },
      { icon: 'check', text: 'روب التخرج' },
      { icon: 'check', text: 'شهادة الحفل' },
      shield ? { icon: 'check', text: 'درع' } : { icon: 'close', text: 'لا تشمل الدرع', missing: true },
    ],
    description: n > 0 ? `دخول الخريج إلى حفل التخرج مع ${companionsText(n, true)}` : 'دخول الخريج إلى حفل التخرج بدون مرافقين',
  };
};

const formatPrice = (value) => Number(value).toLocaleString('en-US');

export default function SelectTicket() {
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedType, setSelectedType] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [ruleOpen, setRuleOpen] = useState(false); // the no-refund rule, shown just before he confirms
  const [actionError, setActionError] = useState('');

  const options = (data?.options || []).map(buildOption);
  // open, not started, closed, or the ceremony is over: the page shows only the matching notice when not open
  const notice = data ? registrationNotice(data.registration, data.event?.event_date) : null;
  const registrationOpen = notice?.kind === 'open';
  // he can go back to the payment only once a package was chosen (changing the package)
  const canGoBack = data?.selected_companions_count != null;

  const load = useCallback(async () => {
    const accessValue = getGraduateToken();
    if (!accessValue) {
      navigate('/login', { replace: true });
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await getTicketOptions(accessValue);
      setData(result);
      setSelectedType((prev) => {
        const keys = (result.options || []).map((o) => packageKey(o.companions_count, o.has_shield));
        if (prev != null && keys.includes(prev)) return prev;
        /* الباقة المختارة سابقاً (إن رجّعها الباك) بدل أول باقة */
        if (result.selected_companions_count != null) {
          const current = packageKey(result.selected_companions_count, result.selected_has_shield);
          if (keys.includes(current)) return current;
        }
        return keys.length ? keys[0] : null;
      });
    } catch (err) {
      setError(err?.message || 'تعذّر تحميل باقات التذاكر، حاول لاحقاً.');
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    load();
  }, [load]);

  const handleContinue = async () => {
    if (!registrationOpen || selectedType == null) return;
    const accessValue = getGraduateToken();
    if (!accessValue) {
      navigate('/login');
      return;
    }
    setSubmitting(true);
    setActionError('');
    try {
      const chosen = options.find((o) => o.id === selectedType);
      await selectTicket({ companions_count: chosen.companions, has_shield: chosen.shield, confirm: true }, accessValue);
      navigate('/payment');
    } catch (err) {
      if (err?.status === 409 || err?.status === 400) {
        setActionError(err?.message || 'تعذّر تأكيد الاختيار.');
        await load();
      } else {
        setActionError(err?.message || 'تعذّر تأكيد الاختيار، حاول لاحقاً.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e, id) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (registrationOpen) setSelectedType(id);
    }
  };

  return (
    <div className="st-app-container">
      <div className="st-mobile-shell">
        <StageHeader current="package" guide="package" onBack={canGoBack ? () => navigate('/payment') : undefined} />

        <main className="st-main-stage">
          {registrationOpen && (
          <section className="st-hero-card">
            <div className="st-hero-content">
              <div className="st-hero-tag">
                <span className="st-dot"></span>
                <span className="st-tag-text">
                  {data?.event?.name || CEREMONY_TITLE}
                </span>
              </div>
              <h2 className="st-hero-headline">حدّد باقة الحضور المناسبة لك ولعائلتك</h2>
              <p className="st-hero-subtext">خطوة واحدة وتصبح تذكرتك الرسمية جاهزة</p>
            </div>
          </section>
          )}


          {!loading && !error && registrationOpen && closesInText(data?.registration?.end) && (
            <p className="st-closes" role="status">{closesInText(data?.registration?.end)}</p>
          )}

          {!loading && !error && notice && !registrationOpen && (
            <section className="st-notice-card" aria-live="polite">
              <div className="st-notice-icon-bg">
                <span className="st-symbol" style={{ fontSize: '18px', fontWeight: 'bold' }}>
                  event_busy
                </span>
              </div>
              <div>
                <h4 className="st-notice-headline">{notice.headline}</h4>
                <p className="st-notice-body">{notice.body}</p>
              </div>
            </section>
          )}

          {loading && <p className="st-hero-subtext">جارٍ تحميل الباقات...</p>}

          {error && !loading && (
            <section className="st-notice-card" role="alert">
              <div>
                <p className="st-notice-body">{error}</p>
              </div>
            </section>
          )}

          {!loading && !error && registrationOpen && (
            <section className="st-options-list" aria-label="باقات التذاكر" role="radiogroup">
              {options.map((option) => (
                <div
                  key={option.id}
                  className={`st-ticket-option ${selectedType === option.id ? 'st-selected' : ''}`}
                  onClick={() => registrationOpen && setSelectedType(option.id)}
                  onKeyDown={(e) => handleKeyDown(e, option.id)}
                  role="radio"
                  aria-checked={selectedType === option.id}
                  aria-disabled={!registrationOpen}
                  tabIndex={registrationOpen ? 0 : -1}
                >
                  <div className="st-option-top">
                    <div className="st-option-info">
                      <div className="st-option-icon-wrapper">
                        <span className="st-symbol">confirmation_number</span>
                      </div>
                      <div>
                        <h3 className="st-option-title">{option.title}</h3>
                        <p className="st-option-description">{option.description}</p>
                        <div className="st-price-row">
                          <span className="st-price-label">السعر:</span>
                          <span className="st-price-val">{formatPrice(option.price)}</span>
                          <span className="st-price-currency">ل.س</span>
                        </div>
                      </div>
                    </div>
                    <div className="st-radio-circle">
                      <span className="st-symbol" style={{ fontSize: '16px', fontWeight: 'bold' }}>
                        check
                      </span>
                    </div>
                  </div>

                  <ul className="st-features-list">
                    {option.features.map((f) => (
                      <li className={`st-feature-item${f.missing ? ' st-missing' : ''}`} key={f.text}>
                        <span className="st-symbol st-feature-icon">{f.icon}</span>
                        <span>{f.text}</span>
                      </li>
                    ))}
                  </ul>

                </div>
              ))}
            </section>
          )}

          {registrationOpen && data?.info_text && (
            <section className="st-notice-card">
              <div className="st-notice-icon-bg">
                <span className="st-symbol" style={{ fontSize: '18px', fontWeight: 'bold' }}>
                  info
                </span>
              </div>
              <div>
                <h4 className="st-notice-headline">تنبيه هام</h4>
                <p className="st-notice-body">{data.info_text}</p>
              </div>
            </section>
          )}

          {actionError && (
            <section className="st-notice-card" role="alert">
              <div>
                <p className="st-notice-body">{actionError}</p>
              </div>
            </section>
          )}
        </main>

        <BottomSheet open={ruleOpen} title="قبل أن تتابع" onClose={() => setRuleOpen(false)}>
          <p className="bs-rule">{NO_REFUND_TEXT}</p>
          <div className="bs-actions">
            <button
              type="button"
              className="bs-yes"
              onClick={() => {
                setRuleOpen(false);
                handleContinue();
              }}
            >
              فهمت، تابع
            </button>
            <button type="button" className="bs-no" onClick={() => setRuleOpen(false)}>
              رجوع لتغيير الباقة
            </button>
          </div>
        </BottomSheet>

        <div className="st-bottom-dock">
          <HelpFooter />
          {registrationOpen && (
            <>
              <button
                className="st-action-btn"
                type="button"
                onClick={() => setRuleOpen(true)}
                disabled={selectedType == null || submitting}
              >
                <span>{submitting ? 'جارٍ التأكيد...' : 'تأكيد الاختيار ومتابعة الدفع'}</span>
                <span className="st-symbol" style={{ fontSize: '20px' }}>
                  arrow_back
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}