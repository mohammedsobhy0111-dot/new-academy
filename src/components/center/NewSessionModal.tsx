import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  QrCode,
  Settings2,
  X,
  Zap,
} from 'lucide-react';
import { useCenterStore } from '../../context/CenterStoreContext';
import {
  DEFAULT_CENTER_AUTOMATION_RULES,
  calcPct,
  type CenterActivityStatus,
  type CenterAttendanceStatus,
  type CenterAutomationRules,
  type CenterHomeworkStatus,
  type CenterRecitationStatus,
  type CenterSession,
  type CenterSessionEntry,
  type TermName,
} from '../../types/center';
import { evaluateSessionEntriesWithRules } from '../../utils/centerAnalyticsEngine';

interface NewSessionModalProps {
  isOpen: boolean;
  onClose: () => void;
  teacherId: string;
  gradeLevel: string;
  term: TermName;
  monthLabel: string;
  editingSession?: CenterSession | null;
  onSaved?: (summary: {
    title: string;
    absenceAlertsCount: number;
    lowExamAlertsCount: number;
    thankYouAlertsCount: number;
  }) => void;
}

const SHORT_ATTENDANCE: Array<{ value: CenterAttendanceStatus; label: string }> = [
  { value: 'حاضر', label: 'حاضر' },
  { value: 'غائب بعذر مسبق', label: 'بعذر' },
  { value: 'غائب بدون عذر', label: 'بدون عذر' },
];

const SHORT_RECITATION: Array<{ value: CenterRecitationStatus; label: string }> = [
  { value: 'أتقن التسميع', label: 'أتقن' },
  { value: 'تسميع متوسط', label: 'متوسط' },
  { value: 'لم يُسمّع', label: 'لم يُسمّع' },
];

const SHORT_HOMEWORK: Array<{ value: CenterHomeworkStatus; label: string }> = [
  { value: 'عمل الواجب', label: 'تم' },
  { value: 'غير مكتمل', label: 'ناقص' },
  { value: 'لم يعمل الواجب', label: 'لم يتم' },
];

const SHORT_ACTIVITY: Array<{ value: CenterActivityStatus; label: string }> = [
  { value: 'تفاعل ممتاز', label: 'ممتاز' },
  { value: 'متفاعل', label: 'متفاعل' },
  { value: 'مشاركة محدودة', label: 'محدود' },
  { value: 'لم يشارك', label: 'لم يشارك' },
];

