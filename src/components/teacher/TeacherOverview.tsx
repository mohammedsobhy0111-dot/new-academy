import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  BarChart3,
  BellRing,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Database,
  ExternalLink,
  FileSpreadsheet,
  GraduationCap,
  Layers,
  LayoutGrid,
  Megaphone,
  MessageSquare,
  Palette,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../../firebase';
import {
  CALENDAR_MONTH_NAME_TO_NUMBER,
  createDocId,
  DEFAULT_TEACHER_PROFILES,
  emailToTeacherDocId,
  FIELD_LIMITS,
  studentBelongsToTeacher,
  SUBJECT_OPTIONS,
  type Accomplishment,
  type Announcement,
  type AuditLogEntry,
  type ClassGroup,
  type ClassSession,
  type FormResponse,
  type Honor,
  type LessonSummary,
  type ParentAlert,
  type PortalRegistration,
  type ScheduleItem,
  type Student,
  type StudentRecord,
  type StudentTeacherLink,
  type SupportMessage,
  type SurveyForm,
  type TeacherPageTab,
  type TeacherProfile,
  type TeacherTask,
} from '../../types';
import { recordAuditLog, type AuditActorContext } from '../../utils/auditLog';
import { extractMethodologyFromPageTabs } from '../../utils/methodologyConfig';
import { compileMonthlyReportsForStudents } from '../../utils/monthlyReportAutomation';
import { buildPortalUrl } from '../../utils/portalUrls';
import type { ContentSubTab } from './PortalContentManager';
import type { ScopedTeacherContext } from './TeachersRosterManager';
import { TeacherVisualAnalytics } from './TeacherVisualAnalytics';
import { TableExportActions } from '../center/TableExportActions';

export type OverviewTargetSection =
  | 'overview'
  | 'groups'
  | 'sessions'
  | 'students'
  | 'registrations'
  | 'manual'
  | 'honors'
  | 'parent_alerts'
  | 'teacher_page_tabs'
  | 'subject_tabs'
  | 'support_inbox'
  | 'teachers'
  | 'content'
  | 'surveys'
  | 'appearance'
  | 'access';

interface TeacherOverviewProps {
  teacherDisplayName: string;
  scopedTeacher?: ScopedTeacherContext | null;
  isCenterAdmin?: boolean;
  isPrimaryOwner?: boolean;
  groupsCount?: number;
  groups?: ClassGroup[];
  studentLinks?: StudentTeacherLink[];
  students: Student[];
  records?: StudentRecord[];
  sessions: ClassSession[];
  schedules: ScheduleItem[];
  parentAlerts: ParentAlert[];
  teacherProfiles: TeacherProfile[];
  teacherPageTabs?: TeacherPageTab[];
  registrations?: PortalRegistration[];
  honors?: Honor[];
  summaries?: LessonSummary[];
  announcements?: Announcement[];
  accomplishments?: Accomplishment[];
  teacherTasks?: TeacherTask[];
  supportMessages?: SupportMessage[];
  forms?: SurveyForm[];
  formResponses?: FormResponse[];
  auditLogs?: AuditLogEntry[];
  isEmptyCenter: boolean;
  seeding: boolean;
  onSeedData: () => void;
  onNavigate: (section: OverviewTargetSection, contentTab?: ContentSubTab) => void;
  onStartSessionFromSchedule: (schedule: ScheduleItem) => void;
  onOpenStudentById?: (studentId: string) => void;
  onOpenTeacherSheet?: (teacherId: string) => void;
  onOpenTeacherAttendance?: (teacherId: string) => void;
  onSelectTeacherProfile?: (teacherId: string | null) => void;
  ownerId: string;
  auditActor?: AuditActorContext;
}

const JS_DAY_TO_ARABIC: Record<number, string> = {
  0: 'الأحد',
  1: 'الإثنين',
  2: 'الثلاثاء',
  3: 'الأربعاء',
  4: 'الخميس',
  5: 'الجمعة',
  6: 'السبت',
};

