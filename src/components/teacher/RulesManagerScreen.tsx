import React, { useMemo, useState } from 'react';
import { confirmDelete } from '../ConfirmDeleteDialog';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Lock,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  CENTER_RULE_METRIC_LABELS,
  CENTER_RULE_OPERATOR_LABELS,
  CENTER_RULE_PERIOD_LABELS,
  CENTER_RULE_SEVERITY_LABELS,
  createDocId,
  type CenterRule,
  type CenterRuleMetric,
  type CenterRuleOperator,
  type CenterRulePeriod,
  type CenterRuleSeverity,
} from '../../types';
import {
  evaluateAllCenterRules,
  getCurrentMonthKey,
  type CenterPeriodDatasetInput,
} from '../../utils/centerRulesAndAnalysisEngine';

interface RulesManagerScreenProps {
  rules: CenterRule[];
  dataset: CenterPeriodDatasetInput;
  ownerId: string;
}

const METRIC_OPTIONS: CenterRuleMetric[] = [
  'attendance_rate',
  'absence_count',
  'monthly_revenue',
  'new_students',
  'dropped_students',
  'teacher_avg_sessions',
];

const OPERATOR_OPTIONS: CenterRuleOperator[] = ['gt', 'lt', 'drop_pct'];
const PERIOD_OPTIONS: CenterRulePeriod[] = ['week', 'month'];
const SEVERITY_OPTIONS: CenterRuleSeverity[] = ['normal', 'important'];

interface RuleFormState {
  name: string;
  metric: CenterRuleMetric;
  operator: CenterRuleOperator;
  threshold: string;
  period: CenterRulePeriod;
  severity: CenterRuleSeverity;
}

const DEFAULT_FORM_STATE: RuleFormState = {
  name: '',
  metric: 'attendance_rate',
  operator: 'lt',
  threshold: '80',
  period: 'month',
  severity: 'important',
};

function formatRuleValue(value: number, metric: CenterRuleMetric): string {
  const unit = CENTER_RULE_METRIC_LABELS[metric].shortUnit;
  const formatted = Number.isInteger(value)
    ? value.toLocaleString('en-US')
    : value.toFixed(1);
  return `${formatted} ${unit}`;
}

