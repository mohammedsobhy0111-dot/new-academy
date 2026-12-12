import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  Award,
  Check,
  Crown,
  Filter,
  Medal,
  Sparkles,
  Trophy,
  UserCheck,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  ACADEMIC_MONTH_OPTIONS,
  CALENDAR_MONTH_NAME_TO_NUMBER,
  computeStudentMetrics,
  createDocId,
  FIELD_LIMITS,
  todayIsoDate,
  type ClassGroup,
  type ClassSession,
  type EnrollmentCard,
  type PortalRegistration,
  type Student,
  type StudentRecord,
  type StudentTeacherLink,
} from '../../types';
import { attachAuditToBatch, type AuditActorContext } from '../../utils/auditLog';
import type { TeacherMethodologyConfig } from '../../utils/methodologyConfig';
import { findMatchingEnrollmentCard } from '../../utils/studentAnalysisEngine';
import { DEFAULT_TEACHER_TEMPLATES, renderCenterTemplate } from '../../utils/templatesConfig';
import type { ScopedTeacherContext } from './TeachersRosterManager';

interface GroupLeaderboardPanelProps {
  students: Student[];
  groups: ClassGroup[];
  sessions: ClassSession[];
  records: StudentRecord[];
  enrollmentCards: EnrollmentCard[];
  registrations: PortalRegistration[];
  studentLinks: StudentTeacherLink[];
  scopedTeacher?: ScopedTeacherContext | null;
  activeSheetTeacherId: string;
  gradeFilter: string;
  methodology?: TeacherMethodologyConfig;
  selectedMonthPrefix: string;
  selectedMonthName: string;
  selectedMonthTargetYear: number;
  auditActor?: AuditActorContext;
  ownerId: string;
  awardTemplate?: string;
  teacherName?: string;
  onOpenStudentProfile: (studentId: string) => void;
}

type LeaderboardPeriodMode = 'month' | 'term';
type TermChoice = 'term1' | 'term2' | 'full_year';

interface RankedStudentRow {
  rank: number;
  student: Student;
  groupLabel: string;
  groupId: string;
  attendancePercent: number | null;
  absentCount: number;
  examAvgPercent: number | null;
  recitationPercent: number | null;
  homeworkPercent: number | null;
  activityPercent: number | null;
  overallScore: number;
  sessionsCount: number;
  awardCount: number;
  enrollmentCard: EnrollmentCard | null | undefined;
  usedCardFallback: boolean;
}

const AWARD_PRESETS = [
  'جائزة الطالب المثالي للشهر',
  'أفضل تفاعل ومشاركة بالحصص',
  'التفوق والتميز في الامتحانات',
  'المواظبة والالتزام التام دون غياب',
];

function avgAvailable(values: Array<number | null | undefined>): number {
  const nums = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (nums.length === 0) return 0;
  return Math.round(nums.reduce((a, b) => a + b, 0) / nums.length);
}