export const NewSessionModal: React.FC<NewSessionModalProps> = ({
  isOpen,
  onClose,
  teacherId,
  gradeLevel,
  term,
  monthLabel,
  editingSession,
  onSaved,
}) => {
  const { state, saveSessionWithAutomation, updateTeacherRules } = useCenterStore();

  const teacher = useMemo(
    () => state.teachers.find((t) => t.id === teacherId),
    [state.teachers, teacherId]
  );

  const teacherRules: CenterAutomationRules =
    state.rulesByTeacher[teacherId] || DEFAULT_CENTER_AUTOMATION_RULES;

  const gradeStudents = useMemo(
    () =>
      state.students
        .filter((s) => s.teacherId === teacherId && s.gradeLevel === gradeLevel)
        .sort((a, b) => Number(a.studentCode) - Number(b.studentCode)),
    [state.students, teacherId, gradeLevel]
  );

  const availableGroups = useMemo(() => {
    const set = new Set<string>(teacher?.groupsByGrade[gradeLevel] || []);
    gradeStudents.forEach((s) => set.add(s.groupName));
    return ['كل المجموعات', ...Array.from(set)];
  }, [teacher, gradeLevel, gradeStudents]);

  const [sessionIdRefState, setSessionIdRefState] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [sessionDate, setSessionDate] = useState(new Date().toISOString().slice(0, 10));
  const [groupFilter, setGroupFilter] = useState('كل المجموعات');
  const [hasExam, setHasExam] = useState(true);
  const [examMaxScore, setExamMaxScore] = useState('20');
  const [passThresholdPercent, setPassThresholdPercent] = useState(
    String(teacherRules.examMinPercent)
  );
  const [entriesMap, setEntriesMap] = useState<Record<string, CenterSessionEntry>>({});
  const [quickCodeInput, setQuickCodeInput] = useState('');
  const [quickScanMessage, setQuickScanMessage] = useState<string | null>(null);
  const [showRulesDrawer, setShowRulesDrawer] = useState(false);
  const [draftRules, setDraftRules] = useState<CenterAutomationRules>(teacherRules);
  const [autoSaveEnabled, setAutoSaveEnabled] = useState<boolean>(false);
  const [autoSavedClock, setAutoSavedClock] = useState<string | null>(null);

  const initializedRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      initializedRef.current = false;
      return;
    }
    setDraftRules(teacherRules);
    setAutoSavedClock(null);

    if (editingSession) {
      setSessionIdRefState(editingSession.id);
      setAutoSaveEnabled(true);
      setTitle(editingSession.title);
      setSessionDate(editingSession.sessionDate);
      setGroupFilter(editingSession.groupName || 'كل المجموعات');
      setHasExam(editingSession.hasExam);
      setExamMaxScore(String(editingSession.examMaxScore || 20));
      setPassThresholdPercent(
        String(editingSession.passThresholdPercent || teacherRules.examMinPercent)
      );

      const map: Record<string, CenterSessionEntry> = {};
      editingSession.entries.forEach((e) => {
        map[e.studentId] = { ...e };
      });
      gradeStudents.forEach((st) => {
        if (!map[st.id]) {
          map[st.id] = {
            studentId: st.id,
            studentName: st.fullName,
            studentCode: st.studentCode,
            attendance: 'حاضر',
            recitation: 'أتقن التسميع',
            homework: 'عمل الواجب',
            activity: 'متفاعل',
            feePaidInSession: 0,
          };
        }
      });
      setEntriesMap(map);
    } else {
      setSessionIdRefState(`ses_${Date.now().toString(36)}`);
      setAutoSaveEnabled(false);
      setTitle(`حصة ${gradeLevel} — ${monthLabel}`);
      setSessionDate(new Date().toISOString().slice(0, 10));
      setGroupFilter('كل المجموعات');
      setHasExam(true);
      setExamMaxScore('20');
      setPassThresholdPercent(String(teacherRules.examMinPercent));

      const map: Record<string, CenterSessionEntry> = {};
      gradeStudents.forEach((st) => {
        map[st.id] = {
          studentId: st.id,
          studentName: st.fullName,
          studentCode: st.studentCode,
          attendance: 'حاضر',
          examScore: 18,
          examMaxScore: 20,
          recitation: 'أتقن التسميع',
          homework: 'عمل الواجب',
          activity: 'تفاعل ممتاز',
          feePaidInSession: 0,
        };
      });
      setEntriesMap(map);
    }
    setQuickScanMessage(null);
    initializedRef.current = true;
  }, [isOpen, editingSession, gradeStudents, gradeLevel, monthLabel, teacherRules]);

  const visibleStudents = useMemo(() => {
    if (groupFilter === 'كل المجموعات') return gradeStudents;
    return gradeStudents.filter((s) => s.groupName === groupFilter);
  }, [gradeStudents, groupFilter]);

  const buildPayloadEntries = useCallback((): CenterSessionEntry[] => {
    const maxScoreNum = Math.max(1, Number(examMaxScore) || 20);
    const list: CenterSessionEntry[] = [];
    visibleStudents.forEach((st) => {
      const raw = entriesMap[st.id];
      if (!raw) return;
      const isAbsent = raw.attendance !== 'حاضر';
      list.push({
        ...raw,
        examScore: hasExam && !isAbsent ? raw.examScore : undefined,
        examMaxScore: hasExam && !isAbsent ? maxScoreNum : undefined,
        feePaidInSession: Number(raw.feePaidInSession) || 0,
      });
    });
    return list;
  }, [visibleStudents, entriesMap, hasExam, examMaxScore]);

  // Live auto-calculated totals & anticipated WhatsApp alerts
  const liveCalculations = useMemo(() => {
    const entries = buildPayloadEntries();
    let presentCount = 0;
    let excusedCount = 0;
    let unexcusedCount = 0;
    let totalCollected = 0;
    const examPcts: number[] = [];
    const maxScoreNum = Math.max(1, Number(examMaxScore) || 20);
    const thresholdNum = Math.min(
      100,
      Math.max(10, Number(passThresholdPercent) || draftRules.examMinPercent)
    );

    entries.forEach((e) => {
      totalCollected += Number(e.feePaidInSession) || 0;
      if (e.attendance === 'حاضر') presentCount += 1;
      else if (e.attendance === 'غائب بعذر مسبق') excusedCount += 1;
      else unexcusedCount += 1;

      if (hasExam && e.attendance === 'حاضر' && e.examScore !== undefined) {
        const pct = calcPct(e.examScore, maxScoreNum);
        if (pct !== null) examPcts.push(pct);
      }
    });

    const avgExamPct =
      examPcts.length > 0
        ? Math.round(examPcts.reduce((a, b) => a + b, 0) / examPcts.length)
        : null;

    const studentsMap = new Map(state.students.map((s) => [s.id, s]));
    const evalPreview = evaluateSessionEntriesWithRules({
      session: {
        id: sessionIdRefState || 'preview',
        teacherId,
        gradeLevel,
        term,
        monthLabel,
        groupName: groupFilter,
        title: title.trim() || 'حصة',
        sessionDate,
        hasExam,
        examMaxScore: maxScoreNum,
        passThresholdPercent: thresholdNum,
        entries,
      },
      studentsById: studentsMap,
      rules: draftRules,
    });

    return {
      presentCount,
      excusedCount,
      unexcusedCount,
      totalCollected,
      avgExamPct,
      evalPreview,
    };
  }, [
    buildPayloadEntries,
    examMaxScore,
    passThresholdPercent,
    draftRules,
    hasExam,
    state.students,
    sessionIdRefState,
    teacherId,
    gradeLevel,
    term,
    monthLabel,
    groupFilter,
    title,
    sessionDate,
  ]);

  // Debounced auto-save when autoSaveEnabled is on
  useEffect(() => {
    if (!isOpen || !initializedRef.current || !autoSaveEnabled) return;
    if (!title.trim() || visibleStudents.length === 0) return;

    const timer = setTimeout(() => {
      const maxScoreNum = Math.max(1, Number(examMaxScore) || 20);
      const thresholdNum = Math.min(
        100,
        Math.max(10, Number(passThresholdPercent) || draftRules.examMinPercent)
      );
      updateTeacherRules(teacherId, draftRules);
      saveSessionWithAutomation({
        id: sessionIdRefState,
        teacherId,
        gradeLevel,
        term,
        monthLabel,
        groupName: groupFilter,
        title: title.trim(),
        sessionDate,
        hasExam,
        examMaxScore: maxScoreNum,
        passThresholdPercent: thresholdNum,
        entries: buildPayloadEntries(),
      });
      setAutoSavedClock(
        new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
      );
    }, 350);

    return () => clearTimeout(timer);
  }, [
    isOpen,
    autoSaveEnabled,
    title,
    sessionDate,
    groupFilter,
    hasExam,
    examMaxScore,
    passThresholdPercent,
    entriesMap,
    draftRules,
    visibleStudents.length,
    sessionIdRefState,
    teacherId,
    gradeLevel,
    term,
    monthLabel,
    buildPayloadEntries,
    saveSessionWithAutomation,
    updateTeacherRules,
  ]);

  if (!isOpen) return null;

  const updateEntry = (studentId: string, patch: Partial<CenterSessionEntry>) => {
    setEntriesMap((prev) => {
      const existing = prev[studentId];
      if (!existing) return prev;
      return {
        ...prev,
        [studentId]: { ...existing, ...patch },
      };
    });
  };

  const handleBulkMarkPresent = () => {
    setEntriesMap((prev) => {
      const next = { ...prev };
      visibleStudents.forEach((st) => {
        if (next[st.id]) {
          next[st.id] = {
            ...next[st.id],
            attendance: 'حاضر',
            absenceReason: undefined,
          };
        }
      });
      return next;
    });
  };

  const handleBulkMarkHomeworkDone = () => {
    setEntriesMap((prev) => {
      const next = { ...prev };
      visibleStudents.forEach((st) => {
        if (next[st.id] && next[st.id].attendance === 'حاضر') {
          next[st.id] = { ...next[st.id], homework: 'عمل الواجب' };
        }
      });
      return next;
    });
  };

  const handleQuickCodeAttendance = (e: React.FormEvent) => {
    e.preventDefault();
    const code = quickCodeInput.trim();
    if (!code) return;
    const found = gradeStudents.find((s) => s.studentCode === code);
    if (!found) {
      setQuickScanMessage(`لم يتم العثور على طالب بالكود #${code} في ${gradeLevel}`);
      return;
    }
    updateEntry(found.id, { attendance: 'حاضر', absenceReason: undefined });
    setQuickScanMessage(`تم تحضير الطالب ${found.fullName} (#${found.studentCode}) بنجاح`);
    setQuickCodeInput('');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    updateTeacherRules(teacherId, draftRules);

    const maxScoreNum = Math.max(1, Number(examMaxScore) || 20);
    const thresholdNum = Math.min(
      100,
      Math.max(10, Number(passThresholdPercent) || draftRules.examMinPercent)
    );

    const res = saveSessionWithAutomation({
      id: sessionIdRefState,
      teacherId,
      gradeLevel,
      term,
      monthLabel,
      groupName: groupFilter,
      title: title.trim(),
      sessionDate,
      hasExam,
      examMaxScore: maxScoreNum,
      passThresholdPercent: thresholdNum,
      entries: buildPayloadEntries(),
    });

    onSaved?.({
      title: title.trim(),
      absenceAlertsCount: res.absenceAlertsCount,
      lowExamAlertsCount: res.lowExamAlertsCount,
      thankYouAlertsCount: res.thankYouAlertsCount,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F1E2E]/55 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-[#E5E0D5] rounded-2xl max-w-6xl w-full shadow-xl overflow-hidden flex flex-col max-h-[94vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#E8F3F0] text-[#0B3B32] flex items-center justify-center">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0F1E2E]">
                {editingSession
                  ? 'تعديل بيانات الحصة والتقييم الفوري'
                  : 'تسجيل حصة سريع (بدون أوراق)'}
              </h3>
              <p className="text-xs text-[#64748B]">
                {teacher?.name} ({teacher?.subject}) · {gradeLevel} · {term} · شهر {monthLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#334155] bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg px-2.5 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSaveEnabled}
                onChange={(e) => setAutoSaveEnabled(e.target.checked)}
                className="rounded border-[#D8D1C4] text-[#0B3B32]"
              />
              <Zap className="w-3.5 h-3.5 text-[#0B3B32]" />
              حفظ تلقائي فوري
              {autoSavedClock && (
                <span className="text-[11px] text-emerald-700 font-normal mr-1 tabular-nums">
                  ({autoSavedClock})
                </span>
              )}
            </label>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[#64748B] hover:text-[#334155] hover:bg-[#F3EFE6] cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Session Meta Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                عنوان الحصة *
              </label>
              <input
                required
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                تاريخ الحصة
              </label>
              <input
                type="date"
                value={sessionDate}
                onChange={(e) => setSessionDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32] tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                المجموعة
              </label>
              <select
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
              >
                {availableGroups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="button"
                onClick={() => setShowRulesDrawer((v) => !v)}
                className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                  showRulesDrawer
                    ? 'bg-[#0B3B32] text-white border-slate-900'
                    : 'bg-[#FAF8F5] text-[#0F1E2E] border-[#E5E0D5] hover:bg-[#F3EFE6]'
                }`}
              >
                <Settings2 className="w-4 h-4" />
                قواعد الرسائل التلقائية
              </button>
            </div>
          </div>

          {/* Fast Actions Bar: Exam Config + Quick Code Check-In + Bulk Actions */}
          <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F1E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasExam}
                  onChange={(e) => setHasExam(e.target.checked)}
                  className="rounded border-[#D8D1C4] text-[#0B3B32] focus:ring-teal-700"
                />
                امتحان الحصة
              </label>

              {hasExam && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-[#4A5568]">من:</span>
                  <input
                    type="number"
                    min={1}
                    value={examMaxScore}
                    onChange={(e) => setExamMaxScore(e.target.value)}
                    className="w-14 px-2 py-1 bg-white border border-[#E5E0D5] rounded-md tabular-nums"
                  />
                  <span className="text-[#4A5568]">النجاح%:</span>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={passThresholdPercent}
                    onChange={(e) => setPassThresholdPercent(e.target.value)}
                    className="w-14 px-2 py-1 bg-white border border-[#E5E0D5] rounded-md tabular-nums"
                  />
                </div>
              )}

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleBulkMarkPresent}
                  className="px-2.5 py-1.5 rounded-lg border border-[#E5E0D5] bg-white hover:bg-[#F3EFE6] text-[11px] font-semibold text-emerald-800 cursor-pointer whitespace-nowrap"
                >
                  تحضير الكل
                </button>
                <button
                  type="button"
                  onClick={handleBulkMarkHomeworkDone}
                  className="px-2.5 py-1.5 rounded-lg border border-[#E5E0D5] bg-white hover:bg-[#F3EFE6] text-[11px] font-semibold text-[#0B3B32] cursor-pointer whitespace-nowrap"
                >
                  الواجب تم للكل
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <QrCode className="w-4 h-4 text-[#0B3B32] shrink-0" />
              <input
                type="text"
                value={quickCodeInput}
                onChange={(e) => setQuickCodeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleQuickCodeAttendance(e);
                  }
                }}
                placeholder="تحضير سريع بالكود (101)..."
                className="w-44 px-3 py-1.5 text-xs bg-white border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32] tabular-nums"
              />
              <button
                type="button"
                onClick={handleQuickCodeAttendance}
                className="px-3 py-1.5 rounded-lg bg-[#0B3B32] hover:bg-[#093029] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                تحضير
              </button>
            </div>
          </div>

          {quickScanMessage && (
            <div className="text-xs font-semibold text-[#0B3B32] bg-[#E8F3F0] border border-[#B9DBD1] rounded-lg px-4 py-2 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{quickScanMessage}</span>
            </div>
          )}

          {/* Collapsible Automation Rules Editor */}
          {showRulesDrawer && (
            <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-[#0F1E2E]">
                  إعدادات قواعد التشغيل التلقائي لرسائل أولياء الأمور (واتساب)
                </h4>
                <span className="text-[11px] text-[#64748B]">تُطبق فور الحفظ</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <label className="flex items-start gap-2 bg-white border border-[#E5E0D5] rounded-lg p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftRules.triggerOnUnexcusedAbsence}
                    onChange={(e) =>
                      setDraftRules((r) => ({ ...r, triggerOnUnexcusedAbsence: e.target.checked }))
                    }
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="block text-[#0F1E2E]">تنبيه غياب بدون عذر</strong>
                    <span className="text-[#64748B]">
                      إصدار رسالة تنبيه فورية لولي الأمر عند اختيار «بدون عذر»
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2 bg-white border border-[#E5E0D5] rounded-lg p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftRules.triggerOnLowExam}
                    onChange={(e) =>
                      setDraftRules((r) => ({ ...r, triggerOnLowExam: e.target.checked }))
                    }
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="block text-[#0F1E2E]">تنبيه ضعف درجة الامتحان</strong>
                    <span className="text-[#64748B]">
                      إرسال تنبيه عند حصول الطالب على أقل من {passThresholdPercent}%
                    </span>
                  </span>
                </label>

                <div className="bg-white border border-[#E5E0D5] rounded-lg p-3 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-emerald-800">
                    <input
                      type="checkbox"
                      checked={draftRules.triggerOnPositiveAchievement}
                      onChange={(e) =>
                        setDraftRules((r) => ({
                          ...r,
                          triggerOnPositiveAchievement: e.target.checked,
                        }))
                      }
                    />
                    <span>رسالة شكر وتقدير تلقائية للتميز</span>
                  </label>
                  <div className="flex items-center gap-2 text-[11px] text-[#4A5568]">
                    <span>الحد الأدنى للامتحان:</span>
                    <input
                      type="number"
                      min={50}
                      max={100}
                      value={draftRules.thankYouMinExamPercent}
                      onChange={(e) =>
                        setDraftRules((r) => ({
                          ...r,
                          thankYouMinExamPercent: Number(e.target.value) || 85,
                        }))
                      }
                      className="w-14 px-1.5 py-0.5 border border-[#E5E0D5] rounded tabular-nums"
                    />
                    <span>% + حضور + واجب + تسميع</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Live Auto-Calculation Summary Strip */}
          {visibleStudents.length > 0 && (
            <div className="bg-[#0B3B32] text-white rounded-xl px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
              <div>
                <span className="text-[#64748B] block text-[11px]">ملخص الحضور اللحظي</span>
                <strong className="text-emerald-300">
                  حاضر {liveCalculations.presentCount}
                </strong>{' '}
                · بعذر {liveCalculations.excusedCount} ·{' '}
                <strong className="text-red-300">
                  بدون عذر {liveCalculations.unexcusedCount}
                </strong>
              </div>
              <div>
                <span className="text-[#64748B] block text-[11px]">متوسط درجات الامتحان</span>
                <strong className="text-[#F5D08A]">
                  {liveCalculations.avgExamPct !== null ? `${liveCalculations.avgExamPct}%` : '—'}
                </strong>
              </div>
              <div>
                <span className="text-[#64748B] block text-[11px]">تحصيل الحصة الفوري</span>
                <strong className="text-white">
                  {liveCalculations.totalCollected.toLocaleString('en-US')} ج.م
                </strong>
              </div>
              <div>
                <span className="text-[#64748B] block text-[11px]">رسائل واتساب الجاهزة</span>
                <strong className="text-amber-300">
                  {liveCalculations.evalPreview.absenceAlertsCount} غياب ·{' '}
                  {liveCalculations.evalPreview.lowExamAlertsCount} درجات ·{' '}
                  {liveCalculations.evalPreview.thankYouAlertsCount} شكر
                </strong>
              </div>
            </div>
          )}

          {/* Ultra-Fast 1-Click Student Evaluation Grid */}
          {visibleStudents.length === 0 ? (
            <div className="py-10 text-center border border-dashed border-[#D8D1C4] rounded-xl">
              <p className="text-sm font-semibold text-[#334155]">
                لا يوجد طلاب مسجلون في {gradeLevel} بهذه المجموعة بعد.
              </p>
              <p className="text-xs text-[#64748B] mt-1">
                أضف طلاباً أولاً من تبويب «الطلاب والمصاريف» ثم ارجع لتسجيل الحصة.
              </p>
            </div>
          ) : (
            <div className="border border-[#E5E0D5] rounded-xl overflow-x-auto">
              <table className="w-full text-right border-collapse min-w-[1040px]">
                <thead>
                  <tr className="bg-[#FAF8F5] border-b border-[#E5E0D5] text-xs font-semibold text-[#4A5568]">
                    <th className="py-2.5 px-3">الكود والطالب</th>
                    <th className="py-2.5 px-3">اختيار سريع للحضور</th>
                    {hasExam && <th className="py-2.5 px-3">الدرجة (/{examMaxScore})</th>}
                    <th className="py-2.5 px-3">التسميع</th>
                    <th className="py-2.5 px-3">الواجب</th>
                    <th className="py-2.5 px-3">النشاط</th>
                    <th className="py-2.5 px-3">مدفوع (ج.م)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E0D5] text-xs">
                  {visibleStudents.map((st) => {
                    const entry = entriesMap[st.id];
                    if (!entry) return null;
                    const isAbsent = entry.attendance !== 'حاضر';
                    const pct = hasExam ? calcPct(entry.examScore, Number(examMaxScore) || 20) : null;
                    const isLowExam =
                      pct !== null && pct < (Number(passThresholdPercent) || 60);

                    return (
                      <tr
                        key={st.id}
                        className={
                          entry.attendance === 'غائب بدون عذر'
                            ? 'bg-red-50/40'
                            : entry.attendance === 'غائب بعذر مسبق'
                            ? 'bg-[#FAF5EB]/40'
                            : 'hover:bg-[#FAF8F5]/60'
                        }
                      >
                        <td className="py-2.5 px-3">
                          <span className="font-mono font-bold text-[#0B3B32] ml-1.5 tabular-nums">
                            #{st.studentCode}
                          </span>
                          <span className="font-semibold text-[#0F1E2E]">{st.fullName}</span>
                          <span className="block text-[11px] text-[#64748B] mt-0.5">
                            {st.groupName}
                          </span>
                        </td>

                        {/* 1-Click Attendance Segmented Buttons */}
                        <td className="py-2.5 px-3 space-y-1.5">
                          <div className="inline-flex bg-[#F3EFE6] p-0.5 rounded-lg gap-0.5">
                            {SHORT_ATTENDANCE.map((opt) => {
                              const active = entry.attendance === opt.value;
                              const activeTone =
                                opt.value === 'حاضر'
                                  ? 'bg-emerald-700 text-white'
                                  : opt.value === 'غائب بعذر مسبق'
                                  ? 'bg-amber-600 text-white'
                                  : 'bg-red-700 text-white';
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() =>
                                    updateEntry(st.id, { attendance: opt.value })
                                  }
                                  className={`px-2 py-1 rounded-md text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                                    active
                                      ? activeTone
                                      : 'text-[#4A5568] hover:text-[#0F1E2E]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                          {entry.attendance === 'غائب بعذر مسبق' && (
                            <input
                              type="text"
                              value={entry.absenceReason || ''}
                              onChange={(e) =>
                                updateEntry(st.id, { absenceReason: e.target.value })
                              }
                              placeholder="سبب العذر..."
                              className="w-full px-2 py-1 text-[11px] border border-[#E8D5AC] rounded bg-white block"
                            />
                          )}
                        </td>

                        {/* Direct Score Input */}
                        {hasExam && (
                          <td className="py-2.5 px-3">
                            {isAbsent ? (
                              <span className="text-[#64748B]">غائب</span>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  max={Number(examMaxScore) || 100}
                                  value={entry.examScore ?? ''}
                                  onChange={(e) =>
                                    updateEntry(st.id, {
                                      examScore:
                                        e.target.value === ''
                                          ? undefined
                                          : Number(e.target.value),
                                    })
                                  }
                                  className={`w-14 px-2 py-1 rounded-lg border text-xs tabular-nums ${
                                    isLowExam
                                      ? 'border-red-400 bg-red-50 text-red-800 font-bold'
                                      : 'border-[#E5E0D5] bg-white'
                                  }`}
                                />
                                {pct !== null && (
                                  <span
                                    className={`font-bold tabular-nums ${
                                      isLowExam ? 'text-red-700' : 'text-emerald-700'
                                    }`}
                                  >
                                    {pct}%
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                        )}

                        {/* 1-Click Recitation */}
                        <td className="py-2.5 px-3">
                          <div className="inline-flex bg-[#F3EFE6] p-0.5 rounded-lg gap-0.5">
                            {SHORT_RECITATION.map((opt) => {
                              const active = entry.recitation === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  disabled={isAbsent}
                                  onClick={() =>
                                    updateEntry(st.id, { recitation: opt.value })
                                  }
                                  className={`px-1.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap ${
                                    active
                                      ? 'bg-white text-[#0F1E2E] shadow-xs'
                                      : 'text-[#4A5568] hover:text-[#0F1E2E]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </td>

                        {/* 1-Click Homework */}
                        <td className="py-2.5 px-3">
                          <div className="inline-flex bg-[#F3EFE6] p-0.5 rounded-lg gap-0.5">
                            {SHORT_HOMEWORK.map((opt) => {
                              const active = entry.homework === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  disabled={isAbsent}
                                  onClick={() =>
                                    updateEntry(st.id, { homework: opt.value })
                                  }
                                  className={`px-1.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap ${
                                    active
                                      ? 'bg-white text-[#0F1E2E] shadow-xs'
                                      : 'text-[#4A5568] hover:text-[#0F1E2E]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </td>

                        {/* 1-Click Activity */}
                        <td className="py-2.5 px-3">
                          <div className="inline-flex bg-[#F3EFE6] p-0.5 rounded-lg gap-0.5">
                            {SHORT_ACTIVITY.map((opt) => {
                              const active = entry.activity === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  disabled={isAbsent}
                                  onClick={() =>
                                    updateEntry(st.id, { activity: opt.value })
                                  }
                                  className={`px-1.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer disabled:opacity-40 whitespace-nowrap ${
                                    active
                                      ? 'bg-white text-[#0F1E2E] shadow-xs'
                                      : 'text-[#4A5568] hover:text-[#0F1E2E]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </td>

                        {/* Direct Fee Paid Input */}
                        <td className="py-2.5 px-3">
                          <input
                            type="number"
                            min={0}
                            value={entry.feePaidInSession || 0}
                            onChange={(e) =>
                              updateEntry(st.id, {
                                feePaidInSession: Number(e.target.value) || 0,
                              })
                            }
                            className="w-16 px-2 py-1 rounded-lg border border-[#E5E0D5] bg-white tabular-nums"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Footer Submit */}
          <div className="pt-3 border-t border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#64748B]">
              يُحدّث تلقائياً: الإحصائيات والرسوم البيانية، رسائل واتساب، التقرير الرقمي الشهري، والمصاريف.
            </p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-[#E5E0D5] text-xs font-semibold text-[#334155] hover:bg-[#FAF8F5] cursor-pointer"
              >
                {autoSaveEnabled ? 'إغلاق (تم الحفظ)' : 'إلغاء'}
              </button>
              <button
                type="submit"
                disabled={visibleStudents.length === 0}
                className="px-5 py-2 rounded-lg bg-[#0B3B32] hover:bg-[#093029] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                حفظ الحصة وتحديث كل الأنظمة
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
