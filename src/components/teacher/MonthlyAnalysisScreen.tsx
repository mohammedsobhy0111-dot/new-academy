import React, { useEffect, useMemo, useState } from 'react';
import { confirmDelete } from '../ConfirmDeleteDialog';
import { deleteDoc, doc } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  History,
  Minus,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  CENTER_RULE_METRIC_LABELS,
  CENTER_RULE_OPERATOR_LABELS,
  type CenterRule,
  type MonthlyCenterAnalysis,
  type MonthlyMetricsSnapshot,
} from '../../types';
import {
  computeCenterMetricsForRange,
  evaluateAllCenterRules,
  formatMonthKeyArabic,
  getCurrentMonthKey,
  getMonthDateBounds,
  getPreviousMonthKey,
  runAndSaveMonthlyAnalysis,
  type CenterPeriodDatasetInput,
} from '../../utils/centerRulesAndAnalysisEngine';

interface MonthlyAnalysisScreenProps {
  analyses: MonthlyCenterAnalysis[];
  rules: CenterRule[];
  dataset: CenterPeriodDatasetInput;
  ownerId: string;
}

function DeltaTag({
  current,
  previous,
  unit,
  invertGood = false,
}: {
  current: number;
  previous: number;
  unit: string;
  invertGood?: boolean;
}) {
  const diff = Number((current - previous).toFixed(1));
  if (diff === 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-mono tabular-nums text-[#64748B]">
        <Minus className="w-3 h-3" />
        ثابت ({previous.toLocaleString('en-US')} {unit})
      </span>
    );
  }
  const isUp = diff > 0;
  const isPositiveOutcome = invertGood ? !isUp : isUp;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-mono tabular-nums font-bold ${
        isPositiveOutcome ? 'text-[#0D6E52]' : 'text-[#B91C1C]'
      }`}
    >
      {isUp ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
      {isUp ? '+' : ''}
      {diff.toLocaleString('en-US')} {unit} عن {previous.toLocaleString('en-US')}
    </span>
  );
}

function buildMonthSelectorOptions(): string[] {
  const now = new Date();
  const options: string[] = [];
  for (let i = 0; i < 12; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    options.push(key);
  }
  return options;
}

const CONFIDENCE_STYLE: Record<'عالي' | 'متوسط' | 'ضعيف', string> = {
  عالي: 'text-[#0D6E52] bg-[#ECFDF5] border-[#A7F3D0]',
  متوسط: 'text-[#B45309] bg-[#FFFBEB] border-[#FDE68A]',
  ضعيف: 'text-[#B91C1C] bg-[#FEF2F2] border-[#FECACA]',
};

export const MonthlyAnalysisScreen: React.FC<MonthlyAnalysisScreenProps> = ({
  analyses,
  rules,
  dataset,
  ownerId,
}) => {
  const defaultMonth = useMemo(() => getCurrentMonthKey(), []);
  const monthOptions = useMemo(() => buildMonthSelectorOptions(), []);

  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(defaultMonth);
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string | null>(null);
  const [compareLeftId, setCompareLeftId] = useState<string>('');
  const [compareRightId, setCompareRightId] = useState<string>('');
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const prevMonthKey = useMemo(() => getPreviousMonthKey(selectedMonthKey), [selectedMonthKey]);

  const liveCurrent = useMemo(() => {
    const { startDate, endDate } = getMonthDateBounds(selectedMonthKey);
    return computeCenterMetricsForRange(dataset, startDate, endDate);
  }, [dataset, selectedMonthKey]);

  const livePrevious = useMemo(() => {
    const { startDate, endDate } = getMonthDateBounds(prevMonthKey);
    return computeCenterMetricsForRange(dataset, startDate, endDate);
  }, [dataset, prevMonthKey]);

  const activeRuleEvaluations = useMemo(
    () =>
      evaluateAllCenterRules(
        rules.filter((r) => r.is_active),
        dataset,
        selectedMonthKey
      ),
    [rules, dataset, selectedMonthKey]
  );

  // Pick analysis to view: explicit selection -> latest for selectedMonthKey -> overall latest
  const displayedAnalysis = useMemo(() => {
    if (selectedAnalysisId) {
      const exact = analyses.find((a) => a.id === selectedAnalysisId);
      if (exact) return exact;
    }
    const forMonth = analyses.find((a) => a.month_key === selectedMonthKey);
    return forMonth || analyses[0] || null;
  }, [analyses, selectedAnalysisId, selectedMonthKey]);

  useEffect(() => {
    if (analyses.length >= 2) {
      if (!compareLeftId || !analyses.some((a) => a.id === compareLeftId)) {
        setCompareLeftId(analyses[0].id);
      }
      if (!compareRightId || !analyses.some((a) => a.id === compareRightId)) {
        setCompareRightId(analyses[1].id);
      }
    }
  }, [analyses, compareLeftId, compareRightId]);

  const compareLeft = analyses.find((a) => a.id === compareLeftId) || null;
  const compareRight = analyses.find((a) => a.id === compareRightId) || null;

  const handleAnalyzeMonth = async () => {
    setErrorMsg(null);
    setAnalyzing(true);
    try {
      const saved = await runAndSaveMonthlyAnalysis({
        monthKey: selectedMonthKey,
        dataset,
        rules,
        ownerId,
      });
      setSelectedAnalysisId(saved.id);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'تعذر تشغيل التحليل الشهري الآن، تأكد من اتصال الخادم.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDeleteAnalysis = (item: MonthlyCenterAnalysis) => {
    setErrorMsg(null);
    confirmDelete({
      label: 'تحليل الشهر',
      detail: 'الحذف نهائي ومش هينفع ترجعه.',
      onConfirm: async () => {
        setDeletingId(item.id);
        try {
          await deleteDoc(doc(db, 'monthly_analyses', item.id));
          if (selectedAnalysisId === item.id) {
            setSelectedAnalysisId(null);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `monthly_analyses/${item.id}`);
        } finally {
          setDeletingId(null);
        }
      },
    });
  };

  const metricRows: Array<{
    key: keyof MonthlyMetricsSnapshot;
    label: string;
    unit: string;
    invertGood?: boolean;
  }> = [
    { key: 'attendanceRate', label: 'نسبة الحضور', unit: '%' },
    { key: 'absenceCount', label: 'عدد الغياب', unit: 'حالة', invertGood: true },
    { key: 'monthlyRevenue', label: 'دخل الشهر', unit: 'ج.م' },
    { key: 'newStudentsCount', label: 'الطلبة الجدد', unit: 'طالب' },
    { key: 'droppedStudentsCount', label: 'الطلبة اللي سابوا', unit: 'طالب', invertGood: true },
    { key: 'teacherAvgSessions', label: 'متوسط حصص المدرس', unit: 'حصة' },
  ];

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header + Primary CTA */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-[#0F1E2E]">
                التحليل الشهري للسنتر
              </h2>
              <p className="text-xs text-[#64748B]">
                مقارنة أرقام الشهر الحالي بالشهر الماضي وأهداف القواعد، مع حفظ كل تحليل بتاريخه للمتابعة شهر بشهر.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl px-3 py-2">
            <Calendar className="w-4 h-4 text-[#0B3B32]" />
            <select
              value={selectedMonthKey}
              onChange={(e) => {
                setSelectedMonthKey(e.target.value);
                setSelectedAnalysisId(null);
              }}
              className="bg-transparent text-xs font-bold text-[#0F1E2E] focus:outline-none cursor-pointer"
            >
              {monthOptions.map((mk) => (
                <option key={mk} value={mk}>
                  {formatMonthKeyArabic(mk)} ({mk})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={analyzing}
            onClick={handleAnalyzeMonth}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B3B32] text-white text-sm font-bold hover:bg-[#092E27] disabled:opacity-60 transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-[#F5D08A]" />
            <span>{analyzing ? 'جاري تحليل الشهر...' : 'حلّل الشهر'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-xl px-4 py-3 text-xs flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold">تعذر إتمام تحليل الذكاء الاصطناعي — الأرقام المباشرة من القاعدة لا تزال ظاهرة بالأسفل:</p>
            <p>{errorMsg}</p>
          </div>
        </div>
      )}

      {/* Live Database Numbers for Selected Month vs Previous Month */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#0F1E2E]">
            أرقام قاعدة البيانات المباشرة — {formatMonthKeyArabic(selectedMonthKey)} مقابل{' '}
            {formatMonthKeyArabic(prevMonthKey)}
          </h3>
          <span className="text-[11px] text-[#64748B] font-mono tabular-nums">
            سجلات الحضور: {liveCurrent.metrics.attendanceRecordsCount} · الحصص:{' '}
            {liveCurrent.metrics.totalSessionsCount} · المعلمون: {liveCurrent.metrics.activeTeachersCount}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {metricRows.map((row) => {
            const curVal = Number(liveCurrent.metrics[row.key] || 0);
            const prevVal = Number(livePrevious.metrics[row.key] || 0);
            return (
              <div
                key={row.key}
                className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-1.5"
              >
                <p className="text-xs font-medium text-[#64748B]">{row.label}</p>
                <p className="text-2xl font-bold text-[#0F1E2E] font-mono tabular-nums">
                  {curVal.toLocaleString('en-US')}{' '}
                  <span className="text-xs font-sans font-normal text-[#64748B]">{row.unit}</span>
                </p>
                <DeltaTag
                  current={curVal}
                  previous={prevVal}
                  unit={row.unit}
                  invertGood={row.invertGood}
                />
              </div>
            );
          })}
        </div>

        {/* Per-teacher session count summary & Rules status */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-3">
            <h4 className="text-xs font-bold text-[#0F1E2E]">
              متوسط وعدد حصص كل مدرس ({formatMonthKeyArabic(selectedMonthKey)})
            </h4>
            {liveCurrent.teacherBreakdown.length === 0 ? (
              <p className="text-xs text-[#64748B]">لا توجد حصص مسجلة للمدرسين في هذا الشهر.</p>
            ) : (
              <div className="divide-y divide-[#E5E0D5]">
                {liveCurrent.teacherBreakdown.map((t) => (
                  <div
                    key={t.teacherId}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-[#0F1E2E]">{t.teacherName}</span>
                      <span className="text-[#64748B] mx-1.5">· {t.subject}</span>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-[#0B3B32]">
                      {t.sessionsCount} حصة
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-3">
            <h4 className="text-xs font-bold text-[#0F1E2E]">
              حالة القواعد والأهداف المفعّلة ({activeRuleEvaluations.length})
            </h4>
            {activeRuleEvaluations.length === 0 ? (
              <p className="text-xs text-[#64748B]">
                لا توجد قواعد مفعّلة حالياً. أضف قاعدة من شاشة «القواعد» لربطها بالتحليل.
              </p>
            ) : (
              <div className="divide-y divide-[#E5E0D5]">
                {activeRuleEvaluations.map((ev) => (
                  <div
                    key={ev.ruleId}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#0F1E2E] truncate">{ev.name}</p>
                      <p className="text-[11px] text-[#64748B]">
                        {CENTER_RULE_METRIC_LABELS[ev.metric].label} (
                        {CENTER_RULE_OPERATOR_LABELS[ev.operator]} {ev.threshold}) · الحالي:{' '}
                        <span className="font-mono tabular-nums font-bold text-[#0F1E2E]">
                          {ev.currentValue}
                        </span>
                      </p>
                    </div>
                    {ev.triggered ? (
                      <span className="inline-flex items-center gap-1 text-[#B91C1C] font-bold shrink-0">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        تجاوزت الحد
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#0D6E52] font-bold shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        مستقرة
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4-Part Structured Monthly AI Report */}
      {displayedAnalysis ? (
        <div className="bg-white border border-[#0B3B32]/30 rounded-2xl p-5 sm:p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E5E0D5]">
            <div>
              <p className="text-xs font-bold text-[#8A641E]">
                تقرير تحليل {formatMonthKeyArabic(displayedAnalysis.month_key)} (مقارنة بـ{' '}
                {formatMonthKeyArabic(displayedAnalysis.prev_month_key)})
              </p>
              <p className="text-xs text-[#64748B] font-mono tabular-nums mt-0.5">
                تاريخ الحفظ: {displayedAnalysis.analysis_date}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`px-3 py-1 rounded-lg border text-xs font-bold ${
                  CONFIDENCE_STYLE[displayedAnalysis.confidence_level]
                }`}
              >
                درجة الثقة: {displayedAnalysis.confidence_level}
              </span>
            </div>
          </div>

          {displayedAnalysis.insufficient_data && (
            <div className="bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-xl px-4 py-3 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                تنبيه من المحلل: البيانات المسجلة في أحد الشهرين أو كليهما غير كافية للجزم بالأسباب الكاملة.
              </span>
            </div>
          )}

          {/* 1. What Changed */}
          <section className="space-y-2">
            <h3 className="text-sm font-bold text-[#0B3B32]">
              ١. اللي اتغير بالأرقام مقارنة بالشهر اللي فات
            </h3>
            <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 text-sm text-[#0F1E2E] leading-relaxed whitespace-pre-line">
              {displayedAnalysis.changes_summary}
            </div>
          </section>

          {/* 2. Probable Cause & Confidence */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0B3B32]">
                ٢. السبب المحتمل ودرجة الثقة ({displayedAnalysis.confidence_level})
              </h3>
            </div>
            <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 text-sm text-[#0F1E2E] leading-relaxed whitespace-pre-line">
              {displayedAnalysis.probable_cause}
            </div>
          </section>

          {/* 3. Three Ordered Recommendations */}
          <section className="space-y-3">
            <h3 className="text-sm font-bold text-[#0B3B32]">
              ٣. تلات اقتراحات مرتبة بالتكلفة المتوقعة والأثر المتوقع
            </h3>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {displayedAnalysis.recommendations.map((rec, idx) => (
                <div
                  key={`${displayedAnalysis.id}_rec_${idx}`}
                  className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-[#0B3B32] text-[#F5D08A] text-xs font-bold font-mono flex items-center justify-center shrink-0">
                        {rec.rank || idx + 1}
                      </span>
                      <h4 className="text-sm font-bold text-[#0F1E2E] leading-snug">
                        {rec.title}
                      </h4>
                    </div>
                    <p className="text-xs text-[#4A5568] leading-relaxed">{rec.action}</p>
                  </div>

                  <div className="space-y-1.5 pt-3 border-t border-[#E5E0D5] text-[11px]">
                    <p className="text-[#0F1E2E]">
                      <span className="font-bold text-[#8A641E]">الرقم الداعم:</span>{' '}
                      {rec.supportingMetric}
                    </p>
                    <p className="text-[#0F1E2E]">
                      <span className="font-bold text-[#64748B]">التكلفة المتوقعة:</span>{' '}
                      {rec.estimatedCost}
                    </p>
                    <p className="text-[#0D6E52] font-semibold">
                      <span className="font-bold">الأثر المتوقع:</span> {rec.expectedImpact}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 4. One Single Metric to Watch Next Month */}
          <section className="space-y-2">
            <h3 className="text-sm font-bold text-[#0B3B32]">
              ٤. رقم واحد بس تتابعه الشهر الجاي
            </h3>
            <div className="bg-[#0B3B32] text-white rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 max-w-2xl">
                <div className="flex items-center gap-2">
                  <Target className="w-4 h-4 text-[#F5D08A]" />
                  <span className="text-sm font-bold text-[#F5D08A]">
                    {displayedAnalysis.next_month_metric.metricLabel}
                  </span>
                </div>
                <p className="text-xs text-[#E2E8F0] leading-relaxed">
                  {displayedAnalysis.next_month_metric.rationale}
                </p>
              </div>
              <div className="bg-white/10 border border-white/15 rounded-xl px-4 py-2.5 text-center shrink-0">
                <p className="text-[11px] text-[#E2E8F0]">المستهدف للشهر القادم</p>
                <p className="text-lg font-bold font-mono tabular-nums text-[#F5D08A]">
                  {displayedAnalysis.next_month_metric.targetValue}
                </p>
              </div>
            </div>
          </section>
        </div>
      ) : (
        <div className="bg-white border border-dashed border-[#CBD5E1] rounded-2xl p-8 text-center space-y-2">
          <Sparkles className="w-7 h-7 text-[#0B3B32] mx-auto" />
          <p className="text-sm font-bold text-[#0F1E2E]">
            لم يتم حفظ تحليل ذكي لـ {formatMonthKeyArabic(selectedMonthKey)} بعد
          </p>
          <p className="text-xs text-[#64748B]">
            اضغط على زر «حلّل الشهر» بالأعلى لإرسال المؤشرات الإجمالية وتخزين التقرير بتاريخ اليوم.
          </p>
        </div>
      )}

      {/* Historical Month-by-Month Comparison */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E0D5]">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#0B3B32]" />
            <h3 className="text-sm font-bold text-[#0F1E2E]">
              سجل التحليلات المحفوظة ومقارنة شهر بشهر ({analyses.length})
            </h3>
          </div>
        </div>

        {analyses.length === 0 ? (
          <p className="text-xs text-[#64748B]">
            سيظهر هنا كل تحليل يتم حفظه مع تاريخه لتتمكن من المقارنة شهر بشهر.
          </p>
        ) : (
          <>
            {analyses.length >= 2 && compareLeft && compareRight && (
              <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0F1E2E]">
                    <ArrowLeftRight className="w-4 h-4 text-[#0B3B32]" />
                    <span>مقارنة مباشرة بين تحليلين محفوظين:</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={compareLeftId}
                      onChange={(e) => setCompareLeftId(e.target.value)}
                      className="px-3 py-1.5 rounded-lg border border-[#E5E0D5] bg-white text-xs font-bold text-[#0F1E2E]"
                    >
                      {analyses.map((a) => (
                        <option key={a.id} value={a.id}>
                          {formatMonthKeyArabic(a.month_key)} — {a.analysis_date}
                        </option>
                      ))}
                    </select>
                    <span className="text-xs text-[#64748B]">مقابل</span>
                    <select
                      value={compareRightId}
                      onChange={(e) => setCompareRightId(e.target.value)}
                      className="px-3 py-1.5 rounded-lg border border-[#E5E0D5] bg-white text-xs font-bold text-[#0F1E2E]"
                    >
                      {analyses.map((a) => (
                        <option key={a.id} value={a.id}>
                          {formatMonthKeyArabic(a.month_key)} — {a.analysis_date}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#E5E0D5] text-[#64748B]">
                        <th className="py-2 px-3">المؤشر</th>
                        <th className="py-2 px-3">
                          {formatMonthKeyArabic(compareLeft.month_key)} ({compareLeft.analysis_date})
                        </th>
                        <th className="py-2 px-3">
                          {formatMonthKeyArabic(compareRight.month_key)} ({compareRight.analysis_date})
                        </th>
                        <th className="py-2 px-3">الفرق</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E0D5]">
                      {metricRows.map((m) => {
                        const valL = Number(compareLeft.current_metrics[m.key] || 0);
                        const valR = Number(compareRight.current_metrics[m.key] || 0);
                        const diff = Number((valL - valR).toFixed(1));
                        return (
                          <tr key={m.key}>
                            <td className="py-2 px-3 font-bold text-[#0F1E2E]">{m.label}</td>
                            <td className="py-2 px-3 font-mono tabular-nums">
                              {valL.toLocaleString('en-US')} {m.unit}
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums">
                              {valR.toLocaleString('en-US')} {m.unit}
                            </td>
                            <td className="py-2 px-3 font-mono tabular-nums font-bold">
                              {diff > 0 ? `+${diff}` : diff} {m.unit}
                            </td>
                          </tr>
                        );
                      })}
                      <tr>
                        <td className="py-2 px-3 font-bold text-[#0F1E2E]">درجة الثقة</td>
                        <td className="py-2 px-3">{compareLeft.confidence_level}</td>
                        <td className="py-2 px-3">{compareRight.confidence_level}</td>
                        <td className="py-2 px-3 text-[#64748B]">—</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-bold text-[#0F1E2E]">رقم المتابعة</td>
                        <td className="py-2 px-3">
                          {compareLeft.next_month_metric.metricLabel} (
                          {compareLeft.next_month_metric.targetValue})
                        </td>
                        <td className="py-2 px-3">
                          {compareRight.next_month_metric.metricLabel} (
                          {compareRight.next_month_metric.targetValue})
                        </td>
                        <td className="py-2 px-3 text-[#64748B]">—</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="divide-y divide-[#E5E0D5]">
              {analyses.map((item) => {
                const isSelected = displayedAnalysis?.id === item.id;
                return (
                  <div
                    key={item.id}
                    className={`py-3 px-3 rounded-xl flex flex-wrap items-center justify-between gap-3 ${
                      isSelected ? 'bg-[#FAF5EB]' : 'hover:bg-[#FAF8F5]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedAnalysisId(item.id)}
                      className="flex-1 min-w-0 text-right space-y-0.5 cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-[#0F1E2E]">
                          {formatMonthKeyArabic(item.month_key)} ({item.month_key})
                        </span>
                        <span className="font-mono text-[#64748B] tabular-nums">
                          {item.analysis_date}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-bold ${
                            CONFIDENCE_STYLE[item.confidence_level]
                          }`}
                        >
                          ثقة: {item.confidence_level}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#4A5568] font-mono tabular-nums">
                        حضور {item.current_metrics.attendanceRate}% · غياب{' '}
                        {item.current_metrics.absenceCount} · دخل{' '}
                        {item.current_metrics.monthlyRevenue.toLocaleString('en-US')} ج.م · متابعة:{' '}
                        {item.next_month_metric.metricLabel}
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={deletingId === item.id}
                      onClick={() => handleDeleteAnalysis(item)}
                      title="حذف التحليل"
                      className="p-1.5 rounded-lg border border-[#E5E0D5] bg-white text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
