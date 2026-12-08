import React, { useEffect, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ArrowRight, CheckCircle2, ClipboardList, Send, Star } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { createDocId, FIELD_LIMITS, type SurveyForm } from '../types';

interface PublicSurveyViewProps {
  formId: string;
  initialForm?: SurveyForm | null;
  onBackToPortal: () => void;
  embedded?: boolean;
}

export const PublicSurveyView: React.FC<PublicSurveyViewProps> = ({
  formId,
  initialForm = null,
  onBackToPortal,
  embedded = false,
}) => {
  const [form, setForm] = useState<SurveyForm | null>(initialForm);
  const [loading, setLoading] = useState(!initialForm);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [respondentName, setRespondentName] = useState('');
  const [answers, setAnswers] = useState<Record<string, string | string[] | number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (initialForm && initialForm.id === formId) {
      setForm(initialForm);
      setLoading(false);
      return;
    }

    let cancelled = false;
    async function loadForm() {
      setLoading(true);
      setLoadError(null);
      try {
        const snap = await getDoc(doc(db, 'forms', formId));
        if (cancelled) return;
        if (!snap.exists()) {
          setLoadError('لم يتم العثور على هذا الاستطلاع أو تم إغلاقه.');
          setForm(null);
        } else {
          const data = snap.data() as Omit<SurveyForm, 'id'>;
          if (!data.isActive) {
            setLoadError('تم إغلاق هذا الاستطلاع ولا يستقبل ردوداً في الوقت الحالي.');
            setForm(null);
          } else {
            setForm({ id: snap.id, ...data });
          }
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError('هذا الاستطلاع غير متاح حالياً أو تم إغلاقه.');
          console.error('Error loading public survey:', err);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadForm();
    return () => {
      cancelled = true;
    };
  }, [formId, initialForm]);

  const handleToggleMultiChoice = (qId: string, option: string) => {
    setAnswers((prev) => {
      const current = Array.isArray(prev[qId]) ? (prev[qId] as string[]) : [];
      const exists = current.includes(option);
      const updated = exists ? current.filter((item) => item !== option) : [...current, option];
      return { ...prev, [qId]: updated };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSubmitError(null);

    for (const q of form.questions) {
      if (q.required) {
        const val = answers[q.id];
        const isEmpty =
          val === undefined ||
          val === '' ||
          (Array.isArray(val) && val.length === 0) ||
          (typeof val === 'number' && val <= 0);
        if (isEmpty) {
          setSubmitError(`يرجى الإجابة عن السؤال المطلوب: "${q.label}"`);
          return;
        }
      }
    }

    const cleanedAnswers: Record<string, string | string[] | number> = {};
    for (const [key, val] of Object.entries(answers)) {
      if (typeof val === 'string' && val.trim().length > 0) {
        cleanedAnswers[key] = val.trim().slice(0, 1000);
      } else if (Array.isArray(val) && val.length > 0) {
        cleanedAnswers[key] = val.slice(0, 20);
      } else if (typeof val === 'number' && val > 0) {
        cleanedAnswers[key] = val;
      }
    }

    if (Object.keys(cleanedAnswers).length === 0) {
      setSubmitError('يرجى الإجابة عن سؤال واحد على الأقل قبل الإرسال.');
      return;
    }

    setSubmitting(true);
    const responseId = createDocId('resp');
    const path = `form_responses/${responseId}`;
    try {
      const payload: Record<string, unknown> = {
        formId: form.id,
        answers: cleanedAnswers,
        submittedAt: serverTimestamp(),
      };
      if (form.teacherId) {
        payload.teacherId = form.teacherId.slice(0, 128);
      }
      const trimmedName = respondentName.trim().slice(0, FIELD_LIMITS.respondentNameMax);
      if (trimmedName.length > 0) {
        payload.respondentName = trimmedName;
      }

      await setDoc(doc(db, 'form_responses', responseId), payload);
      setSubmitted(true);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, path);
      } catch {
        setSubmitError('تعذر إرسال الإجابات إلى قاعدة البيانات حالياً. يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className={embedded ? 'py-10' : 'min-h-[70vh] flex items-center justify-center p-6'}>
        <div className="w-full max-w-2xl bg-white border border-[#E5E0D5] rounded-xl p-8 space-y-4">
          <div className="h-7 w-2/3 bg-[#F3F0EA] rounded animate-pulse" />
          <div className="h-4 w-full bg-[#F3F0EA] rounded animate-pulse" />
          <div className="h-24 w-full bg-[#F3F0EA] rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (loadError || !form) {
    return (
      <div className={embedded ? 'py-8' : 'min-h-[70vh] flex items-center justify-center p-6'}>
        <div className="w-full max-w-xl bg-white border border-[#E5E0D5] rounded-xl p-8 text-center">
          <ClipboardList className="w-10 h-10 text-[#9E7221] mx-auto mb-3" />
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E] mb-2">
            الاستطلاع غير متاح
          </h2>
          <p className="text-sm text-[#4A5568] mb-6">{loadError || 'تعذر تحميل النموذج.'}</p>
          <button
            type="button"
            onClick={onBackToPortal}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F1E2E] text-white text-sm font-medium rounded-lg hover:bg-[#1A2F45] transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة إلى بوابة نيو أكاديمي</span>
          </button>
        </div>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className={embedded ? 'py-8' : 'min-h-[70vh] flex items-center justify-center p-6'}>
        <div className="w-full max-w-xl bg-white border border-[#E5E0D5] rounded-xl p-10 text-center">
          <div className="w-14 h-14 mx-auto mb-5 rounded-full bg-[#ECFDF5] text-[#0D6E52] flex items-center justify-center">
            <CheckCircle2 className="w-7 h-7" />
          </div>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E] mb-2">
            تم استلام مشاركتك بنجاح
          </h2>
          <p className="text-sm text-[#4A5568] leading-relaxed mb-7">
            شكراً لمشاركتك في استطلاع "{form.title}" لدى سنتر نيو أكاديمي. رأيك يسهم في الارتقاء بجودة العملية التعليمية.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setAnswers({});
                setRespondentName('');
                setSubmitted(false);
              }}
              className="px-5 py-2.5 border border-[#D8D1C4] text-[#0F1E2E] text-sm font-medium rounded-lg hover:bg-[#F3F0EA] transition-colors cursor-pointer whitespace-nowrap"
            >
              إرسال رد آخر
            </button>
            <button
              type="button"
              onClick={onBackToPortal}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F1E2E] text-white text-sm font-medium rounded-lg hover:bg-[#1A2F45] transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowRight className="w-4 h-4" />
              <span>زيارة بوابة نيو أكاديمي</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={embedded ? '' : 'max-w-3xl mx-auto px-4 sm:px-6 py-10'}>
      <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
        <div className="bg-[#0F1E2E] text-white px-6 sm:px-10 py-8">
          <div className="flex items-center justify-between gap-4 mb-4">
            <span className="text-xs text-[#D4A94E] font-medium">
              استطلاع رأي مفتوح · بدون تسجيل دخول
            </span>
            <button
              type="button"
              onClick={onBackToPortal}
              className="inline-flex items-center gap-1.5 text-xs text-white/80 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>بوابة نيو أكاديمي</span>
            </button>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white leading-snug">
            {form.title}
          </h1>
          {form.description && (
            <p className="mt-3 text-sm text-white/80 leading-relaxed max-w-2xl">
              {form.description}
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-6 sm:p-10 space-y-8">
          {form.askRespondentName && (
            <div className="pb-6 border-b border-[#E5E0D5]">
              <label className="block text-sm font-semibold text-[#0F1E2E] mb-2">
                الاسم (اختياري)
              </label>
              <input
                type="text"
                value={respondentName}
                maxLength={FIELD_LIMITS.respondentNameMax}
                onChange={(e) => setRespondentName(e.target.value)}
                placeholder="اكتب اسمك أو اسم الطالب (اختياري)..."
                className="w-full px-4 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm text-[#0F1E2E] focus:outline-none focus:border-[#9E7221]"
              />
            </div>
          )}

          {form.questions.map((q, index) => (
            <div key={q.id} className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <label className="text-base font-semibold text-[#0F1E2E]">
                  <span className="text-[#9E7221] font-mono tabular-nums ml-2">
                    {String(index + 1).padStart(2, '0')}.
                  </span>
                  {q.label}
                  {q.required && <span className="text-[#B91C1C] mr-1">*</span>}
                </label>
              </div>

              {q.type === 'text' && (
                <input
                  type="text"
                  value={(answers[q.id] as string) || ''}
                  maxLength={500}
                  onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                  placeholder="أدخل إجابتك هنا..."
                  className="w-full px-4 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm text-[#0F1E2E] focus:outline-none focus:border-[#9E7221]"
                />
              )}

              {q.type === 'textarea' && (
                <textarea
                  rows={4}
                  value={(answers[q.id] as string) || ''}
                  maxLength={1000}
                  onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                  placeholder="اكتب رأيك أو ملاحظاتك بالتفصيل..."
                  className="w-full px-4 py-3 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm text-[#0F1E2E] focus:outline-none focus:border-[#9E7221]"
                />
              )}

              {q.type === 'single_choice' && (
                <div className="space-y-2.5 pt-1">
                  {(q.options || []).map((option) => {
                    const selected = answers[q.id] === option;
                    return (
                      <label
                        key={option}
                        className={`flex items-center gap-3 px-4 py-3 rounded-lg border cursor-pointer transition-colors ${
                          selected
                            ? 'bg-[#FAF5EB] border-[#9E7221] text-[#0F1E2E]'
                            : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#2D3748] hover:border-[#C7BFA9]'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`q_${q.id}`}
                          value={option}
                          checked={selected}
                          onChange={() => setAnswers({ ...answers, [q.id]: option })}
                          className="accent-[#9E7221] w-4 h-4"
                        />
                        <span className="text-sm font-medium">{option}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              {q.type === 'multiple_choice' && (
                <div className="space-y-2.5 pt-1">
                  {(q.options || []).map((option) => {
                    const selectedList = Array.isArray(answers[q.id])
                      ? (answers[q.id] as string[])
                      : [];
                    const checked = selectedList.includes(option);
                    return (
                      <label
                        key={option}
                        className={`flex items-center gap-3 px-4 py-3 rounded-lg border cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#FAF5EB] border-[#9E7221] text-[#0F1E2E]'
                            : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#2D3748] hover:border-[#C7BFA9]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleMultiChoice(q.id, option)}
                          className="accent-[#9E7221] w-4 h-4 rounded"
                        />
                        <span className="text-sm font-medium">{option}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              {q.type === 'rating' && (
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  {[1, 2, 3, 4, 5].map((star) => {
                    const currentRating = Number(answers[q.id] || 0);
                    const active = currentRating >= star;
                    return (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setAnswers({ ...answers, [q.id]: star })}
                        className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border text-sm font-medium transition-colors cursor-pointer tabular-nums ${
                          active
                            ? 'bg-[#0F1E2E] border-[#0F1E2E] text-[#D4A94E]'
                            : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#4A5568] hover:border-[#9E7221]'
                        }`}
                      >
                        <Star
                          className={`w-4 h-4 ${active ? 'fill-[#D4A94E] text-[#D4A94E]' : ''}`}
                        />
                        <span>{star}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ))}

          {submitError && (
            <div className="p-4 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]">
              {submitError}
            </div>
          )}

          <div className="pt-4 border-t border-[#E5E0D5] flex items-center justify-between gap-4">
            <span className="text-xs text-[#64748B]">
              تُحفظ إجابتك بسرية لدى إدارة سنتر نيو أكاديمي
            </span>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-6 py-3 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'جاري الإرسال...' : 'إرسال الإجابات'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