export const GroupLeaderboardPanel: React.FC<GroupLeaderboardPanelProps> = ({
  students,
  groups,
  sessions,
  records,
  enrollmentCards,
  registrations,
  studentLinks,
  scopedTeacher,
  activeSheetTeacherId,
  gradeFilter,
  methodology,
  selectedMonthPrefix,
  selectedMonthName,
  selectedMonthTargetYear,
  auditActor,
  ownerId,
  awardTemplate,
  teacherName,
  onOpenStudentProfile,
}) => {
  const [periodMode, setPeriodMode] = useState<LeaderboardPeriodMode>('month');
  const [monthChoice, setMonthChoice] = useState<string>(selectedMonthName);
  const [monthYear, setMonthYear] = useState<number>(selectedMonthTargetYear);
  const [termChoice, setTermChoice] = useState<TermChoice>('term1');
  const [groupFilterId, setGroupFilterId] = useState<string>('all');
  const [showTopSpotlight, setShowTopSpotlight] = useState<boolean>(false);

  // Award modal/inline state
  const [awardingStudent, setAwardingStudent] = useState<RankedStudentRow | null>(null);
  const [awardTitle, setAwardTitle] = useState<string>(AWARD_PRESETS[0]);
  const [awardNotes, setAwardNotes] = useState<string>('');
  const [awardDate, setAwardDate] = useState<string>(todayIsoDate());
  const [savingAward, setSavingAward] = useState<boolean>(false);
  const [awardFeedback, setAwardFeedback] = useState<string | null>(null);

  const effectiveTeacherId =
    scopedTeacher?.id || (activeSheetTeacherId !== 'all' ? activeSheetTeacherId : '');

  const availableGroups = useMemo(() => {
    return groups.filter((g) => {
      if (effectiveTeacherId && g.teacherId && g.teacherId !== effectiveTeacherId) return false;
      if (gradeFilter !== 'الكل' && g.gradeLevel && g.gradeLevel !== gradeFilter) return false;
      return g.isActive !== false;
    });
  }, [groups, effectiveTeacherId, gradeFilter]);

  const fallbackGroupNames = useMemo(() => {
    const knownTitles = new Set(availableGroups.map((g) => g.title.trim()));
    const names = new Set<string>();
    students.forEach((st) => {
      const gn = (st.groupName || '').trim();
      if (gn && !knownTitles.has(gn)) names.add(gn);
    });
    return Array.from(names);
  }, [availableGroups, students]);

  const activePeriodLabel = useMemo(() => {
    if (periodMode === 'month') return `شهر ${monthChoice} ${monthYear}`;
    if (termChoice === 'term1') return `الترم الأول (${monthYear - 1}/${monthYear})`;
    if (termChoice === 'term2') return `الترم الثاني (${monthYear})`;
    return `العام الدراسي الكامل`;
  }, [periodMode, monthChoice, monthYear, termChoice]);

  const matchesPeriodDate = useMemo(() => {
    if (periodMode === 'month') {
      const mNum = CALENDAR_MONTH_NAME_TO_NUMBER[monthChoice];
      const prefix = mNum
        ? `${monthYear}-${String(mNum).padStart(2, '0')}`
        : selectedMonthPrefix;
      return (dateStr: string) => String(dateStr || '').startsWith(prefix);
    }

    if (termChoice === 'term1') {
      // August..December of previous/start year OR January of end year, fallback includes current academic Aug..Jan months
      const startYr = monthYear >= 2000 && CALENDAR_MONTH_NAME_TO_NUMBER[monthChoice] >= 8 ? monthYear : monthYear - 1;
      const prefixes = [
        `${startYr}-08`,
        `${startYr}-09`,
        `${startYr}-10`,
        `${startYr}-11`,
        `${startYr}-12`,
        `${startYr + 1}-01`,
      ];
      return (dateStr: string) => prefixes.some((p) => String(dateStr || '').startsWith(p));
    }

    if (termChoice === 'term2') {
      const endYr = CALENDAR_MONTH_NAME_TO_NUMBER[monthChoice] >= 8 ? monthYear + 1 : monthYear;
      const prefixes = [
        `${endYr}-02`,
        `${endYr}-03`,
        `${endYr}-04`,
        `${endYr}-05`,
        `${endYr}-06`,
        `${endYr}-07`,
      ];
      return (dateStr: string) => prefixes.some((p) => String(dateStr || '').startsWith(p));
    }

    return () => true;
  }, [periodMode, monthChoice, monthYear, selectedMonthPrefix, termChoice]);

  const periodSessions = useMemo(() => {
    return sessions.filter((sess) => {
      if (effectiveTeacherId && sess.teacherId && sess.teacherId !== effectiveTeacherId) {
        return false;
      }
      return matchesPeriodDate(sess.sessionDate);
    });
  }, [sessions, effectiveTeacherId, matchesPeriodDate]);

  const periodRecords = useMemo(() => {
    return records.filter((rec) => {
      if (effectiveTeacherId && rec.teacherId && rec.teacherId !== effectiveTeacherId) {
        return false;
      }
      return matchesPeriodDate(rec.dateLabel);
    });
  }, [records, effectiveTeacherId, matchesPeriodDate]);

  const groupScopedStudents = useMemo(() => {
    if (groupFilterId === 'all') return students;

    if (groupFilterId.startsWith('name:')) {
      const targetName = groupFilterId.slice(5);
      return students.filter((st) => (st.groupName || '').trim() === targetName);
    }

    const matchedGroup = availableGroups.find((g) => g.id === groupFilterId);
    const linkedStudentIds = new Set(
      studentLinks
        .filter((l) => l.groupId === groupFilterId || (matchedGroup && l.groupName === matchedGroup.title))
        .map((l) => l.studentId)
    );

    return students.filter((st) => {
      if (st.primaryGroupId && st.primaryGroupId === groupFilterId) return true;
      if (linkedStudentIds.has(st.id)) return true;
      if (matchedGroup && (st.groupName || '').trim() === matchedGroup.title.trim()) return true;
      return false;
    });
  }, [students, groupFilterId, availableGroups, studentLinks]);

  const rankedRows = useMemo<RankedStudentRow[]>(() => {
    const baseRows = groupScopedStudents.map((st) => {
      const metrics = computeStudentMetrics(st.id, periodSessions, periodRecords, methodology);
      const card = findMatchingEnrollmentCard(st, enrollmentCards, registrations);

      const hasSessionMetrics =
        metrics.totalSessions > 0 ||
        metrics.examAvgPercent !== null ||
        metrics.homeworkPercent !== null ||
        metrics.recitationPercent !== null ||
        metrics.activityPercent !== null;

      const attendancePercent =
        metrics.attendancePercent ?? (card?.attendancePercent ?? null);
      const examAvgPercent =
        metrics.examAvgPercent ?? (card?.examAvgPercent ?? null);
      const homeworkPercent =
        metrics.homeworkPercent ?? (card?.homeworkPercent ?? null);
      const recitationPercent = metrics.recitationPercent ?? null;
      const activityPercent = metrics.activityPercent ?? null;
      const absentCount = metrics.absentCount;

      const usedCardFallback = !hasSessionMetrics && Boolean(card);

      const computedAvg = avgAvailable([
        attendancePercent,
        examAvgPercent,
        recitationPercent,
        homeworkPercent,
        activityPercent,
      ]);

      const overallScore =
        computedAvg > 0
          ? computedAvg
          : card?.overallLevelPercent ?? 0;

      const matchingGroup =
        availableGroups.find((g) => g.id === st.primaryGroupId || g.title === st.groupName) ||
        null;

      const awardCount = records.filter(
        (r) =>
          r.studentId === st.id &&
          r.recordType === 'custom' &&
          (r.statusLabel || '').includes('جائزة')
      ).length;

      return {
        rank: 0,
        student: st,
        groupLabel: matchingGroup?.title || st.groupName || 'عام',
        groupId: matchingGroup?.id || st.primaryGroupId || '',
        attendancePercent,
        absentCount,
        examAvgPercent,
        recitationPercent,
        homeworkPercent,
        activityPercent,
        overallScore,
        sessionsCount: metrics.totalSessions,
        awardCount,
        enrollmentCard: card,
        usedCardFallback,
      };
    });

    baseRows.sort((a, b) => {
      if (b.overallScore !== a.overallScore) return b.overallScore - a.overallScore;
      const examDiff = (b.examAvgPercent ?? -1) - (a.examAvgPercent ?? -1);
      if (examDiff !== 0) return examDiff;
      if (a.absentCount !== b.absentCount) return a.absentCount - b.absentCount;
      const attDiff = (b.attendancePercent ?? -1) - (a.attendancePercent ?? -1);
      if (attDiff !== 0) return attDiff;
      return a.student.fullName.localeCompare(b.student.fullName, 'ar');
    });

    return baseRows.map((row, idx) => ({ ...row, rank: idx + 1 }));
  }, [
    groupScopedStudents,
    periodSessions,
    periodRecords,
    methodology,
    enrollmentCards,
    registrations,
    availableGroups,
    records,
  ]);

  const topStudent = rankedRows[0] || null;

  const openAwardModal = (row: RankedStudentRow, presetTitle?: string) => {
    const resolvedTitle = presetTitle || AWARD_PRESETS[0];
    setAwardingStudent(row);
    setAwardTitle(resolvedTitle);
    setAwardNotes(
      renderCenterTemplate(awardTemplate || DEFAULT_TEACHER_TEMPLATES.awardTemplate, {
        studentName: row.student.fullName,
        groupName: row.groupLabel,
        teacherName: teacherName || scopedTeacher?.name || 'المعلم',
        date: todayIsoDate(),
        awardTitle: resolvedTitle,
      })
    );
    setAwardDate(todayIsoDate());
    setAwardFeedback(null);
  };

  const handleSaveAward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!awardingStudent) return;
    const cleanTitle = awardTitle.trim().slice(0, FIELD_LIMITS.recordTitleMax);
    if (!cleanTitle) return;

    setSavingAward(true);
    setAwardFeedback(null);
    const recId = createDocId('rec');
    const resolvedTeacherId = (
      effectiveTeacherId ||
      awardingStudent.student.teacherId ||
      ''
    ).slice(0, 128);

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'student_records', recId), {
        studentId: awardingStudent.student.id,
        studentName: awardingStudent.student.fullName.slice(0, FIELD_LIMITS.fullNameMax),
        recordType: 'custom',
        title: cleanTitle,
        statusLabel: 'جائزة تفوق'.slice(0, FIELD_LIMITS.statusLabelMax),
        dateLabel: (awardDate || todayIsoDate()).slice(0, FIELD_LIMITS.dateLabelMax),
        notes: `${awardNotes.trim()} (${activePeriodLabel})`.trim().slice(0, FIELD_LIMITS.notesMax),
        teacherId: resolvedTeacherId,
        groupId: awardingStudent.groupId.slice(0, 128),
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      attachAuditToBatch(batch, auditActor, {
        action: 'grade_or_tuition_record',
        targetType: 'student_record',
        targetId: recId,
        targetName: awardingStudent.student.fullName,
        teacherId: resolvedTeacherId,
        summary: `منح «${cleanTitle}» للطالب ${awardingStudent.student.fullName} (${awardingStudent.groupLabel}) عن ${activePeriodLabel}`,
      });

      await batch.commit();
      setAwardFeedback(
        `تم تسجيل «${cleanTitle}» للطالب ${awardingStudent.student.fullName} في سجل الطالب بنجاح.`
      );
      setAwardingStudent(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `student_records/${recId}`);
    } finally {
      setSavingAward(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Leaderboard Controls Bar */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#FAF5EB] border border-[#9E7221]/30 text-[#9E7221] flex items-center justify-center shrink-0">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                لوحة ترتيب المجموعات والإحصائيات والجوائز — {activePeriodLabel}
              </h3>
              <p className="text-xs text-[#64748B]">
                محسوبة من <span className="font-semibold text-[#0F1E2E]">class_sessions</span> ومرتبطة ببطاقات{' '}
                <span className="font-semibold text-[#0B3B32]">enrollment_cards</span> لكل مجموعة وفترة.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!topStudent}
              onClick={() => setShowTopSpotlight((v) => !v)}
              className={`min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                showTopSpotlight
                  ? 'bg-[#9E7221] text-white'
                  : 'bg-[#FAF5EB] border border-[#9E7221]/40 text-[#8A641E] hover:bg-[#F3E9D2]'
              }`}
            >
              <Crown className="w-4 h-4" />
              <span>أفضل طالب</span>
            </button>
          </div>
        </div>

        {/* Group + Period Filters */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 pt-2 border-t border-[#E5E0D5]">
          <div className="md:col-span-5">
            <label className="block text-[11px] font-bold text-[#64748B] mb-1">
              <Filter className="w-3 h-3 inline ml-1" />
              تصفية حسب المجموعة
            </label>
            <select
              value={groupFilterId}
              onChange={(e) => setGroupFilterId(e.target.value)}
              className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-xl text-xs font-bold text-[#0F1E2E]"
            >
              <option value="all">جميع المجموعات ({students.length} طالب)</option>
              {availableGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.gradeLevel ? `${g.gradeLevel} — ` : ''}
                  {g.title}
                </option>
              ))}
              {fallbackGroupNames.map((gn) => (
                <option key={`name:${gn}`} value={`name:${gn}`}>
                  {gn}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-bold text-[#64748B] mb-1">نوع الفترة</label>
            <div className="grid grid-cols-2 gap-1 bg-[#FAF8F5] border border-[#D8D1C4] rounded-xl p-1">
              <button
                type="button"
                onClick={() => setPeriodMode('month')}
                className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  periodMode === 'month' ? 'bg-[#0B3B32] text-white' : 'text-[#4A5568]'
                }`}
              >
                بالشهر
              </button>
              <button
                type="button"
                onClick={() => setPeriodMode('term')}
                className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  periodMode === 'term' ? 'bg-[#0B3B32] text-white' : 'text-[#4A5568]'
                }`}
              >
                بالترم
              </button>
            </div>
          </div>

          {periodMode === 'month' ? (
            <>
              <div className="md:col-span-2">
                <label className="block text-[11px] font-bold text-[#64748B] mb-1">الشهر</label>
                <select
                  value={monthChoice}
                  onChange={(e) => setMonthChoice(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-xl text-xs font-bold text-[#0F1E2E]"
                >
                  {ACADEMIC_MONTH_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-[11px] font-bold text-[#64748B] mb-1">السنة</label>
                <select
                  value={monthYear}
                  onChange={(e) => setMonthYear(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-xl text-xs font-mono font-bold text-[#0F1E2E]"
                >
                  {[new Date().getFullYear() - 1, new Date().getFullYear(), new Date().getFullYear() + 1].map(
                    (yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    )
                  )}
                </select>
              </div>
            </>
          ) : (
            <div className="md:col-span-4">
              <label className="block text-[11px] font-bold text-[#64748B] mb-1">اختيار الترم</label>
              <select
                value={termChoice}
                onChange={(e) => setTermChoice(e.target.value as TermChoice)}
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-xl text-xs font-bold text-[#0F1E2E]"
              >
                <option value="term1">الترم الأول (أغسطس — يناير)</option>
                <option value="term2">الترم الثاني (فبراير — يوليو)</option>
                <option value="full_year">العام الدراسي الكامل</option>
              </select>
            </div>
          )}
        </div>
      </div>

      {awardFeedback && (
        <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] text-xs font-bold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-[#0D6E52] shrink-0" />
            <span>{awardFeedback}</span>
          </div>
          <button type="button" onClick={() => setAwardFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Student Spotlight Card */}
      {showTopSpotlight && topStudent && (
        <div className="bg-[#0B3B32] text-white rounded-2xl p-5 border border-[#9E7221]/40 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#D4AF37] text-[#0F1E2E] flex items-center justify-center shrink-0">
                <Crown className="w-6 h-6" />
              </div>
              <div>
                <div className="text-[11px] font-bold text-[#F5D08A]">
                  أفضل طالب في {topStudent.groupLabel} · {activePeriodLabel}
                </div>
                <h4 className="font-display text-xl font-black">
                  {topStudent.student.fullName}{' '}
                  <span className="font-mono text-sm text-[#A7F3D0]">
                    (#{topStudent.student.studentCode})
                  </span>
                </h4>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="px-3.5 py-2 rounded-xl bg-white/10 text-center">
                <div className="text-[10px] text-[#D1FAE5]">المعدل العام</div>
                <div className="text-lg font-mono font-black text-[#F5D08A] tabular-nums">
                  {topStudent.overallScore}%
                </div>
              </div>
              <button
                type="button"
                onClick={() => openAwardModal(topStudent, 'جائزة أفضل طالب')}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#D4AF37] text-[#0F1E2E] text-xs font-black rounded-xl hover:bg-[#C49D27] cursor-pointer"
              >
                <Award className="w-4 h-4" />
                <span>منح جائزة أفضل طالب</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-center">
            {[
              { label: 'الحضور', val: topStudent.attendancePercent !== null ? `${topStudent.attendancePercent}%` : '—' },
              { label: 'الغياب', val: `${topStudent.absentCount}` },
              { label: 'الامتحانات', val: topStudent.examAvgPercent !== null ? `${topStudent.examAvgPercent}%` : '—' },
              { label: 'التسميع', val: topStudent.recitationPercent !== null ? `${topStudent.recitationPercent}%` : '—' },
              { label: 'الواجب', val: topStudent.homeworkPercent !== null ? `${topStudent.homeworkPercent}%` : '—' },
              { label: 'التفاعل', val: topStudent.activityPercent !== null ? `${topStudent.activityPercent}%` : '—' },
            ].map((stat) => (
              <div key={stat.label} className="bg-white/10 rounded-xl py-2 px-2">
                <div className="text-[10px] text-[#D1FAE5]">{stat.label}</div>
                <div className="text-sm font-mono font-bold tabular-nums mt-0.5">{stat.val}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Award Grant Modal / Form */}
      {awardingStudent && (
        <form
          onSubmit={handleSaveAward}
          className="bg-[#FAF5EB] border-2 border-[#9E7221] rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#9E7221]/25">
            <div className="flex items-center gap-2">
              <Award className="w-5 h-5 text-[#9E7221]" />
              <h4 className="font-display text-base font-bold text-[#0F1E2E]">
                منح جائزة للطالب: {awardingStudent.student.fullName} (#{awardingStudent.student.studentCode})
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setAwardingStudent(null)}
              className="p-1 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {AWARD_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setAwardTitle(preset)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                  awardTitle === preset
                    ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                    : 'bg-white text-[#334155] border-[#D8D1C4]'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-[#334155] mb-1">اسم الجائزة *</label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.recordTitleMax}
                value={awardTitle}
                onChange={(e) => setAwardTitle(e.target.value)}
                className="w-full px-3.5 py-2 bg-white border border-[#D8D1C4] rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#334155] mb-1">التاريخ</label>
              <input
                type="date"
                required
                value={awardDate}
                onChange={(e) => setAwardDate(e.target.value)}
                className="w-full px-3.5 py-2 bg-white border border-[#D8D1C4] rounded-xl text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#334155] mb-1">سبب الجائزة / ملاحظة</label>
            <input
              type="text"
              maxLength={350}
              value={awardNotes}
              onChange={(e) => setAwardNotes(e.target.value)}
              className="w-full px-3.5 py-2 bg-white border border-[#D8D1C4] rounded-xl text-sm"
            />
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setAwardingStudent(null)}
              className="px-4 py-2 text-xs font-semibold text-[#64748B] cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingAward}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-5 py-2 bg-[#0B3B32] text-white text-xs font-bold rounded-xl hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F5D08A]" />
              <span>{savingAward ? 'جاري التسجيل...' : 'تأكيد ومنح الجائزة'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Leaderboard Table */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl overflow-hidden">
        {rankedRows.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <UserCheck className="w-8 h-8 text-[#94A3B8] mx-auto" />
            <p className="text-sm font-bold text-[#0F1E2E]">لا يوجد طلاب في هذه المجموعة</p>
            <p className="text-xs text-[#64748B]">
              اختر مجموعة أخرى أو أضف طلاباً لبدء عرض الترتيب والإحصائيات.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#FAF8F5] border-b border-[#E5E0D5] text-[#4A5568]">
                <tr>
                  <th className="py-3 px-3 font-bold">الترتيب</th>
                  <th className="py-3 px-3 font-bold">الطالب والمجموعة</th>
                  <th className="py-3 px-3 font-bold">نسبة الحضور</th>
                  <th className="py-3 px-3 font-bold">عدد الغياب</th>
                  <th className="py-3 px-3 font-bold">متوسط الامتحانات</th>
                  <th className="py-3 px-3 font-bold">متوسط التسميع</th>
                  <th className="py-3 px-3 font-bold">متوسط الواجب</th>
                  <th className="py-3 px-3 font-bold">متوسط التفاعل</th>
                  <th className="py-3 px-3 font-bold">المعدل</th>
                  <th className="py-3 px-3 font-bold">الجائزة والإجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EDE4]">
                {rankedRows.map((row) => {
                  const isTop1 = row.rank === 1;
                  const isTop3 = row.rank <= 3;
                  return (
                    <tr
                      key={row.student.id}
                      className={`hover:bg-[#FAF8F5]/70 transition-colors ${
                        isTop1 ? 'bg-[#FAF5EB]/55' : ''
                      }`}
                    >
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center justify-center w-8 h-8 rounded-xl font-mono text-xs font-black tabular-nums ${
                            row.rank === 1
                              ? 'bg-[#D4AF37] text-[#0F1E2E]'
                              : row.rank === 2
                              ? 'bg-[#E2E8F0] text-[#0F1E2E]'
                              : row.rank === 3
                              ? 'bg-[#FDE68A] text-[#92400E]'
                              : 'bg-[#FAF8F5] border border-[#E5E0D5] text-[#4A5568]'
                          }`}
                        >
                          {isTop3 ? (
                            <Medal className="w-3.5 h-3.5 ml-0.5 shrink-0" />
                          ) : null}
                          {row.rank}
                        </span>
                      </td>

                      <td className="py-3 px-3 min-w-[180px]">
                        <button
                          type="button"
                          onClick={() => onOpenStudentProfile(row.student.id)}
                          className="text-right font-bold text-[#0F1E2E] hover:text-[#0B3B32] hover:underline cursor-pointer block"
                        >
                          {row.student.fullName}
                        </button>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-[#64748B]">
                          <span className="font-mono font-bold text-[#8A641E] tabular-nums">
                            #{row.student.studentCode}
                          </span>
                          <span>·</span>
                          <span>{row.groupLabel}</span>
                          {row.enrollmentCard && (
                            <span
                              className="text-[#0D6E52] font-semibold"
                              title="مرتبط ببطاقة تسجيل enrollment_cards"
                            >
                              · بطاقة #{row.enrollmentCard.academicStatus || 'مربوطة'}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono font-bold tabular-nums text-[#0D6E52] whitespace-nowrap">
                        {row.attendancePercent !== null ? `${row.attendancePercent}%` : '—'}
                      </td>

                      <td className="py-3 px-3 font-mono font-bold tabular-nums whitespace-nowrap">
                        <span className={row.absentCount > 0 ? 'text-[#B91C1C]' : 'text-[#64748B]'}>
                          {row.absentCount}
                        </span>
                      </td>

                      <td className="py-3 px-3 font-mono font-bold tabular-nums text-[#8A641E] whitespace-nowrap">
                        {row.examAvgPercent !== null ? `${row.examAvgPercent}%` : '—'}
                      </td>

                      <td className="py-3 px-3 font-mono font-bold tabular-nums text-[#0B3B32] whitespace-nowrap">
                        {row.recitationPercent !== null ? `${row.recitationPercent}%` : '—'}
                      </td>

                      <td className="py-3 px-3 font-mono font-bold tabular-nums text-[#0F1E2E] whitespace-nowrap">
                        {row.homeworkPercent !== null ? `${row.homeworkPercent}%` : '—'}
                      </td>

                      <td className="py-3 px-3 font-mono font-bold tabular-nums text-[#0F1E2E] whitespace-nowrap">
                        {row.activityPercent !== null ? `${row.activityPercent}%` : '—'}
                      </td>

                      <td className="py-3 px-3 font-mono font-black tabular-nums whitespace-nowrap">
                        <span className="px-2 py-1 rounded-lg bg-[#0B3B32] text-white">
                          {row.overallScore}%
                        </span>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openAwardModal(row)}
                            className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 bg-[#FAF5EB] border border-[#9E7221]/45 text-[#8A641E] hover:bg-[#9E7221] hover:text-white rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                          >
                            <Award className="w-3.5 h-3.5" />
                            <span>منح جائزة</span>
                            {row.awardCount > 0 && (
                              <span className="font-mono">({row.awardCount})</span>
                            )}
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
