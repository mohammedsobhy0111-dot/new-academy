import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  Bell,
  Check,
  Copy,
  Eye,
  EyeOff,
  MessageCircle,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  ABSENCE_ALERT_STATUSES,
  buildWhatsAppUrl,
  studentBelongsToTeacher,
  type AbsenceAlert,
  type AbsenceAlertLifecycleStatus,
  type ClassGroup,
  type ClassSession,
  type NormalizedAttendance,
  type NormalizedSession,
  type ResolvedCenterAssistantConfig,
  type Student,
  type TeacherProfile,
} from '../../types';
import { renderAssistantTemplate, resolveAssistantConfig } from '../../utils/assistantConfig';
import {
  get14DayPeriodWindow,
  reconcile14DayAbsenceAlerts,
  requestAbsenceMessageFromServer,
} from '../../utils/absenceAlertsEngine';
import type { ScopedTeacherContext } from './TeachersRosterManager';

interface AbsenceAlertsScreenProps {
  alerts: AbsenceAlert[];
  normalizedSessions: NormalizedSession[];
  normalizedAttendance: NormalizedAttendance[];
  classSessions: ClassSession[];
  students: Student[];
  groups: ClassGroup[];
  teacherProfiles: TeacherProfile[];
  scopedTeacher: ScopedTeacherContext | null;
  isCenterAdmin: boolean;
  assistantConfig?: ResolvedCenterAssistantConfig;
  ownerId: string;
}

const STATUS_STYLE: Record<
  AbsenceAlertLifecycleStatus,
  { badge: string; dot: string }
> = {
  جديد: {
    badge: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
    dot: 'bg-[#B91C1C]',
  },
  'تم التواصل': {
    badge: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
    dot: 'bg-[#D97706]',
  },
  مقفول: {
    badge: 'bg-[#ECFDF5] text-[#0D6E52] border-[#A7F3D0]',
    dot: 'bg-[#0D6E52]',
  },
};