export const RulesManagerScreen: React.FC<RulesManagerScreenProps> = ({
  rules,
  dataset,
  ownerId,
}) => {
  const [form, setForm] = useState<RuleFormState>(DEFAULT_FORM_STATE);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'closed' | 'triggered'>('all');

  const currentMonthKey = useMemo(() => getCurrentMonthKey(), []);

  const evaluations = useMemo(
    () => evaluateAllCenterRules(rules, dataset, currentMonthKey),
    [rules, dataset, currentMonthKey]
  );

  const evalByRuleId = useMemo(
    () => new Map(evaluations.map((item) => [item.ruleId, item])),
    [evaluations]
  );

  const stats = useMemo(() => {
    const total = rules.length;
    const active = rules.filter((r) => r.is_active).length;
    const closed = total - active;
    const triggered = evaluations.filter((e) => e.triggered).length;
    return { total, active, closed, triggered };
  }, [rules, evaluations]);

  const filteredRules = useMemo(() => {
    return [...rules]
      .sort((a, b) => {
        if (a.is_active !== b.is_active) return a.is_active ? -1 : 1;
        if (a.severity !== b.severity) return a.severity === 'important' ? -1 : 1;
        return a.name.localeCompare(b.name, 'ar');
      })
      .filter((r) => {
        if (statusFilter === 'active') return r.is_active;
        if (statusFilter === 'closed') return !r.is_active;
        if (statusFilter === 'triggered') return Boolean(evalByRuleId.get(r.id)?.triggered);
        return true;
      });
  }, [rules, statusFilter, evalByRuleId]);

  const startCreate = () => {
    setEditingRuleId(null);
    setForm(DEFAULT_FORM_STATE);
    setErrorMsg(null);
    setSuccessMsg(null);
    setShowForm(true);
  };

  const startEdit = (rule: CenterRule) => {
    setEditingRuleId(rule.id);
    setForm({
      name: rule.name,
      metric: rule.metric,
      operator: rule.operator,
      threshold: String(rule.threshold),
      period: rule.period,
      severity: rule.severity,
    });
    setErrorMsg(null);
    setSuccessMsg(null);
    setShowForm(true);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanName = form.name.trim().slice(0, 140);
    if (!cleanName) {
      setErrorMsg('يرجى كتابة اسم واضح للقاعدة.');
      return;
    }

    const numericThreshold = Number(form.threshold);
    if (!Number.isFinite(numericThreshold)) {
      setErrorMsg('يرجى إدخال قيمة رقمية صالحة للحد.');
      return;
    }

    if (form.operator === 'drop_pct' && (numericThreshold <= 0 || numericThreshold > 100)) {
      setErrorMsg('نسبة الانخفاض يجب أن تكون بين 1 و 100.');
      return;
    }

    setSaving(true);
    try {
      if (editingRuleId) {
        await updateDoc(doc(db, 'rules', editingRuleId), {
          name: cleanName,
          metric: form.metric,
          operator: form.operator,
          threshold: numericThreshold,
          period: form.period,
          severity: form.severity,
          updated_at: serverTimestamp(),
        });
        setSuccessMsg(`تم تحديث القاعدة «${cleanName}» بنجاح.`);
      } else {
        const ruleId = createDocId('rul');
        await setDoc(doc(db, 'rules', ruleId), {
          id: ruleId,
          name: cleanName,
          metric: form.metric,
          operator: form.operator,
          threshold: numericThreshold,
          period: form.period,
          severity: form.severity,
          is_active: true,
          owner_id: ownerId,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
        setSuccessMsg(`تم إضافة القاعدة «${cleanName}» وتفعيلها.`);
      }
      setShowForm(false);
      setEditingRuleId(null);
      setForm(DEFAULT_FORM_STATE);
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          editingRuleId ? OperationType.UPDATE : OperationType.CREATE,
          editingRuleId ? `rules/${editingRuleId}` : 'rules'
        );
      } catch (formatted) {
        setErrorMsg(formatted instanceof Error ? formatted.message : 'تعذر حفظ القاعدة.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (rule: CenterRule) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setTogglingId(rule.id);
    try {
      const nextActive = !rule.is_active;
      await updateDoc(doc(db, 'rules', rule.id), {
        is_active: nextActive,
        updated_at: serverTimestamp(),
      });
      setSuccessMsg(
        nextActive
          ? `تم فتح وتفعيل القاعدة «${rule.name}».`
          : `تم إقفال القاعدة «${rule.name}» مؤقتاً.`
      );
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `rules/${rule.id}`);
      } catch (formatted) {
        setErrorMsg(formatted instanceof Error ? formatted.message : 'تعذر تغيير حالة القاعدة.');
      }
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeleteRule = async (rule: CenterRule) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setDeletingId(rule.id);
    try {
      confirmDelete({
        label: `القاعدة`,
        detail: 'ده من إعدادات السنتر، محتاج كلمة المرور الأمنية، والحذف نهائي.',
        requirePassword: true,
        onConfirm: async () => { await doc(db, 'rules', rule.id); },
      });
      setSuccessMsg(`تم حذف القاعدة «${rule.name}».`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `rules/${rule.id}`);
      } catch (formatted) {
        setErrorMsg(formatted instanceof Error ? formatted.message : 'تعذر حذف القاعدة.');
      }
    } finally {
      setDeletingId(null);
    }
  };

  const selectedUnit =
    form.operator === 'drop_pct' ? '%' : CENTER_RULE_METRIC_LABELS[form.metric].unit;

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-[#0F1E2E]">
                القواعد والأهداف التشغيلية
              </h2>
              <p className="text-xs text-[#64748B]">
                أنشئ قواعد مراقبة مخصصة لأرقام السنتر بدون كود، وعدّلها أو اقفلها في أي وقت.
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={startCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B3B32] text-white text-sm font-bold hover:bg-[#092E27] transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4 text-[#F5D08A]" />
          <span>إضافة قاعدة جديدة</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4">
          <p className="text-xs font-medium text-[#64748B]">إجمالي القواعد</p>
          <p className="text-2xl font-bold text-[#0F1E2E] font-mono tabular-nums mt-1">
            {stats.total}
          </p>
        </div>
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4">
          <p className="text-xs font-medium text-[#64748B]">قواعد مفعّلة</p>
          <p className="text-2xl font-bold text-[#0D6E52] font-mono tabular-nums mt-1">
            {stats.active}
          </p>
        </div>
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4">
          <p className="text-xs font-medium text-[#64748B]">تجاوزت الحد الآن</p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              stats.triggered > 0 ? 'text-[#B91C1C]' : 'text-[#0F1E2E]'
            }`}
          >
            {stats.triggered}
          </p>
        </div>
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4">
          <p className="text-xs font-medium text-[#64748B]">قواعد مقفولة</p>
          <p className="text-2xl font-bold text-[#64748B] font-mono tabular-nums mt-1">
            {stats.closed}
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="p-1 hover:bg-[#FEE2E2] rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {successMsg && (
        <div className="bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="p-1 hover:bg-[#D1FAE5] rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* No-code Rule Builder Form */}
      {showForm && (
        <form
          onSubmit={handleSaveRule}
          className="bg-white border border-[#0B3B32]/30 rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-[#E5E0D5] pb-3">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                {editingRuleId ? 'تعديل القاعدة' : 'إنشاء قاعدة جديدة'}
              </h3>
              <p className="text-xs text-[#64748B]">
                تُقرأ القواعد المفعّلة تلقائياً في شاشة «التحليل» لمقارنتها مع أرقام الشهر.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingRuleId(null);
              }}
              className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#FAF8F5] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 space-y-1.5">
              <label className="block text-xs font-bold text-[#0F1E2E]">اسم القاعدة</label>
              <input
                type="text"
                required
                maxLength={140}
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="مثال: تنبيه انخفاض نسبة الحضور الشهرية"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E0D5] bg-[#FAF8F5] text-sm text-[#0F1E2E] focus:outline-none focus:border-[#0B3B32]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#0F1E2E]">مستوى التنبيه</label>
              <select
                value={form.severity}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    severity: e.target.value as CenterRuleSeverity,
                  }))
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E0D5] bg-[#FAF8F5] text-sm text-[#0F1E2E] focus:outline-none focus:border-[#0B3B32]"
              >
                {SEVERITY_OPTIONS.map((sev) => (
                  <option key={sev} value={sev}>
                    {CENTER_RULE_SEVERITY_LABELS[sev]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#0F1E2E]">الرقم المتابع</label>
              <select
                value={form.metric}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    metric: e.target.value as CenterRuleMetric,
                  }))
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E0D5] bg-[#FAF8F5] text-sm text-[#0F1E2E] focus:outline-none focus:border-[#0B3B32]"
              >
                {METRIC_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {CENTER_RULE_METRIC_LABELS[m].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#0F1E2E]">العملية</label>
              <select
                value={form.operator}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    operator: e.target.value as CenterRuleOperator,
                  }))
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E0D5] bg-[#FAF8F5] text-sm text-[#0F1E2E] focus:outline-none focus:border-[#0B3B32]"
              >
                {OPERATOR_OPTIONS.map((op) => (
                  <option key={op} value={op}>
                    {CENTER_RULE_OPERATOR_LABELS[op]}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#0F1E2E]">
                  الحد ({selectedUnit})
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={form.threshold}
                  onChange={(e) => setForm((prev) => ({ ...prev, threshold: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E0D5] bg-[#FAF8F5] text-sm font-mono tabular-nums text-[#0F1E2E] focus:outline-none focus:border-[#0B3B32]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#0F1E2E]">الفترة</label>
                <select
                  value={form.period}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      period: e.target.value as CenterRulePeriod,
                    }))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E0D5] bg-[#FAF8F5] text-sm text-[#0F1E2E] focus:outline-none focus:border-[#0B3B32]"
                >
                  {PERIOD_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      {CENTER_RULE_PERIOD_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#E5E0D5]">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingRuleId(null);
              }}
              className="px-4 py-2 rounded-xl border border-[#E5E0D5] text-xs font-bold text-[#4A5568] hover:bg-[#FAF8F5] cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#0B3B32] text-white text-xs font-bold hover:bg-[#092E27] disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'جاري الحفظ...' : editingRuleId ? 'حفظ التعديلات' : 'حفظ وتفعيل القاعدة'}
            </button>
          </div>
        </form>
      )}

      {/* Rules List & Filter */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3 bg-[#FAF8F5]">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'all' as const, label: `الكل (${stats.total})` },
              { id: 'active' as const, label: `مفعّلة (${stats.active})` },
              { id: 'triggered' as const, label: `تجاوزت الحد (${stats.triggered})` },
              { id: 'closed' as const, label: `مقفولة (${stats.closed})` },
            ].map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0B3B32] text-white'
                      : 'bg-white border border-[#E5E0D5] text-[#4A5568] hover:border-[#9E7221]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-[#64748B]">
            التقييم الحي يتم على أرقام الأسبوع الأخير والشهر الحالي ({currentMonthKey})
          </p>
        </div>

        {filteredRules.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-bold text-[#0F1E2E]">لا توجد قواعد مسجلة في هذا التصنيف</p>
            <p className="text-xs text-[#64748B]">
              اضغط على «إضافة قاعدة جديدة» لتحديد الحد الذي تريد متابعته في السنتر.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-[#E5E0D5] bg-[#FAF8F5]/60 text-[11px] font-bold text-[#64748B]">
                  <th className="py-3 px-4">القاعدة</th>
                  <th className="py-3 px-4">الشرط والفترة</th>
                  <th className="py-3 px-4">الأهمية</th>
                  <th className="py-3 px-4">القراءة الحالية من البيانات</th>
                  <th className="py-3 px-4">الحالة</th>
                  <th className="py-3 px-4 text-left">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E0D5] text-xs">
                {filteredRules.map((rule) => {
                  const evalItem = evalByRuleId.get(rule.id);
                  const currentText = evalItem
                    ? formatRuleValue(evalItem.currentValue, rule.metric)
                    : '—';
                  const prevText = evalItem
                    ? formatRuleValue(evalItem.previousValue, rule.metric)
                    : '—';
                  const thresholdUnit =
                    rule.operator === 'drop_pct'
                      ? '%'
                      : CENTER_RULE_METRIC_LABELS[rule.metric].shortUnit;

                  return (
                    <tr
                      key={rule.id}
                      className={rule.is_active ? 'bg-white' : 'bg-[#FAF8F5]/70 opacity-75'}
                    >
                      <td className="py-3.5 px-4 font-bold text-[#0F1E2E]">{rule.name}</td>
                      <td className="py-3.5 px-4 text-[#4A5568]">
                        <span>{CENTER_RULE_METRIC_LABELS[rule.metric].label}</span>
                        <span className="mx-1.5 text-[#94A3B8]">·</span>
                        <span>{CENTER_RULE_OPERATOR_LABELS[rule.operator]}</span>
                        <span className="mx-1 font-mono font-bold text-[#0F1E2E] tabular-nums">
                          {rule.threshold.toLocaleString('en-US')} {thresholdUnit}
                        </span>
                        <span className="mx-1.5 text-[#94A3B8]">·</span>
                        <span>كل {CENTER_RULE_PERIOD_LABELS[rule.period]}</span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`font-bold ${
                            rule.severity === 'important' ? 'text-[#B45309]' : 'text-[#4A5568]'
                          }`}
                        >
                          {CENTER_RULE_SEVERITY_LABELS[rule.severity]}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums">
                        <div className="font-bold text-[#0F1E2E]">الحالي: {currentText}</div>
                        <div className="text-[11px] text-[#64748B]">السابق: {prevText}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        {!rule.is_active ? (
                          <span className="inline-flex items-center gap-1 text-[#64748B] font-semibold">
                            <Lock className="w-3.5 h-3.5" />
                            مقفولة
                          </span>
                        ) : evalItem?.triggered ? (
                          <span className="inline-flex items-center gap-1 text-[#B91C1C] font-bold">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            تجاوزت الحد
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#0D6E52] font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            ضمن النطاق
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={togglingId === rule.id}
                            onClick={() => handleToggleActive(rule)}
                            title={rule.is_active ? 'قفل القاعدة' : 'تفعيل القاعدة'}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5E0D5] bg-white text-[11px] font-bold text-[#0F1E2E] hover:border-[#0B3B32] cursor-pointer"
                          >
                            {rule.is_active ? (
                              <>
                                <Lock className="w-3.5 h-3.5 text-[#B45309]" />
                                <span>اقفل</span>
                              </>
                            ) : (
                              <>
                                <Unlock className="w-3.5 h-3.5 text-[#0D6E52]" />
                                <span>فعّل</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => startEdit(rule)}
                            title="تعديل"
                            className="p-1.5 rounded-lg border border-[#E5E0D5] bg-white text-[#4A5568] hover:text-[#0B3B32] hover:border-[#0B3B32] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            disabled={deletingId === rule.id}
                            onClick={() => handleDeleteRule(rule)}
                            title="حذف"
                            className="p-1.5 rounded-lg border border-[#E5E0D5] bg-white text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