export const TeacherOverview: React.FC<TeacherOverviewProps> = ({
  scopedTeacher = null,
  isCenterAdmin = true,
  isPrimaryOwner = false,
  groupsCount = 0,
  groups = [],
  studentLinks = [],
  students,
  records = [],
  sessions,
  schedules,
  parentAlerts,
  teacherProfiles,
  teacherPageTabs = [],
  registrations = [],
  honors = [],
  summaries = [],
  announcements = [],
  accomplishments = [],
  teacherTasks = [],
  supportMessages = [],
  forms = [],
  formResponses = [],
  auditLogs = [],
  isEmptyCenter,
  seeding,
  onSeedData,
  onNavigate,
  onStartSessionFromSchedule,
  onOpenStudentById,
  onOpenTeacherSheet,
  ownerId,
  auditActor,
}) => {
  // Quick inline "+ إضافة معلم جديد" state for Top / Center Admin
  const [showAddTeacherForm, setShowAddTeacherForm] = useState(false);
  const [adminReportTeacherId, setAdminReportTeacherId] = useState<string>('all');
  const [newName, setNewName] = useState('');
  const [newSubject, setNewSubject] = useState<string>(SUBJECT_OPTIONS[0]);
  const [newCustomSubject, setNewCustomSubject] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newTeacherPassword, setNewTeacherPassword] = useState('');
  const [newBio, setNewBio] = useState('');
  const [newVisible, setNewVisible] = useState(true);
  const [savingTeacher, setSavingTeacher] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [createdNotice, setCreatedNotice] = useState<{ id: string; name: string } | null>(null);

  // Instant student code / name lookup for Scoped Teacher
  const [codeLookup, setCodeLookup] = useState('');

  const todayArabicDay = JS_DAY_TO_ARABIC[new Date().getDay()] || 'السبت';
  const currentMonthPrefix = new Date().toISOString().slice(0, 7);
  const todayDateFormatted = new Date().toLocaleDateString('ar-EG', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const mergedTeachers = useMemo(() => {
    const byId = new Map<string, TeacherProfile>();
    DEFAULT_TEACHER_PROFILES.forEach((d) => byId.set(d.id, d));
    teacherProfiles.forEach((p) => byId.set(p.id, p));
    return Array.from(byId.values()).sort((a, b) => a.displayOrder - b.displayOrder);
  }, [teacherProfiles]);

  // Platform-wide Totals + per-teacher aggregate breakdown (for Center Admin read-only dashboard)
  const platformTotals = useMemo(() => {
    const totalStudents = students.length;
    const totalDue = students.reduce((acc, s) => acc + (Number(s.tuitionAmountDue) || 0), 0);
    const totalPaid = students.reduce((acc, s) => acc + (Number(s.tuitionAmountPaid) || 0), 0);
    const totalRemaining = students.reduce(
      (acc, s) => acc + Math.max(0, (Number(s.tuitionAmountDue) || 0) - (Number(s.tuitionAmountPaid) || 0)),
      0
    );
    const monthlyCollectedFromRecords = records
      .filter(
        (r) =>
          r.recordType === 'tuition_payment' &&
          (r.dateLabel || '').startsWith(currentMonthPrefix)
      )
      .reduce((acc, r) => acc + (Number(r.amount) || 0), 0);
    const paidStatusCounts = {
      paid: students.filter((s) => s.tuitionStatus === 'مدفوع').length,
      partial: students.filter((s) => s.tuitionStatus === 'جزئي').length,
      unpaid: students.filter((s) => s.tuitionStatus === 'غير مدفوع').length,
    };

    return {
      totalStudents,
      totalDue,
      totalPaid,
      totalRemaining,
      monthlyCollectedFromRecords,
      totalSessions: sessions.length,
      totalGroups: groups.length,
      paidStatusCounts,
    };
  }, [students, records, sessions.length, groups.length, currentMonthPrefix]);

  const teacherStatsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        studentCount: number;
        groupCount: number;
        sessionCount: number;
        totalCollected: number;
        totalRemaining: number;
        monthlyCollected: number;
        gradeBreakdown: { grade: string; count: number }[];
      }
    >();

    mergedTeachers.forEach((tp) => {
      const sheetStudents = students.filter((s) =>
        studentBelongsToTeacher(s, tp.id, studentLinks)
      );
      const sheetStudentIds = new Set(sheetStudents.map((s) => s.id));
      const gradeMap = new Map<string, number>();
      let totalCollected = 0;
      let totalRemaining = 0;

      sheetStudents.forEach((s) => {
        const g = s.gradeLevel || 'غير محدد';
        gradeMap.set(g, (gradeMap.get(g) || 0) + 1);
        const paid = Number(s.tuitionAmountPaid) || 0;
        const due = Number(s.tuitionAmountDue) || 0;
        totalCollected += paid;
        totalRemaining += Math.max(0, due - paid);
      });
      const gradeBreakdown = Array.from(gradeMap.entries()).map(([grade, count]) => ({
        grade,
        count,
      }));

      const monthlyCollected = records
        .filter(
          (r) =>
            r.recordType === 'tuition_payment' &&
            (r.dateLabel || '').startsWith(currentMonthPrefix) &&
            (r.teacherId === tp.id || sheetStudentIds.has(r.studentId))
        )
        .reduce((acc, r) => acc + (Number(r.amount) || 0), 0);

      const groupCount = groups.filter((g) => g.teacherId === tp.id).length;
      const sessionCount = sessions.filter((s) => s.teacherId === tp.id).length;

      map.set(tp.id, {
        studentCount: sheetStudents.length,
        groupCount,
        sessionCount,
        totalCollected,
        totalRemaining,
        monthlyCollected,
        gradeBreakdown,
      });
    });

    return map;
  }, [mergedTeachers, students, studentLinks, groups, sessions, records, currentMonthPrefix]);

  const openAlerts = useMemo(
    () => parentAlerts.filter((a) => a.status !== 'تمت المتابعة'),
    [parentAlerts]
  );

  const currentMonthReportSummary = useMemo(() => {
    const now = new Date();
    const mNum = now.getMonth() + 1;
    const yr = now.getFullYear();
    const monthName =
      Object.entries(CALENDAR_MONTH_NAME_TO_NUMBER).find(([, n]) => n === mNum)?.[0] || 'سبتمبر';
    const targetTid = scopedTeacher?.id || mergedTeachers[0]?.id || 'default';
    const methodCfg = extractMethodologyFromPageTabs(teacherPageTabs, targetTid);
    const compiled = compileMonthlyReportsForStudents({
      students,
      sessions,
      records,
      year: yr,
      monthNumber: mNum,
      monthName,
      teacher: mergedTeachers.find((t) => t.id === targetTid) || null,
      methodology: methodCfg,
      existingAlerts: parentAlerts,
      teacherId: targetTid,
    });
    const active = compiled.filter((c) => c.hasMonthActivity);
    const queued = active.filter((c) => Boolean(c.existingAlert));
    return {
      monthName,
      year: yr,
      activeCount: active.length,
      queuedCount: queued.length,
    };
  }, [scopedTeacher?.id, mergedTeachers, teacherPageTabs, students, sessions, records, parentAlerts]);

  const sortedSchedules = useMemo(() => {
    const active = schedules.filter((s) => s.isActive);
    return [...active].sort((a, b) => {
      const aToday = a.dayOfWeek === todayArabicDay ? 1 : 0;
      const bToday = b.dayOfWeek === todayArabicDay ? 1 : 0;
      return bToday - aToday;
    });
  }, [schedules, todayArabicDay]);

  const codeLookupMatches = useMemo(() => {
    const q = codeLookup.trim().toLowerCase();
    if (!q) return [];
    const exactCode = students.filter((s) => s.studentCode.trim().toLowerCase() === q);
    if (exactCode.length > 0) return exactCode;
    return students
      .filter(
        (s) =>
          s.studentCode.toLowerCase().includes(q) ||
          s.fullName.toLowerCase().includes(q) ||
          (s.studentPhone || '').includes(q) ||
          (s.parentPhone || '').includes(q)
      )
      .slice(0, 6);
  }, [codeLookup, students]);

  const resolvedNewSubject =
    newSubject === '__custom__' ? newCustomSubject.trim() : newSubject.trim();

  const handleQuickAddTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);

    const trimmedName = newName.trim();
    if (!trimmedName || !resolvedNewSubject) {
      setAddError('يرجى إدخال اسم المعلم والمادة الدراسية.');
      return;
    }

    const normalizedEmail = newEmail.trim().toLowerCase();
    if (normalizedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setAddError('صيغة البريد الإلكتروني غير صحيحة.');
      return;
    }
    const trimmedPass = newTeacherPassword.trim();
    if (normalizedEmail && trimmedPass.length > 0 && trimmedPass.length < 6) {
      setAddError('كلمة مرور الأمان للمعلم يجب أن تكون 6 أحرف أو أرقام على الأقل.');
      return;
    }

    setSavingTeacher(true);
    const id = createDocId('tch');
    const path = `teacher_profiles/${id}`;

    try {
      await setDoc(doc(db, 'teacher_profiles', id), {
        name: trimmedName.slice(0, FIELD_LIMITS.fullNameMax),
        subject: resolvedNewSubject.slice(0, FIELD_LIMITS.fullNameMax),
        title: `معلم ${resolvedNewSubject}`.slice(0, FIELD_LIMITS.fullNameMax),
        bio: newBio.trim().slice(0, 1500),
        highlights: '',
        phone: newPhone.trim().slice(0, FIELD_LIMITS.parentPhoneMax),
        photoUrl: '',
        displayOrder: mergedTeachers.length + 1,
        isVisible: newVisible,
        updatedBy: ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (normalizedEmail && isPrimaryOwner) {
        const authDocId = emailToTeacherDocId(normalizedEmail);
        await setDoc(doc(db, 'authorized_teachers', authDocId), {
          email: normalizedEmail,
          displayName: trimmedName.slice(0, FIELD_LIMITS.fullNameMax),
          roleTitle: `معلم ${resolvedNewSubject}`.slice(0, FIELD_LIMITS.roleTitleMax),
          isActive: true,
          accessRole: 'teacher',
          teacherProfileId: id,
          assignedSubject: resolvedNewSubject.slice(0, 120),
          assignedTeacherName: trimmedName.slice(0, 120),
          addedBy: ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (trimmedPass.length >= 6 && auth.currentUser) {
          const idToken = await auth.currentUser.getIdToken();
          const hashResp = await fetch('/api/teachers/hash-password', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ password: trimmedPass }),
          });
          if (hashResp.ok) {
            const { salt, passwordHash } = (await hashResp.json()) as {
              salt: string;
              passwordHash: string;
            };
            await setDoc(doc(db, 'teacher_passcodes', authDocId), {
              email: normalizedEmail,
              salt,
              passwordHash,
              isEnabled: true,
              updatedBy: ownerId,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }

        await recordAuditLog(auditActor, {
          action: 'permission_update',
          targetType: 'authorized_teacher',
          targetId: authDocId,
          targetName: trimmedName,
          teacherId: id,
          summary: `إضافة المعلم ${trimmedName} (${resolvedNewSubject}) وربط البريد ${normalizedEmail}`,
        });
      }

      setCreatedNotice({ id, name: trimmedName });
      setNewName('');
      setNewSubject(SUBJECT_OPTIONS[0]);
      setNewCustomSubject('');
      setNewPhone('');
      setNewEmail('');
      setNewTeacherPassword('');
      setNewBio('');
      setNewVisible(true);
      setShowAddTeacherForm(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    } finally {
      setSavingTeacher(false);
    }
  };

  // ============================================================================
  // 1. PLATFORM ADMIN LANDING VIEW: Read-Only Platform Totals + Appearance/Admin
  //    (Strictly NO adding students, NO support inbox, NO impersonating sheets)
  // ============================================================================
  if (!scopedTeacher && isCenterAdmin) {
    const selectedAdminTeacher =
      adminReportTeacherId === 'all'
        ? null
        : mergedTeachers.find((t) => t.id === adminReportTeacherId) || null;

    return (
      <div className="space-y-6">
        {/* Clean Action Header */}
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#8A641E] mb-1">{todayDateFormatted}</p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0F1E2E]">
              إدارة السنتر، الصلاحيات، والتقارير التحليلية
            </h1>
            <p className="text-sm text-[#4A5568] mt-1">
              لوحة الإدارة العليا لإضافة المعلمين ومنح الصلاحيات واستعراض الرسومات البيانية وإحصائيات كل معلم والسنتر بالكامل — إضافة الطلاب تتم من حساب كل معلم فقط.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {isEmptyCenter && (
              <button
                type="button"
                onClick={onSeedData}
                disabled={seeding}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#FAF5EB] border border-[#9E7221]/40 text-[#8A641E] text-xs font-semibold rounded-lg hover:bg-[#F3ECD9] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Database className="w-4 h-4" />
                <span>{seeding ? 'جاري التجهيز...' : 'تعبئة بيانات تجريبية عامة'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setAddError(null);
                setShowAddTeacherForm((prev) => !prev);
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4 text-[#F5D08A]" />
              <span>إضافة معلم جديد</span>
            </button>
          </div>
        </div>

        {/* Center-wide Financial & Operational Totals Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 bg-white border border-[#E5E0D5] rounded-2xl divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#E5E0D5]">
          <div className="p-5">
            <p className="text-xs text-[#64748B]">إجمالي الطلاب بالمنصة</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#0F1E2E] tabular-nums">
              {platformTotals.totalStudents.toLocaleString('en-US')}
            </p>
            <p className="text-[11px] text-[#64748B] mt-1 tabular-nums">
              عبر {mergedTeachers.length} معلمين · {platformTotals.totalGroups} مجموعة
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs text-[#64748B]">إجمالي المصاريف المحصلة</p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#0D6E52] tabular-nums">
              {platformTotals.totalPaid.toLocaleString('en-US')} ج.م
            </p>
            <p className="text-[11px] text-[#64748B] mt-1 tabular-nums">
              هذا الشهر: {platformTotals.monthlyCollectedFromRecords.toLocaleString('en-US')} ج.م
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs text-[#64748B]">المصاريف المتبقية (الناقصة)</p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#B91C1C] tabular-nums">
              {platformTotals.totalRemaining.toLocaleString('en-US')} ج.م
            </p>
            <p className="text-[11px] text-[#64748B] mt-1 tabular-nums">
              مستحق كلي: {platformTotals.totalDue.toLocaleString('en-US')} ج.م
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs text-[#64748B]">حالات السداد بالسنتر</p>
            <p className="mt-1 font-display text-xl font-bold text-[#0F1E2E] tabular-nums">
              {platformTotals.paidStatusCounts.paid} خالص
            </p>
            <p className="text-[11px] text-[#64748B] mt-1 tabular-nums">
              {platformTotals.paidStatusCounts.partial} جزئي · {platformTotals.paidStatusCounts.unpaid} غير مدفوع
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs text-[#64748B]">إجمالي الحصص والامتحانات</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#8A641E] tabular-nums">
              {platformTotals.totalSessions.toLocaleString('en-US')}
            </p>
            <p className="text-[11px] text-[#64748B] mt-1">مسجلة بواسطة المعلمين</p>
          </div>
        </div>

        {/* Sequential 01-05 Operational Flow & Monthly Auto-Reports Strip (Admin) */}
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-[#0F1E2E]">
                التسلسل التشغيلي للسنتر والتقارير الشهرية ({currentMonthReportSummary.monthName}{' '}
                {currentMonthReportSummary.year})
              </h2>
              <p className="text-xs text-[#64748B] tabular-nums">
                التقارير الشهرية الجاهزة هذا الشهر:{' '}
                <strong className="text-[#0D6E52]">{currentMonthReportSummary.activeCount}</strong>{' '}
                (مدرجة بالتنبيهات: {currentMonthReportSummary.queuedCount})
              </p>
            </div>
            <a
              href={buildPortalUrl({ page: 'teacher_portal', sec: 'parent_alerts' })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF5EB] border border-[#9E7221]/40 text-[#8A641E] text-xs font-semibold rounded-lg hover:bg-[#F3ECD9]"
            >
              <span>فتح التنبيهات والتقارير في صفحة جديدة</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {[
              {
                num: '01',
                title: 'المعلمون والشيتات',
                desc: 'إضافة وتنظيم شيتات المعلمين',
                sec: 'teachers' as const,
              },
              {
                num: '02',
                title: 'الحصص والغياب',
                desc: 'تحضير يومي ومعايير فورية',
                sec: 'sessions' as const,
              },
              {
                num: '03',
                title: 'تنبيهات ولي الأمر',
                desc: `${openAlerts.length} تنبيه قيد المتابعة`,
                sec: 'parent_alerts' as const,
              },
              {
                num: '04',
                title: 'التقارير الشهرية التلقائية',
                desc: `${currentMonthReportSummary.activeCount} تقرير لشهر ${currentMonthReportSummary.monthName}`,
                sec: 'students' as const,
              },
              {
                num: '05',
                title: 'المحتوى والمظهر',
                desc: 'أقسام البوابة والصلاحيات',
                sec: 'appearance' as const,
              },
            ].map((step) => (
              <div
                key={step.num}
                className="p-3 rounded-xl border border-[#E5E0D5] bg-[#FAF8F5] flex flex-col justify-between gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#9E7221]">{step.num}</span>
                  <a
                    href={buildPortalUrl({ page: 'teacher_portal', sec: step.sec })}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="فتح في صفحة جديدة"
                    className="p-1 text-[#64748B] hover:text-[#0B3B32]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(step.sec)}
                  className="text-right cursor-pointer"
                >
                  <p className="text-xs font-bold text-[#0F1E2E] hover:text-[#0B3B32]">
                    {step.title}
                  </p>
                  <p className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">{step.desc}</p>
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Platform Admin Exclusive Tools */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('appearance')}
            className="text-right bg-white border border-[#E5E0D5] hover:border-[#0B3B32] rounded-xl p-5 space-y-2 transition-colors cursor-pointer"
          >
            <Palette className="w-5 h-5 text-[#0B3B32]" />
            <h3 className="font-display text-base font-bold text-[#0F1E2E]">
              تصميم وإظهار/إخفاء الأقسام
            </h3>
            <p className="text-xs text-[#64748B]">
              التحكم في نصوص الشاشة الرئيسية والألوان وإظهار أو إخفاء أي قسم للزوار.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('content', 'announcements')}
            className="text-right bg-white border border-[#E5E0D5] hover:border-[#0B3B32] rounded-xl p-5 space-y-2 transition-colors cursor-pointer"
          >
            <Megaphone className="w-5 h-5 text-[#8A641E]" />
            <h3 className="font-display text-base font-bold text-[#0F1E2E]">حاجات تهمك</h3>
            <p className="text-xs text-[#64748B]">
              نشر النصائح، الكورسات، والمنشورات الدورية لأولياء الأمور والطلاب.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('teachers')}
            className="text-right bg-white border border-[#E5E0D5] hover:border-[#0B3B32] rounded-xl p-5 space-y-2 transition-colors cursor-pointer"
          >
            <GraduationCap className="w-5 h-5 text-[#0D6E52]" />
            <h3 className="font-display text-base font-bold text-[#0F1E2E]">
              إدارة المعلمين وكلمات المرور
            </h3>
            <p className="text-xs text-[#64748B]">
              إضافة المعلمين وتعديل بياناتهم وتحديد كلمة المرور الخاصة بكل معلم.
            </p>
          </button>

          {isPrimaryOwner && (
            <button
              type="button"
              onClick={() => onNavigate('access')}
              className="text-right bg-white border border-[#E5E0D5] hover:border-[#0B3B32] rounded-xl p-5 space-y-2 transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-5 h-5 text-[#9E7221]" />
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                صلاحيات المعلمين والإدارة
              </h3>
              <p className="text-xs text-[#64748B]">
                ربط بريد كل معلم بحسابه المستقل وتحديد صلاحيات الإدارة العليا.
              </p>
            </button>
          )}
        </div>

        {/* Success Notice after adding a teacher */}
        {createdNotice && (
          <div className="p-4 rounded-xl bg-[#ECFDF5] border border-[#10B981]/30 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#065F46]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                تمت إضافة {createdNotice.name} بنجاح. يمكنك ضبط كلمة المرور والصلاحية من قسم المعلمين.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('teachers')}
                className="px-3.5 py-1.5 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer whitespace-nowrap"
              >
                فتح إدارة المعلمين
              </button>
              <button
                type="button"
                onClick={() => setCreatedNotice(null)}
                className="p-1 text-[#065F46] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Inline Add Teacher Form */}
        {showAddTeacherForm && (
          <form
            onSubmit={handleQuickAddTeacher}
            className="bg-white border border-[#9E7221]/50 rounded-2xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0F1E2E]">
                  إضافة معلم جديد للسنتر
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  يدير المعلم طلابه وحصصه واستطلاعاته ورسائل الدعم الخاصة به فور دخول حسابه.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddTeacherForm(false)}
                className="p-1.5 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {addError && (
              <div className="p-3 rounded-lg bg-[#FEF2F2] text-xs text-[#B91C1C]">{addError}</div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  اسم المعلم *
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.fullNameMax}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="مثال: مستر محمود حسن"
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  المادة الدراسية *
                </label>
                <select
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-semibold"
                >
                  {SUBJECT_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                  <option value="__custom__">مادة أخرى...</option>
                </select>
                {newSubject === '__custom__' && (
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.fullNameMax}
                    value={newCustomSubject}
                    onChange={(e) => setNewCustomSubject(e.target.value)}
                    placeholder="اكتب اسم المادة..."
                    className="mt-2 w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  رقم الهاتف (اختياري)
                </label>
                <input
                  type="tel"
                  maxLength={FIELD_LIMITS.parentPhoneMax}
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="010xxxxxxxx"
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
                />
              </div>

              {isPrimaryOwner && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                      جيميل دخول المعلم (اختياري)
                    </label>
                    <input
                      type="email"
                      maxLength={FIELD_LIMITS.emailMax}
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="teacher@gmail.com"
                      dir="ltr"
                      className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono text-left"
                    />
                  </div>
                  {newEmail.trim() && (
                    <div>
                      <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                        كلمة مرور الأمان للمعلم (اختياري - 6 أحرف+)
                      </label>
                      <input
                        type="password"
                        maxLength={128}
                        value={newTeacherPassword}
                        onChange={(e) => setNewTeacherPassword(e.target.value)}
                        placeholder="باسوورد إضافي بعد جوجل..."
                        dir="ltr"
                        className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono text-left"
                      />
                    </div>
                  )}
                </>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                نبذة سريعة عن المعلم (اختياري)
              </label>
              <input
                type="text"
                maxLength={500}
                value={newBio}
                onChange={(e) => setNewBio(e.target.value)}
                placeholder="مثال: خبرة في شرح المادة للمراحل الابتدائية والإعدادية والثانوية..."
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#E5E0D5]">
              <label className="inline-flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newVisible}
                  onChange={(e) => setNewVisible(e.target.checked)}
                  className="accent-[#9E7221] w-4 h-4"
                />
                <span>إظهار المعلم في صفحة الطلاب</span>
              </label>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowAddTeacherForm(false)}
                  className="px-4 py-2 border border-[#D8D1C4] text-xs font-semibold text-[#4A5568] rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingTeacher}
                  className="px-5 py-2 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
                >
                  {savingTeacher ? 'جاري الحفظ...' : 'حفظ المعلم'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Admin Scope Switcher: Whole Center vs Individual Teacher Visual Reports */}
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-[#0F1E2E]">
                تقارير ورسومات بيانية لكل معلم والسنتر
              </h2>
              <p className="text-xs text-[#64748B]">
                اختر «التقرير العام» لمقارنة جميع المعلمين، أو اختر أي معلم لعرض تقاريره ورسوماته البيانية المستقلة
              </p>
            </div>
            {selectedAdminTeacher && (
              <button
                type="button"
                onClick={() => setAdminReportTeacherId('all')}
                className="text-xs font-bold text-[#0B3B32] hover:underline cursor-pointer"
              >
                العودة للتقرير العام للسنتر ←
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAdminReportTeacherId('all')}
              className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                adminReportTeacherId === 'all'
                  ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                  : 'bg-[#FAF8F5] border-[#D8D1C4] text-[#0F1E2E] hover:border-[#9E7221]'
              }`}
            >
              التقرير العام للسنتر (كل المعلمين · {mergedTeachers.length})
            </button>
            {mergedTeachers.map((tp) => {
              const active = adminReportTeacherId === tp.id;
              const stats = teacherStatsMap.get(tp.id);
              return (
                <button
                  key={tp.id}
                  type="button"
                  onClick={() => setAdminReportTeacherId(tp.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#9E7221] border-[#9E7221] text-white'
                      : 'bg-[#FAF8F5] border-[#D8D1C4] text-[#0F1E2E] hover:border-[#0B3B32]'
                  }`}
                >
                  {tp.name} ({tp.subject}) · {stats?.studentCount ?? 0} طالب
                </button>
              );
            })}
          </div>
        </div>

        {/* Corporate Recharts Visual Analytics & 360° Diagnostics */}
        <TeacherVisualAnalytics
          mode={selectedAdminTeacher ? 'teacher_report' : 'center_overview'}
          teacher={selectedAdminTeacher}
          teacherProfiles={mergedTeachers}
          students={students}
          records={records}
          sessions={sessions}
          groups={groups}
          parentAlerts={parentAlerts}
          studentLinks={studentLinks}
          teacherPageTabs={teacherPageTabs}
          schedules={schedules}
          registrations={registrations}
          honors={honors}
          summaries={summaries}
          announcements={announcements}
          accomplishments={accomplishments}
          teacherTasks={teacherTasks}
          supportMessages={supportMessages}
          forms={forms}
          formResponses={formResponses}
          auditLogs={auditLogs}
          onInspectTeacher={(tid) => setAdminReportTeacherId(tid)}
          onOpenStudentById={onOpenStudentById}
          onNavigateAction={(target, tab) => onNavigate(target, tab)}
        />

        {/* Read-Only Per-Teacher Aggregate Summary Table */}
        <div className="bg-white border border-[#E5E0D5] rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#8A641E]" />
              <div>
                <h2 className="font-display text-lg font-bold text-[#0F1E2E]">
                  ملخص الإجماليات حسب المعلم (للاطلاع فقط)
                </h2>
                <p className="text-xs text-[#64748B]">
                  أرقام مجمعة لكل معلم بدون التعديل على بيانات طلابه أو الاطلاع على رسائل الدعم.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <TableExportActions
                filename="center_teachers_summary"
                headers={[
                  'المعلم',
                  'المادة',
                  'عدد الطلاب',
                  'المجموعات',
                  'الحصص',
                  'إجمالي المحصل (ج.م)',
                  'المحصل هذا الشهر (ج.م)',
                  'المتبقي (ج.م)',
                  'توزيع الصفوف',
                ]}
                rows={mergedTeachers.map((teacher) => {
                  const stats = teacherStatsMap.get(teacher.id) || {
                    studentCount: 0,
                    groupCount: 0,
                    sessionCount: 0,
                    totalCollected: 0,
                    totalRemaining: 0,
                    monthlyCollected: 0,
                    gradeBreakdown: [],
                  };
                  return [
                    teacher.name,
                    teacher.subject,
                    stats.studentCount,
                    stats.groupCount,
                    stats.sessionCount,
                    stats.totalCollected,
                    stats.monthlyCollected,
                    stats.totalRemaining,
                    stats.gradeBreakdown.length > 0
                      ? stats.gradeBreakdown.map((g) => `${g.grade} (${g.count})`).join(' · ')
                      : '—',
                  ];
                })}
              />
              <button
                type="button"
                onClick={() => onNavigate('teachers')}
                className="text-xs font-semibold text-[#8A641E] hover:underline cursor-pointer"
              >
                تعديل بيانات المعلمين وكلمات المرور ←
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead >
                <tr className="bg-[#F7F4EE] border-b border-[#E5E0D5] text-xs font-semibold text-[#4A5568]">
                  <th className="py-3 px-4">المعلم</th>
                  <th className="py-3 px-4">المادة</th>
                  <th className="py-3 px-4">عدد الطلاب</th>
                  <th className="py-3 px-4">المجموعات</th>
                  <th className="py-3 px-4">الحصص</th>
                  <th className="py-3 px-4">المحصل (كلي / الشهر)</th>
                  <th className="py-3 px-4">المتبقي</th>
                  <th className="py-3 px-4">توزيع الصفوف</th>
                  <th className="py-3 px-4">الشيت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E0D5]">
                {mergedTeachers.map((teacher) => {
                  const stats = teacherStatsMap.get(teacher.id) || {
                    studentCount: 0,
                    groupCount: 0,
                    sessionCount: 0,
                    totalCollected: 0,
                    totalRemaining: 0,
                    monthlyCollected: 0,
                    gradeBreakdown: [],
                  };
                  return (
                    <tr key={teacher.id} className="hover:bg-[#FAF8F5]">
                      <td className="py-3.5 px-4 font-bold text-[#0F1E2E] whitespace-nowrap">
                        {teacher.name}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold text-[#8A641E] whitespace-nowrap">
                        {teacher.subject}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-[#0F1E2E] tabular-nums">
                        {stats.studentCount}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[#334155] tabular-nums">
                        {stats.groupCount}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[#334155] tabular-nums">
                        {stats.sessionCount}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs font-bold text-[#0D6E52] tabular-nums whitespace-nowrap">
                        {stats.totalCollected.toLocaleString('en-US')} ج.م
                        <span className="block text-[11px] font-normal text-[#64748B]">
                          هذا الشهر: {stats.monthlyCollected.toLocaleString('en-US')} ج.م
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs font-bold text-[#B91C1C] tabular-nums whitespace-nowrap">
                        {stats.totalRemaining.toLocaleString('en-US')} ج.م
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#4A5568]">
                        {stats.gradeBreakdown.length > 0
                          ? stats.gradeBreakdown.map((g) => `${g.grade} (${g.count})`).join(' · ')
                          : '—'}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setAdminReportTeacherId(teacher.id);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="px-3 py-1.5 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer"
                          >
                            الرسومات والتقرير
                          </button>
                          {onOpenTeacherSheet && (
                            <button
                              type="button"
                              onClick={() => onOpenTeacherSheet(teacher.id)}
                              className="px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg hover:border-[#0B3B32] cursor-pointer"
                            >
                              الطلاب (للعرض)
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 2. ISOLATED TEACHER HUB: Sequential Workflow & Instant Code Lookup
  // ============================================================================
  const teacherTotalPaid = students.reduce((acc, s) => acc + (Number(s.tuitionAmountPaid) || 0), 0);
  const teacherTotalRemaining = students.reduce(
    (acc, s) => acc + Math.max(0, (Number(s.tuitionAmountDue) || 0) - (Number(s.tuitionAmountPaid) || 0)),
    0
  );

  const handleCodeLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (codeLookupMatches.length === 0 || !onOpenStudentById) return;
    onOpenStudentById(codeLookupMatches[0].id);
  };

  return (
    <div className="space-y-6">
      {/* Focused Teacher Header */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#8A641E] mb-1">
            {todayDateFormatted} · مادة: {scopedTeacher?.subject || 'المادة الدراسية'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0F1E2E]">
            حساب {scopedTeacher?.name || 'المعلم'}
          </h1>
          <p className="text-sm text-[#4A5568] mt-1">
            مساحتك المتسلسلة لإدارة طلابك بأكوادهم (١٠١+)، تحضير الحصص بالكود، متابعة المصاريف وتنبيهات الواتساب.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('students')}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#F5D08A]" />
            <span>فتح شيت الطلاب ({students.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('sessions')}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg hover:border-[#9E7221] cursor-pointer whitespace-nowrap"
          >
            <ClipboardCheck className="w-4 h-4 text-[#8A641E]" />
            <span>حصة جديدة / تحضير بالكود</span>
          </button>
        </div>
      </div>

      {/* Instant Student Code Lookup Card */}
      <div className="bg-white border border-[#9E7221]/40 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-[#0F1E2E]">
              بحث فوري بكود الطالب أو الاسم لفتح ملفه الكامل
            </h2>
            <p className="text-xs text-[#64748B]">
              اكتب كود الطالب (مثال: 101) واضغط Enter للانتقال مباشرة إلى درجاته وحضوره ومصاريفه.
            </p>
          </div>
          <span className="text-xs font-mono text-[#8A641E] tabular-nums">
            {students.length} طالب مسجل
          </span>
        </div>

        <form onSubmit={handleCodeLookupSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#64748B] absolute right-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={codeLookup}
              onChange={(e) => setCodeLookup(e.target.value)}
              placeholder="اكتب كود الطالب (101) أو اسمه أو رقم الهاتف..."
              className="w-full pr-10 pl-4 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-medium focus:outline-none focus:border-[#0B3B32]"
            />
          </div>
          <button
            type="submit"
            disabled={codeLookupMatches.length === 0 || !onOpenStudentById}
            className="px-5 py-2.5 bg-[#0F1E2E] text-white text-xs font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            فتح ملف الطالب
          </button>
        </form>

        {codeLookup.trim() !== '' && (
          <div className="pt-1">
            {codeLookupMatches.length === 0 ? (
              <p className="text-xs text-[#B91C1C]">
                لا يوجد طالب بهذا الكود أو الاسم في شيتك.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {codeLookupMatches.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onOpenStudentById?.(st.id)}
                    className="text-right p-3 bg-[#FAF8F5] hover:bg-[#FAF5EB] border border-[#E5E0D5] hover:border-[#9E7221] rounded-xl transition-colors cursor-pointer flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-[#0F1E2E] truncate">{st.fullName}</p>
                      <p className="text-[11px] text-[#64748B] truncate">
                        {st.gradeLevel} · {st.groupName || 'عام'}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-bold text-[#0B3B32] bg-white border border-[#D8D1C4] px-2.5 py-1 rounded-md shrink-0 tabular-nums">
                      #{st.studentCode}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Clean 4-Metric Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 bg-white border border-[#E5E0D5] rounded-xl divide-y md:divide-y-0 md:divide-x md:divide-x-reverse divide-[#E5E0D5]">
        <div className="p-5">
          <p className="text-xs text-[#64748B]">طلاب الشيت</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#0F1E2E] tabular-nums">
            {students.length}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">{groupsCount} مجموعة</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#64748B]">المصاريف المحصلة / المتبقية</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#0D6E52] tabular-nums">
            {teacherTotalPaid.toLocaleString('en-US')} ج.م
          </p>
          <p className="text-[11px] text-[#B91C1C] mt-0.5 tabular-nums">
            متبقي: {teacherTotalRemaining.toLocaleString('en-US')} ج.م
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#64748B]">الحصص والامتحانات</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#0F1E2E] tabular-nums">
            {sessions.length}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#64748B]">تنبيهات أولياء الأمور</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#B91C1C] tabular-nums">
            {openAlerts.length}
          </p>
        </div>
      </div>

      {/* Corporate Visual Analytics & 360° Diagnostics for this Individual Teacher */}
      <TeacherVisualAnalytics
        mode="teacher_report"
        teacher={
          mergedTeachers.find((t) => t.id === scopedTeacher?.id) ||
          (scopedTeacher
            ? {
                id: scopedTeacher.id,
                name: scopedTeacher.name,
                subject: scopedTeacher.subject,
                displayOrder: 1,
                isVisible: true,
              }
            : null)
        }
        teacherProfiles={mergedTeachers}
        students={students}
        records={records}
        sessions={sessions}
        groups={groups}
        parentAlerts={parentAlerts}
        studentLinks={studentLinks}
        teacherPageTabs={teacherPageTabs}
        schedules={schedules}
        registrations={registrations}
        honors={honors}
        summaries={summaries}
        announcements={announcements}
        accomplishments={accomplishments}
        teacherTasks={teacherTasks}
        supportMessages={supportMessages}
        forms={forms}
        formResponses={formResponses}
        auditLogs={auditLogs}
        onOpenStudentById={onOpenStudentById}
        onNavigateAction={(target, tab) => onNavigate(target, tab)}
      />

      {/* Ordered Sequential 01-05 Core Teacher Workflow & Monthly Reports */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-[#64748B]">
            مسار العمل المتسلسل (01 ← 05) والتقارير الشهرية التلقائية ({currentMonthReportSummary.monthName})
          </p>
          <span className="text-xs font-semibold text-[#0D6E52] tabular-nums">
            تقارير جاهزة لشهر {currentMonthReportSummary.monthName}: {currentMonthReportSummary.activeCount} طالب
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {[
            {
              num: '01',
              icon: <Users className="w-5 h-5 text-[#0B3B32]" />,
              title: 'الطلاب والشيت',
              desc: 'تسجيل الطلاب بأكواد متسلسلة ومتابعة كل صف دراسي.',
              sec: 'students' as const,
            },
            {
              num: '02',
              icon: <ClipboardCheck className="w-5 h-5 text-[#8A641E]" />,
              title: 'الحصص والغياب والمعايير',
              desc: 'تحضير الحصة وتنبيه غياب ومعايير التقييم فوراً.',
              sec: 'sessions' as const,
            },
            {
              num: '03',
              icon: <BellRing className="w-5 h-5 text-[#B91C1C]" />,
              title: 'تنبيهات ولي الأمر',
              desc: `${openAlerts.length} تنبيه جاهز للإرسال المباشر عبر واتساب.`,
              sec: 'parent_alerts' as const,
            },
            {
              num: '04',
              icon: <Calendar className="w-5 h-5 text-[#0D6E52]" />,
              title: 'التقارير الشهرية التلقائية',
              desc: `${currentMonthReportSummary.activeCount} تقرير شهري نشط (${currentMonthReportSummary.queuedCount} مدرج).`,
              sec: 'parent_alerts' as const,
            },
            {
              num: '05',
              icon: <LayoutGrid className="w-5 h-5 text-[#0F1E2E]" />,
              title: 'المحتوى والاستطلاعات',
              desc: 'تنظيم التابات، الملخصات، المجموعات والفورم.',
              sec: 'teacher_page_tabs' as const,
            },
          ].map((item) => (
            <div
              key={item.num}
              className="bg-white border border-[#E5E0D5] hover:border-[#0B3B32] rounded-xl p-4 flex flex-col justify-between gap-2.5 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                {item.icon}
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[#9E7221]">{item.num}</span>
                  <a
                    href={buildPortalUrl({ page: 'teacher_portal', sec: item.sec })}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="فتح في صفحة جديدة"
                    className="p-1 text-[#64748B] hover:text-[#0B3B32]"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(item.sec)}
                className="text-right space-y-1 cursor-pointer"
              >
                <h3 className="font-display text-sm font-bold text-[#0F1E2E]">{item.title}</h3>
                <p className="text-xs text-[#64748B] leading-relaxed">{item.desc}</p>
              </button>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <button
            type="button"
            onClick={() => onNavigate('manual')}
            className="text-right bg-[#FAF8F5] border border-[#E5E0D5] hover:border-[#0B3B32] rounded-xl p-4 flex items-center justify-between gap-3 cursor-pointer"
          >
            <div>
              <h4 className="font-display text-sm font-bold text-[#0F1E2E]">المصاريف والدرجات اليدوية</h4>
              <p className="text-[11px] text-[#64748B]">تسجيل دفعات أو درجات إضافية</p>
            </div>
            <Wallet className="w-4 h-4 text-[#0D6E52] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('groups')}
            className="text-right bg-[#FAF8F5] border border-[#E5E0D5] hover:border-[#0B3B32] rounded-xl p-4 flex items-center justify-between gap-3 cursor-pointer"
          >
            <div>
              <h4 className="font-display text-sm font-bold text-[#0F1E2E]">المجموعات والمواعيد</h4>
              <p className="text-[11px] text-[#64748B]">تنظيم القاعات وتسكين الطلاب</p>
            </div>
            <Layers className="w-4 h-4 text-[#0D6E52] shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('surveys')}
            className="text-right bg-[#FAF8F5] border border-[#E5E0D5] hover:border-[#0B3B32] rounded-xl p-4 flex items-center justify-between gap-3 cursor-pointer"
          >
            <div>
              <h4 className="font-display text-sm font-bold text-[#0F1E2E]">الفورم ورسائل الدعم</h4>
              <p className="text-[11px] text-[#64748B]">متابعة استطلاعات الطلاب والاستفسارات</p>
            </div>
            <ClipboardList className="w-4 h-4 text-[#0B3B32] shrink-0" />
          </button>
        </div>
      </div>

      {/* Scheduled Sessions Launchpad (only if teacher has schedules) */}
      {sortedSchedules.length > 0 && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#E5E0D5]">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#9E7221]" />
              <h2 className="font-display text-base font-bold text-[#0F1E2E]">
                حصص الجدول ({todayArabicDay})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('content', 'schedules')}
              className="text-xs font-semibold text-[#8A641E] hover:underline cursor-pointer"
            >
              تعديل الجدول
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {sortedSchedules.slice(0, 4).map((sch) => {
              const isToday = sch.dayOfWeek === todayArabicDay;
              return (
                <div
                  key={sch.id}
                  className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                    isToday
                      ? 'bg-[#FAF5EB]/70 border-[#9E7221]/50'
                      : 'bg-[#FAF8F5] border-[#E5E0D5]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs text-[#64748B] truncate">
                      <span
                        className={
                          isToday ? 'font-bold text-[#8A641E]' : 'font-semibold text-[#0F1E2E]'
                        }
                      >
                        {sch.dayOfWeek}
                      </span>{' '}
                      · <span className="font-mono tabular-nums">{sch.timeSlot}</span>
                    </p>
                    <p className="font-display text-sm font-bold text-[#0F1E2E] truncate mt-0.5">
                      {sch.title}
                    </p>
                    <p className="text-xs text-[#4A5568] truncate">
                      {sch.gradeLevel || 'عام'} · {sch.groupName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onStartSessionFromSchedule(sch)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 text-[#F5D08A]" />
                    <span>بدء الحصة</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