export const AbsenceAlertsScreen: React.FC<AbsenceAlertsScreenProps> = ({
  alerts,
  normalizedSessions,
  normalizedAttendance,
  classSessions,
  students,
  groups,
  teacherProfiles,
  scopedTeacher,
  isCenterAdmin,
  assistantConfig,
  ownerId,
}) => {
  const cfg = useMemo(() => assistantConfig || resolveAssistantConfig(null), [assistantConfig]);
  const [statusFilter, setStatusFilter] = useState<'الكل' | AbsenceAlertLifecycleStatus>('الكل');
  const [searchQuery, setSearchQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [aiWarning, setAiWarning] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [retryingAiId, setRetryingAiId] = useState<string | null>(null);
  const [expandedMessageIds, setExpandedMessageIds] = useState<Record<string, boolean>>({});

  const inFlightRef = useRef(false);
  const lastScanSignatureRef = useRef<string>('');

  const { periodStart, periodEnd } = useMemo(
    () => get14DayPeriodWindow(undefined, cfg.absencePeriodDays),
    [cfg.absencePeriodDays]
  );

  const studentMap = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  const teacherMap = useMemo(
    () => new Map(teacherProfiles.map((tp) => [tp.id, tp])),
    [teacherProfiles]
  );

  // Scoped alerts: admin sees all; teacher sees strictly their own students/teacher_id
  const roleScopedAlerts = useMemo(() => {
    const absenceOnly = alerts.filter(
      (a) => a.type === 'absence' || a.type === 'غياب'
    );

    const filtered =
      isCenterAdmin && !scopedTeacher
        ? absenceOnly
        : absenceOnly.filter((a) => {
            if (scopedTeacher && a.teacher_id === scopedTeacher.id) return true;
            const st = studentMap.get(a.student_id);
            if (st && scopedTeacher) {
              return studentBelongsToTeacher(st, scopedTeacher.id);
            }
            return !scopedTeacher;
          });

    return [...filtered].sort((a, b) => {
      const statusOrder: Record<AbsenceAlertLifecycleStatus, number> = {
        جديد: 0,
        'تم التواصل': 1,
        مقفول: 2,
      };
      const orderDiff = (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9);
      if (orderDiff !== 0) return orderDiff;
      const latestA = a.dates?.[a.dates.length - 1] || '';
      const latestB = b.dates?.[b.dates.length - 1] || '';
      if (latestB !== latestA) return latestB.localeCompare(latestA);
      return (b.absence_count || 0) - (a.absence_count || 0);
    });
  }, [alerts, isCenterAdmin, scopedTeacher, studentMap]);

  // Signature representing attendance state in the 14-day window so opening/updating runs cleanly once
  const scanSignature = useMemo(() => {
    const sessSig = normalizedSessions
      .filter((s) => s.date >= periodStart && s.date <= periodEnd)
      .map((s) => `${s.id}:${s.date}:${s.status}`)
      .sort()
      .join('|');
    const attSig = normalizedAttendance
      .filter((a) => a.status === 'غايب')
      .map((a) => `${a.session_id}:${a.student_id}:${a.status}`)
      .sort()
      .join('|');
    const csSig = classSessions
      .filter((cs) => cs.sessionDate >= periodStart && cs.sessionDate <= periodEnd)
      .map((cs) => {
        const absentIds = cs.entries
          .filter((e) => e.attendance === 'غاب')
          .map((e) => e.studentId)
          .sort()
          .join(',');
        return `${cs.id}:${cs.sessionDate}:${absentIds}`;
      })
      .sort()
      .join('|');
    const scopeKey = scopedTeacher?.id || (isCenterAdmin ? 'admin' : 'scoped');
    const cfgKey = [
      cfg.enableAttendanceAlerts ? 1 : 0,
      cfg.absenceThreshold,
      cfg.absencePeriodDays,
      cfg.consecutiveAbsenceAlertEnabled ? 1 : 0,
      cfg.consecutiveAbsenceThreshold,
      cfg.messageMode,
      cfg.recipientScope,
    ].join(',');
    return `${scopeKey}::${cfgKey}::${periodStart}..${periodEnd}::${sessSig}::${attSig}::${csSig}`;
  }, [
    normalizedSessions,
    normalizedAttendance,
    classSessions,
    periodStart,
    periodEnd,
    scopedTeacher?.id,
    isCenterAdmin,
    cfg,
  ]);

  const runScan = useCallback(
    async (force = false) => {
      if (inFlightRef.current) return;
      if (!force && lastScanSignatureRef.current === scanSignature) return;
      if (!cfg.enableAttendanceAlerts) {
        lastScanSignatureRef.current = scanSignature;
        return;
      }

      inFlightRef.current = true;
      lastScanSignatureRef.current = scanSignature;
      setScanning(true);
      setAiWarning(null);

      try {
        const res = await reconcile14DayAbsenceAlerts({
          normalizedSessions,
          normalizedAttendance,
          classSessions,
          existingAlerts: alerts,
          students,
          groups,
          teacherProfiles,
          scopedTeacherId: scopedTeacher?.id || null,
          ownerId,
          assistantConfig: cfg,
        });

        if (res.aiFailedCount > 0) {
          setAiWarning(
            'تعذر كتابة رسالة الذكاء الاصطناعي لبعض التنبيهات (تم عرض التنبيه بالأرقام دون إيقاف الشاشة).'
          );
        }

        if (res.createdCount > 0 || res.updatedCount > 0) {
          const parts: string[] = [];
          if (res.createdCount > 0) parts.push(`تم إنشاء ${res.createdCount} تنبيه جديد`);
          if (res.updatedCount > 0) parts.push(`تم تحديث ${res.updatedCount} تنبيه مفتوح`);
          setScanNotice(parts.join(' · '));
        } else if (force) {
          setScanNotice(`تم فحص غياب آخر ${cfg.absencePeriodDays} يوم — كل التنبيهات محدثة.`);
        }
      } catch (err) {
        // Non-blocking: keep screen working even if sync encounters an issue
        const msg = err instanceof Error ? err.message : '';
        if (msg) {
          setAiWarning(`ملاحظة أثناء الفحص: ${msg}`);
        }
      } finally {
        inFlightRef.current = false;
        setScanning(false);
      }
    },
    [
      scanSignature,
      normalizedSessions,
      normalizedAttendance,
      classSessions,
      alerts,
      students,
      groups,
      teacherProfiles,
      scopedTeacher?.id,
      ownerId,
      cfg,
    ]
  );

  // Trigger 14-day absence computation automatically when the screen opens
  useEffect(() => {
    void runScan(false);
  }, [runScan]);

  const statusCounts = useMemo(() => {
    const counts = {
      الكل: roleScopedAlerts.length,
      جديد: 0,
      'تم التواصل': 0,
      مقفول: 0,
    };
    roleScopedAlerts.forEach((a) => {
      if (a.status in counts) {
        counts[a.status] += 1;
      }
    });
    return counts;
  }, [roleScopedAlerts]);

  const visibleAlerts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return roleScopedAlerts.filter((a) => {
      const matchStatus = statusFilter === 'الكل' || a.status === statusFilter;
      if (!matchStatus) return false;
      if (!q) return true;
      const st = studentMap.get(a.student_id);
      const displayName = (a.student_name || st?.fullName || '').toLowerCase();
      const grp = groupMap.get(a.group_id);
      const groupTitle = (a.group_name || grp?.title || st?.groupName || '').toLowerCase();
      return displayName.includes(q) || groupTitle.includes(q);
    });
  }, [roleScopedAlerts, statusFilter, searchQuery, studentMap, groupMap]);

  const handleStatusChange = async (
    alert: AbsenceAlert,
    nextStatus: AbsenceAlertLifecycleStatus
  ) => {
    if (alert.status === nextStatus) return;
    setUpdatingStatusId(alert.id);
    const path = `alerts/${alert.id}`;
    try {
      await updateDoc(doc(db, 'alerts', alert.id), {
        status: nextStatus,
        updated_at: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleCopyMessage = async (alert: AbsenceAlert) => {
    const text = (alert.message || '').trim();
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopiedId(alert.id);
    setTimeout(() => setCopiedId((prev) => (prev === alert.id ? null : prev)), 2000);
  };

  const handleRetryAiMessage = async (alert: AbsenceAlert) => {
    if (retryingAiId) return;
    setRetryingAiId(alert.id);
    setAiWarning(null);
    const st = studentMap.get(alert.student_id);
    const grp = groupMap.get(alert.group_id);
    const prof = teacherMap.get(alert.teacher_id);

    const studentName = alert.student_name || st?.fullName || '';
    const groupName = alert.group_name || grp?.title || st?.groupName || '';
    const teacherName = alert.teacher_name || prof?.name || '';

    let resolvedMsg: string;
    if (cfg.messageMode === 'template') {
      resolvedMsg = renderAssistantTemplate(cfg.messageTemplate, {
        studentName,
        count: alert.absence_count,
        ruleTitle: 'الغياب',
        groupName,
        teacherName,
        periodDays: cfg.absencePeriodDays,
        dates: alert.dates,
        threshold: cfg.absenceThreshold,
        gradeLevel: st?.gradeLevel || '',
      });
    } else {
      const aiRes = await requestAbsenceMessageFromServer({
        studentName,
        groupName,
        teacherName,
        absenceCount: alert.absence_count,
        dates: alert.dates,
      });

      if (!aiRes.ok) {
        setAiWarning(`تعذر توليد الرسالة حالياً: ${aiRes.error}`);
        setRetryingAiId(null);
        return;
      }
      resolvedMsg = aiRes.message;
    }

    try {
      await updateDoc(doc(db, 'alerts', alert.id), {
        message: resolvedMsg.slice(0, 1500),
        ai_status: 'ok',
        updated_at: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `alerts/${alert.id}`);
    } finally {
      setRetryingAiId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold text-[#0F1E2E]">التنبيهات</h1>
            <p className="text-xs text-[#64748B] mt-1">
              {cfg.enableAttendanceAlerts
                ? `متابعة الغياب خلال آخر ${cfg.absencePeriodDays} يوم (${periodStart} ← ${periodEnd}) · يظهر التنبيه عند ${cfg.absenceThreshold} غيابات فأكثر${
                    cfg.consecutiveAbsenceAlertEnabled
                      ? ` أو ${cfg.consecutiveAbsenceThreshold} حصص متتالية`
                      : ''
                  } · ${
                    cfg.recipientScope === 'manager_only'
                      ? 'متابعة داخلية للمدير فقط.'
                      : 'النسخ يدوي بدون إرسال تلقائي.'
                  }`
                : 'تنبيهات الغياب متوقفة حالياً من إعدادات مساعد السنتر (لن تصدر تنبيهات جديدة).'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void runScan(true)}
          disabled={scanning || !cfg.enableAttendanceAlerts}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0B3B32] text-white text-xs font-semibold rounded-xl hover:bg-[#134E42] disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} />
          <span>{scanning ? 'جاري فحص الغياب...' : `تحديث فحص الـ ${cfg.absencePeriodDays} يوم`}</span>
        </button>
      </div>

      {/* Notices (non-blocking) */}
      {scanNotice && (
        <div className="bg-[#ECFDF5] border border-[#A7F3D0] text-[#0D6E52] rounded-xl px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-2">
          <span>{scanNotice}</span>
          <button
            type="button"
            onClick={() => setScanNotice(null)}
            className="text-[#0D6E52] hover:underline font-semibold cursor-pointer"
          >
            إخفاء
          </button>
        </div>
      )}

      {aiWarning && (
        <div className="bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-xl px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" />
            <span>{aiWarning}</span>
          </div>
          <button
            type="button"
            onClick={() => setAiWarning(null)}
            className="text-[#92400E] hover:underline font-semibold shrink-0 cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Filters & Search */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['الكل', ...ABSENCE_ALERT_STATUSES] as const).map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-2 ${
                  active
                    ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                    : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                }`}
              >
                <span>{st}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded ${
                    active ? 'bg-white/15 text-[#F5D08A]' : 'bg-white text-[#4A5568]'
                  }`}
                >
                  {statusCounts[st]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[#64748B] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث بالاسم..."
            className="w-full pr-9 pl-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-xl text-xs text-[#0F1E2E] focus:outline-none focus:border-[#0B3B32]"
          />
        </div>
      </div>

      {/* Table / Empty State */}
      {visibleAlerts.length === 0 ? (
        <div className="bg-white border border-[#E5E0D5] rounded-2xl py-16 px-6 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-xl bg-[#FAF8F5] border border-[#E5E0D5] text-[#64748B] flex items-center justify-center">
            <Bell className="w-5 h-5" />
          </div>
          <p className="font-display text-lg font-bold text-[#0F1E2E]">
            مفيش تنبيهات غياب دلوقتي
          </p>
          <p className="text-xs text-[#64748B]">
            {roleScopedAlerts.length > 0
              ? 'لا توجد نتائج مطابقة للبحث أو حالة الفلتر المختارة.'
              : cfg.enableAttendanceAlerts
              ? `عند تسجيل ${cfg.absenceThreshold} غيابات أو أكثر لأي طالب خلال آخر ${cfg.absencePeriodDays} يوم سيظهر التنبيه هنا تلقائياً.`
              : 'تنبيهات الغياب متوقفة حالياً من إعدادات مساعد السنتر.'}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E5E0D5] rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-[#FAF8F5] border-b border-[#E5E0D5] text-[11px] font-bold text-[#4A5568]">
                  <th className="py-3.5 px-4">اسم الطالب</th>
                  <th className="py-3.5 px-4">الجروب</th>
                  <th className="py-3.5 px-4">عدد الغياب</th>
                  <th className="py-3.5 px-4">آخر تاريخ</th>
                  <th className="py-3.5 px-4">حالة التنبيه</th>
                  <th className="py-3.5 px-4">رسالة ولي الأمر</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E0D5] text-xs">
                {visibleAlerts.map((alert) => {
                  const st = studentMap.get(alert.student_id);
                  const grp = groupMap.get(alert.group_id);
                  const prof = teacherMap.get(alert.teacher_id);

                  const studentName = alert.student_name || st?.fullName || 'طالب';
                  const groupName = alert.group_name || grp?.title || st?.groupName || '—';
                  const teacherName = alert.teacher_name || prof?.name || '';
                  const dates = Array.isArray(alert.dates) ? alert.dates : [];
                  const latestDate = dates.length > 0 ? dates[dates.length - 1] : '—';
                  const hasMsg = Boolean(alert.message && alert.message.trim());
                  const isExpanded = Boolean(expandedMessageIds[alert.id]);
                  const style = STATUS_STYLE[alert.status] || STATUS_STYLE['جديد'];

                  return (
                    <React.Fragment key={alert.id}>
                      <tr className="hover:bg-[#FAF8F5]/60 transition-colors align-top">
                        <td className="py-3.5 px-4">
                          <p className="font-bold text-[#0F1E2E]">{studentName}</p>
                          {teacherName && (
                            <p className="text-[11px] text-[#64748B] mt-0.5">{teacherName}</p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-[#334155] font-medium">
                          {groupName}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] font-mono font-bold tabular-nums">
                            {alert.absence_count}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-mono font-semibold text-[#0F1E2E] tabular-nums">
                            {latestDate}
                          </p>
                          {dates.length > 1 && (
                            <p className="text-[11px] text-[#64748B] font-mono mt-0.5 tabular-nums">
                              {dates.join(' · ')}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="inline-flex items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] font-semibold ${style.badge}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
                              <select
                                value={alert.status}
                                disabled={updatingStatusId === alert.id}
                                onChange={(e) =>
                                  void handleStatusChange(
                                    alert,
                                    e.target.value as AbsenceAlertLifecycleStatus
                                  )
                                }
                                aria-label={`حالة التنبيه للطالب ${studentName}`}
                                className="bg-transparent focus:outline-none cursor-pointer font-semibold"
                              >
                                {ABSENCE_ALERT_STATUSES.map((sOpt) => (
                                  <option key={sOpt} value={sOpt} className="text-[#0F1E2E]">
                                    {sOpt}
                                  </option>
                                ))}
                              </select>
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap items-center gap-2">
                            {hasMsg ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyMessage(alert)}
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                    copiedId === alert.id
                                      ? 'bg-[#0D6E52] text-white'
                                      : 'bg-[#0B3B32] text-white hover:bg-[#134E42]'
                                  }`}
                                >
                                  {copiedId === alert.id ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                  <span>
                                    {copiedId === alert.id ? 'تم النسخ' : 'نسخ الرسالة'}
                                  </span>
                                </button>
                                {(() => {
                                  const parentPhone = st?.parentPhone || '';
                                  if (!parentPhone) return null;
                                  return (
                                    <a
                                      href={buildWhatsAppUrl(parentPhone, alert.message || '')}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={() => {
                                        if (alert.status === 'جديد') {
                                          void handleStatusChange(alert, 'تم التواصل');
                                        }
                                      }}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D6E52] text-white text-xs font-bold hover:bg-[#0B5942] transition-colors cursor-pointer"
                                      title="إرسال الرسالة الجاهزة لولي الأمر على واتساب"
                                    >
                                      <MessageCircle className="w-3.5 h-3.5" />
                                      <span>إرسال واتساب</span>
                                    </a>
                                  );
                                })()}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedMessageIds((prev) => ({
                                      ...prev,
                                      [alert.id]: !prev[alert.id],
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D8D1C4] bg-[#FAF8F5] text-[#334155] text-[11px] font-semibold hover:border-[#9E7221] cursor-pointer"
                                >
                                  {isExpanded ? (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                  <span>{isExpanded ? 'إخفاء النص' : 'عرض النص'}</span>
                                </button>
                              </>
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11px] text-[#64748B]">
                                  متاح بالأرقام بدون رسالة
                                </span>
                                <button
                                  type="button"
                                  disabled={retryingAiId === alert.id}
                                  onClick={() => void handleRetryAiMessage(alert)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D8D1C4] bg-[#FAF8F5] text-[#0B3B32] text-[11px] font-semibold hover:border-[#0B3B32] disabled:opacity-50 cursor-pointer"
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                  <span>
                                    {retryingAiId === alert.id ? 'جاري التوليد...' : 'توليد الرسالة'}
                                  </span>
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                      {hasMsg && isExpanded && (
                        <tr className="bg-[#FAF8F5]">
                          <td colSpan={6} className="px-4 py-3 border-t border-dashed border-[#E5E0D5]">
                            <p className="text-[11px] font-semibold text-[#8A641E] mb-1">
                              نص الرسالة المقترح (للنسخ اليدوي فقط):
                            </p>
                            <p className="text-xs text-[#0F1E2E] whitespace-pre-line leading-relaxed bg-white border border-[#E5E0D5] rounded-xl p-3">
                              {alert.message}
                            </p>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
