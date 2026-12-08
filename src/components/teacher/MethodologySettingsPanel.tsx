import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Plus,
  RotateCcw,
  Save,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_TEACHER_METHODOLOGY,
  resolveTeacherMethodology,
  saveTeacherMethodology,
  type MethodologyCriterion,
  type ParentReportOptionsConfig,
  type TeacherMethodologyConfig,
} from '../../utils/methodologyConfig';

interface MethodologySettingsPanelProps {
  teacherId: string;
  teacherName?: string;
  methodology: TeacherMethodologyConfig;
  ownerId: string;
  onSaved?: (next: TeacherMethodologyConfig) => void;
  onClose?: () => void;
}

type MethodologyTab = 'criteria' | 'thresholds' | 'report';

export const MethodologySettingsPanel: React.FC<MethodologySettingsPanelProps> = ({
  teacherId,
  teacherName,
  methodology,
  ownerId,
  onSaved,
  onClose,
}) => {
  const [draft, setDraft] = useState<TeacherMethodologyConfig>(methodology);
  const [activeSubTab, setActiveSubTab] = useState<MethodologyTab>('criteria');
  const [newCritLabel, setNewCritLabel] = useState('');
  const [newCritWeight, setNewCritWeight] = useState('10');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(methodology);
  }, [methodology]);

  const totalEnabledWeight = useMemo(
    () =>
      draft.criteria
        .filter((c) => c.enabled)
        .reduce((sum, c) => sum + (Number(c.weight) || 0), 0),
    [draft.criteria]
  );

  const updateCriterion = (key: string, patch: Partial<MethodologyCriterion>) => {
    setDraft((prev) => ({
      ...prev,
      criteria: prev.criteria.map((c) => (c.key === key ? { ...c, ...patch } : c)),
    }));
  };

  const handleAddCustomCriterion = () => {
    const clean = newCritLabel.trim();
    if (!clean) return;
    const slug = `c_${Date.now().toString(36).slice(-5)}`;
    const weight = Math.min(100, Math.max(0, Number(newCritWeight) || 0));
    setDraft((prev) => ({
      ...prev,
      criteria: [
        ...prev.criteria,
        {
          key: slug,
          label: clean.slice(0, 60),
          shortLabel: clean.slice(0, 24),
          enabled: true,
          weight,
          includeInReport: true,
          isCustom: true,
        },
      ],
    }));
    setNewCritLabel('');
    setNewCritWeight('10');
  };

  const handleDeleteCustomCriterion = (key: string) => {
    setDraft((prev) => ({
      ...prev,
      criteria: prev.criteria.filter((c) => c.key !== key),
    }));
  };

  const toggleReportOpt = (field: keyof ParentReportOptionsConfig) => {
    setDraft((prev) => ({
      ...prev,
      reportOptions: {
        ...prev.reportOptions,
        [field]: !prev.reportOptions[field],
      },
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    setSavedNotice(null);
    try {
      const saved = await saveTeacherMethodology({
        teacherId: teacherId || 'default',
        config: draft,
        ownerId,
      });
      setDraft(saved);
      onSaved?.(saved);
      setSavedNotice('تم حفظ المنهجية والبنود والنسب وتطبيقها فوراً على كل الإحصائيات والتقارير.');
      window.setTimeout(() => setSavedNotice(null), 4000);
    } catch {
      setSaveError('تعذر حفظ الإعدادات على السحابة حالياً، تم حفظها محلياً على هذا الجهاز.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setDraft(resolveTeacherMethodology(DEFAULT_TEACHER_METHODOLOGY));
    setSavedNotice('تمت استعادة الإعدادات الافتراضية (اضغط حفظ لتطبيقها).');
  };

  const reportToggleItems: { key: keyof ParentReportOptionsConfig; label: string }[] = [
    { key: 'includeStudentCode', label: 'كود الطالب الرقمي' },
    { key: 'includeOverallLevel', label: 'التقييم العام والنسبة %' },
    { key: 'includeAttendanceSummary', label: 'الحضور والغياب والاعتذار' },
    { key: 'includeExamScores', label: 'درجات ومتوسط الامتحانات' },
    { key: 'includeHomework', label: 'نسبة الواجب المنزلي' },
    { key: 'includeStudied', label: 'نسبة المذاكرة والاستعداد' },
    { key: 'includeRecitation', label: 'نسبة التسميع' },
    { key: 'includeActivity', label: 'نسبة التفاعل والنشاط' },
    { key: 'includeCustomCriteria', label: 'البنود المخصصة الإضافية' },
    { key: 'includeFees', label: 'المصاريف المدفوعة والمقررة' },
    { key: 'includeTeacherNotes', label: 'ملاحظات المعلم' },
    { key: 'includeScorecardLink', label: 'رابط بطاقة الطالب الرقمية' },
  ];

  return (
    <div className="bg-white border-2 border-[#0B3B32]/30 rounded-2xl p-5 space-y-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#E5E0D5]">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center shrink-0">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              تخصيص البنود والنسب وتقرير ولي الأمر {teacherName ? `— ${teacherName}` : ''}
            </h3>
            <p className="text-xs text-[#4A5568]">
              تحكم مفتوح بالكامل: عدّل أسماء البنود، أضف بنوداً جديدة، غيّر الأوزان والنسب المئوية، واختر ما يظهر في تقرير ولي الأمر.
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Big Sub-Tabs inside Methodology Builder */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => setActiveSubTab('criteria')}
          className={`p-3 rounded-xl border text-right transition-colors cursor-pointer ${
            activeSubTab === 'criteria'
              ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
              : 'bg-[#FAF8F5] text-[#0F1E2E] border-[#E5E0D5] hover:border-[#0B3B32]'
          }`}
        >
          <p className="font-display text-sm font-bold">1. البنود والأوزان (%)</p>
          <p className={`text-[11px] mt-0.5 ${activeSubTab === 'criteria' ? 'text-white/80' : 'text-[#64748B]'}`}>
            تعديل المسميات، النسب، وإضافة بنود جديدة
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('thresholds')}
          className={`p-3 rounded-xl border text-right transition-colors cursor-pointer ${
            activeSubTab === 'thresholds'
              ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
              : 'bg-[#FAF8F5] text-[#0F1E2E] border-[#E5E0D5] hover:border-[#0B3B32]'
          }`}
        >
          <p className="font-display text-sm font-bold">2. سلم النسب والتقديرات</p>
          <p className={`text-[11px] mt-0.5 ${activeSubTab === 'thresholds' ? 'text-white/80' : 'text-[#64748B]'}`}>
            تحكم في نسب ممتاز / جيد / المتابعة / الإنذار
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('report')}
          className={`p-3 rounded-xl border text-right transition-colors cursor-pointer ${
            activeSubTab === 'report'
              ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
              : 'bg-[#FAF8F5] text-[#0F1E2E] border-[#E5E0D5] hover:border-[#0B3B32]'
          }`}
        >
          <p className="font-display text-sm font-bold">3. بنود تقرير ولي الأمر</p>
          <p className={`text-[11px] mt-0.5 ${activeSubTab === 'report' ? 'text-white/80' : 'text-[#64748B]'}`}>
            اختر البنود والصياغة التي تُرسل لولي الأمر
          </p>
        </button>
      </div>

      {/* Section 1: Criteria & Weights */}
      {activeSubTab === 'criteria' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#FAF5EB] border border-[#9E7221]/30 rounded-xl text-xs">
            <span className="font-semibold text-[#0F1E2E]">
              مجموع الأوزان المفعّلة حالياً:{' '}
              <strong className="font-mono text-sm text-[#0B3B32] tabular-nums">
                {totalEnabledWeight}%
              </strong>{' '}
              <span className="text-[#64748B] font-normal">
                (يُحتسب المتوسط تلقائياً تناسبياً حسب البنود المرصودة لكل طالب)
              </span>
            </span>
          </div>

          <div className="space-y-2">
            {draft.criteria.map((c) => (
              <div
                key={c.key}
                className={`p-3 rounded-xl border grid grid-cols-1 md:grid-cols-12 gap-3 items-center ${
                  c.enabled ? 'bg-[#FAF8F5] border-[#E5E0D5]' : 'bg-[#F8FAFC] border-[#E2E8F0] opacity-70'
                }`}
              >
                <div className="md:col-span-5 space-y-1">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={c.enabled}
                      onChange={(e) => updateCriterion(c.key, { enabled: e.target.checked })}
                      className="accent-[#0B3B32] w-4 h-4 shrink-0"
                      title="تفعيل أو تعطيل البند"
                    />
                    <input
                      type="text"
                      maxLength={60}
                      value={c.label}
                      onChange={(e) =>
                        updateCriterion(c.key, {
                          label: e.target.value,
                          shortLabel: e.target.value.slice(0, 20),
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-xs font-bold text-[#0F1E2E]"
                    />
                  </div>
                </div>

                <div className="md:col-span-3 flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-[#4A5568] whitespace-nowrap">
                    الوزن (%):
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={c.weight}
                    onChange={(e) =>
                      updateCriterion(c.key, {
                        weight: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-20 px-2.5 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-xs font-mono font-bold text-center tabular-nums"
                  />
                </div>

                <div className="md:col-span-3">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0D6E52] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={c.includeInReport}
                      onChange={(e) => updateCriterion(c.key, { includeInReport: e.target.checked })}
                      className="accent-[#0D6E52] w-4 h-4"
                    />
                    <span>ضمن تقرير ولي الأمر</span>
                  </label>
                </div>

                <div className="md:col-span-1 flex justify-end">
                  {c.isCustom ? (
                    <button
                      type="button"
                      onClick={() => handleDeleteCustomCriterion(c.key)}
                      className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                      title="حذف البند المخصص"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  ) : (
                    <span className="text-[10px] text-[#94A3B8]">أساسي</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Add Custom Criterion */}
          <div className="p-3.5 bg-[#ECFDF5]/60 border border-[#0D6E52]/30 rounded-xl flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <input
              type="text"
              maxLength={60}
              value={newCritLabel}
              onChange={(e) => setNewCritLabel(e.target.value)}
              placeholder="اسم بند تقييم جديد (مثال: حفظ الكلمات، الالتزام، التطبيق العملي...)"
              className="flex-1 px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs font-semibold"
            />
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[#334155]">الوزن %:</span>
              <input
                type="number"
                min={0}
                max={100}
                value={newCritWeight}
                onChange={(e) => setNewCritWeight(e.target.value)}
                className="w-16 px-2 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs font-mono font-bold text-center"
              />
              <button
                type="button"
                onClick={handleAddCustomCriterion}
                disabled={!newCritLabel.trim() || draft.criteria.length >= 15}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0D6E52] text-white text-xs font-bold rounded-lg hover:bg-[#0B5942] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة بند</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Section 2: Tier Thresholds */}
      {activeSubTab === 'thresholds' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <div className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-1.5">
            <label className="block text-xs font-bold text-[#0D6E52]">الحد الأدنى لتقدير «ممتاز» (%)</label>
            <input
              type="number"
              min={50}
              max={100}
              value={draft.thresholds.excellentMin}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  thresholds: { ...p.thresholds, excellentMin: Number(e.target.value) || 0 },
                }))
              }
              className="w-full px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-sm font-mono font-bold"
            />
          </div>

          <div className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-1.5">
            <label className="block text-xs font-bold text-[#0B3B32]">الحد الأدنى لتقدير «جيد جداً» (%)</label>
            <input
              type="number"
              min={40}
              max={99}
              value={draft.thresholds.veryGoodMin}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  thresholds: { ...p.thresholds, veryGoodMin: Number(e.target.value) || 0 },
                }))
              }
              className="w-full px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-sm font-mono font-bold"
            />
          </div>

          <div className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-1.5">
            <label className="block text-xs font-bold text-[#8A641E]">الحد الأدنى لتقدير «جيد» (%)</label>
            <input
              type="number"
              min={20}
              max={95}
              value={draft.thresholds.goodMin}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  thresholds: { ...p.thresholds, goodMin: Number(e.target.value) || 0 },
                }))
              }
              className="w-full px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-sm font-mono font-bold"
            />
          </div>

          <div className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-1.5">
            <label className="block text-xs font-bold text-[#B45309]">الحد الأدنى لـ «يحتاج متابعة» (%)</label>
            <input
              type="number"
              min={0}
              max={90}
              value={draft.thresholds.followupMin}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  thresholds: { ...p.thresholds, followupMin: Number(e.target.value) || 0 },
                }))
              }
              className="w-full px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-sm font-mono font-bold"
            />
            <p className="text-[11px] text-[#64748B]">أقل من هذه النسبة يُصنَّف تلقائياً كـ «متعثر».</p>
          </div>

          <div className="p-3.5 bg-[#FEF2F2]/60 border border-[#FECACA] rounded-xl space-y-1.5 sm:col-span-2">
            <label className="block text-xs font-bold text-[#B91C1C]">
              نسبة الإنذار التلقائي في الامتحانات (%)
            </label>
            <input
              type="number"
              min={1}
              max={100}
              value={draft.thresholds.examPassPercent}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  thresholds: { ...p.thresholds, examPassPercent: Number(e.target.value) || 60 },
                }))
              }
              className="w-32 px-3 py-2 bg-white border border-[#FECACA] rounded-lg text-sm font-mono font-bold"
            />
            <p className="text-[11px] text-[#4A5568]">
              أي طالب يحصل على نسبة أقل من هذا الرقم في الحصة أو الامتحان يُنشأ له تنبيه متابعة لولي الأمر.
            </p>
          </div>
        </div>
      )}

      {/* Section 3: Parent Report Builder */}
      {activeSubTab === 'report' && (
        <div className="space-y-4">
          <p className="text-xs text-[#4A5568]">
            حدّد بدقة ما يظهر في رسالة تقرير ولي الأمر الشهرية واليومية (عبر الواتساب والتنبيهات):
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {reportToggleItems.map((item) => {
              const checked = Boolean(draft.reportOptions[item.key]);
              return (
                <label
                  key={item.key}
                  className={`flex items-center gap-2.5 p-3 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[#ECFDF5]/60 border-[#0D6E52] text-[#0B3B32]'
                      : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#64748B]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleReportOpt(item.key)}
                    className="accent-[#0D6E52] w-4 h-4"
                  />
                  <span>{item.label}</span>
                </label>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
            <div>
              <label className="block text-xs font-bold text-[#334155] mb-1">
                مقدمة مخصصة في أعلى تقرير ولي الأمر (اختياري)
              </label>
              <input
                type="text"
                maxLength={220}
                value={draft.reportOptions.customIntroText}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    reportOptions: { ...p.reportOptions, customIntroText: e.target.value },
                  }))
                }
                placeholder="مثال: ولي الأمر الفاضل، يسعدنا مشاركة تقرير مستوى نجلكم..."
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#334155] mb-1">
                خاتمة أو توصية مخصصة أسفل التقرير (اختياري)
              </label>
              <input
                type="text"
                maxLength={220}
                value={draft.reportOptions.customFooterText}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    reportOptions: { ...p.reportOptions, customFooterText: e.target.value },
                  }))
                }
                placeholder="مثال: للتواصل والاستفسار يرجى الرد على هذه الرسالة..."
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
              />
            </div>
          </div>

          <div className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F1E2E]">
              <Eye className="w-3.5 h-3.5 text-[#8A641E]" />
              <span>معاينة سريعة للبنود المختارة في التقرير:</span>
            </div>
            <p className="text-[11px] text-[#4A5568] leading-relaxed">
              {[
                draft.reportOptions.includeStudentCode && 'كود الطالب',
                draft.reportOptions.includeAttendanceSummary && 'الحضور والغياب',
                draft.reportOptions.includeExamScores && 'الامتحانات',
                draft.reportOptions.includeHomework && 'الواجب',
                draft.reportOptions.includeStudied && 'المذاكرة',
                draft.reportOptions.includeRecitation && 'التسميع',
                draft.reportOptions.includeActivity && 'النشاط',
                draft.reportOptions.includeCustomCriteria && 'البنود المخصصة',
                draft.reportOptions.includeFees && 'المصاريف',
                draft.reportOptions.includeOverallLevel && 'التقييم العام %',
                draft.reportOptions.includeTeacherNotes && 'ملاحظة المعلم',
                draft.reportOptions.includeScorecardLink && 'رابط البطاقة الرقمية',
              ]
                .filter(Boolean)
                .join(' · ') || 'لم يتم تحديد بنود بعد'}
            </p>
          </div>
        </div>
      )}

      {savedNotice && (
        <div className="p-3 rounded-xl bg-[#ECFDF5] border border-[#10B981]/40 text-xs font-bold text-[#065F46] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {saveError && (
        <div className="p-3 rounded-xl bg-[#FFFBEB] border border-[#F59E0B]/40 text-xs font-semibold text-[#92400E]">
          {saveError}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#E5E0D5]">
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#D8D1C4] text-[#4A5568] text-xs font-semibold rounded-lg hover:bg-[#FAF8F5] cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>استعادة الافتراضي</span>
        </button>

        <div className="flex items-center gap-2">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-[#D8D1C4] text-xs font-semibold rounded-lg cursor-pointer"
            >
              إغلاق
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-xs font-bold rounded-xl hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-4 h-4 text-[#F5D08A]" />
            <span>{saving ? 'جاري الحفظ...' : 'حفظ المنهجية وتطبيقها الآن'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
