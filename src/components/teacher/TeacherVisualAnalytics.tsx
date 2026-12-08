import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  FileText,
  Filter,
  GraduationCap,
  Layers,
  ListChecks,
  PieChart as PieChartIcon,
  Printer,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import {
  computeStudentMetrics,
  getPercentageTierLabel,
  matchesTeacherOwnership,
  studentBelongsToTeacher,
  type AcademicStatus,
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
import {
  extractMethodologyFromPageTabs,
  getCriterionLabel,
} from '../../utils/methodologyConfig';
import {
  computeTeacher360Diagnostics,
  type ActionNeedItem,
} from '../../utils/teacherDiagnostics360';
import { TableExportActions } from '../center/TableExportActions';

const ARABIC_MONTH_LABELS: Record<number, string> = {
  1: 'يناير',
  2: 'فبراير',
  3: 'مارس',
  4: 'أبريل',
  5: 'مايو',
  6: 'يونيو',
  7: 'يوليو',
  8: 'أغسطس',
  9: 'سبتمبر',
  10: 'أكتوبر',
  11: 'نوفمبر',
  12: 'ديسمبر',
};

interface TeacherVisualAnalyticsProps {
  mode: 'center_overview' | 'teacher_report';
  teacher?: TeacherProfile | null;
  teacherProfiles: TeacherProfile[];
  students: Student[];
  records: StudentRecord[];
  sessions: ClassSession[];
  groups: ClassGroup[];
  parentAlerts: ParentAlert[];
  studentLinks?: StudentTeacherLink[];
  teacherPageTabs?: TeacherPageTab[];
  schedules?: ScheduleItem[];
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
  onInspectTeacher?: (teacherId: string) => void;
  onOpenStudentById?: (studentId: string) => void;
  onNavigateAction?: (
    target: NonNullable<ActionNeedItem['targetSection']>,
    contentTab?: ActionNeedItem['targetContentTab']
  ) => void;
}

const TIER_COLORS: Record<AcademicStatus, string> = {
  ممتاز: '#0D6E52',
  'جيد جدا': '#10B981',
  جيد: '#D97706',
  'يحتاج متابعة': '#F59E0B',
  متعثر: '#DC2626',
};

const TIER_ORDER: AcademicStatus[] = [
  'ممتاز',
  'جيد جدا',
  'جيد',
  'يحتاج متابعة',
  'متعثر',
];

function formatMonthLabel(prefix: string): string {
  const parts = prefix.split('-');
  if (parts.length !== 2) return prefix;
  const year = parts[0];
  const monthNum = Number(parts[1]);
  const arName = ARABIC_MONTH_LABELS[monthNum] || parts[1];
  return `${arName} ${year}`;
}

function getCollectAmount(sess: ClassSession, recordFilterIds?: Set<string>): number {
  let sum = 0;
  sess.entries.forEach((e) => {
    if (recordFilterIds && !recordFilterIds.has(e.studentId)) return;
    if (Number(e.tuitionPaidAmount) > 0) {
      sum += Number(e.tuitionPaidAmount) || 0;
    }
  });
  return sum;
}

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
  unit?: string;
}

const CorporateTooltip: React.FC<{
  active?: boolean;
  label?: string;
  payload?: CustomTooltipPayloadItem[];
}> = ({ active, label, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div
      dir="rtl"
      className="bg-white/95 backdrop-blur-xs border border-[#D8D1C4] rounded-xl px-3.5 py-2.5 shadow-lg text-right space-y-1.5 min-w-[160px]"
    >
      {label && (
        <p className="text-xs font-bold text-[#0F1E2E] border-b border-[#E5E0D5] pb-1">
          {label}
        </p>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-[#4A5568]">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || '#0B3B32' }}
              />
              <span>{entry.name}</span>
            </span>
            <span className="font-mono font-bold text-[#0F1E2E] tabular-nums">
              {typeof entry.value === 'number'
                ? entry.value.toLocaleString('en-US')
                : entry.value}
              {entry.unit ? ` ${entry.unit}` : ''}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const TeacherVisualAnalytics: React.FC<TeacherVisualAnalyticsProps> = ({
  mode,
  teacher = null,
  teacherProfiles,
  students,
  records,
  sessions,
  groups,
  parentAlerts,
  studentLinks = [],
  teacherPageTabs = [],
  schedules = [],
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
  onInspectTeacher,
  onOpenStudentById,
  onNavigateAction,
}) => {
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedGrade, setSelectedGrade] = useState<string>('الكل');

  // Collect all available YYYY-MM month prefixes across sessions & records
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    const currentPrefix = new Date().toISOString().slice(0, 7);
    set.add(currentPrefix);
    sessions.forEach((s) => {
      if (s.sessionDate && s.sessionDate.length >= 7) {
        set.add(s.sessionDate.slice(0, 7));
      }
    });
    records.forEach((r) => {
      if (r.dateLabel && r.dateLabel.length >= 7) {
        set.add(r.dateLabel.slice(0, 7));
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [sessions, records]);

  // Scoped base data (either entire center or single teacher)
  const scopedBase = useMemo(() => {
    if (mode === 'center_overview' || !teacher) {
      return {
        students,
        records,
        sessions,
        groups,
        alerts: parentAlerts,
      };
    }
    const tStudents = students.filter((s) =>
      studentBelongsToTeacher(s, teacher.id, studentLinks)
    );
    const tRecords = records.filter((r) => r.teacherId === teacher.id);
    const tSessions = sessions.filter((s) =>
      matchesTeacherOwnership(s.teacherId, teacher, s.instructorName, s.title)
    );
    const tGroups = groups.filter((g) => g.teacherId === teacher.id);
    const tAlerts = parentAlerts.filter((a) => a.teacherId === teacher.id);

    return {
      students: tStudents,
      records: tRecords,
      sessions: tSessions,
      groups: tGroups,
      alerts: tAlerts,
    };
  }, [mode, teacher, students, records, sessions, groups, parentAlerts, studentLinks]);

  const teacherMethodology = useMemo(() => {
    const tid = teacher?.id || teacherProfiles[0]?.id || 'default';
    return extractMethodologyFromPageTabs(teacherPageTabs, tid);
  }, [teacher?.id, teacherProfiles, teacherPageTabs]);

  // Grade levels available in current scope
  const availableGrades = useMemo(() => {
    const set = new Set<string>();
    scopedBase.students.forEach((s) => {
      if (s.gradeLevel) set.add(s.gradeLevel);
    });
    return Array.from(set);
  }, [scopedBase.students]);

  // Filtered students/sessions/records by month & grade
  const filteredScope = useMemo(() => {
    const fStudents =
      selectedGrade === 'الكل'
        ? scopedBase.students
        : scopedBase.students.filter((s) => s.gradeLevel === selectedGrade);
    const studentIdSet = new Set(fStudents.map((s) => s.id));

    const fSessions = scopedBase.sessions.filter((s) => {
      const matchMonth =
        selectedMonth === 'all' || (s.sessionDate || '').startsWith(selectedMonth);
      const matchGrade =
        selectedGrade === 'الكل' ||
        s.gradeLevel === 'الكل' ||
        s.gradeLevel === selectedGrade;
      return matchMonth && matchGrade;
    });

    const fRecords = scopedBase.records.filter((r) => {
      const matchMonth =
        selectedMonth === 'all' || (r.dateLabel || '').startsWith(selectedMonth);
      const matchGrade = selectedGrade === 'الكل' || studentIdSet.has(r.studentId);
      return matchMonth && matchGrade;
    });

    const fAlerts = scopedBase.alerts.filter((a) => {
      const alertIso = a.createdAt?.toDate ? a.createdAt.toDate().toISOString().slice(0, 7) : '';
      const matchMonth =
        selectedMonth === 'all' || !alertIso || alertIso === selectedMonth;
      const matchGrade =
        selectedGrade === 'الكل' || Boolean(a.studentId && studentIdSet.has(a.studentId));
      return matchMonth && matchGrade;
    });

    return {
      students: fStudents,
      studentIdSet,
      sessions: fSessions,
      records: fRecords,
      alerts: fAlerts,
    };
  }, [scopedBase, selectedMonth, selectedGrade]);

  // Core KPI & Criteria Analytics
  const analytics = useMemo(() => {
    const stList = filteredScope.students;
    const sessList = filteredScope.sessions;
    const recList = filteredScope.records;
    const alertList = filteredScope.alerts;

    // Totals from student financial cards & monthly payments
    const totalDue = stList.reduce((acc, s) => acc + Math.max(0, Number(s.tuitionAmountDue) || 0), 0);

    let totalPaid = 0;
    if (selectedMonth === 'all') {
      totalPaid = stList.reduce((acc, s) => acc + Math.max(0, Number(s.tuitionAmountPaid) || 0), 0);
    } else {
      const fromRecords = recList
        .filter((r) => r.recordType === 'tuition_payment')
        .reduce((acc, r) => acc + (Number(r.amount) || 0), 0);
      const fromSessions = sessList.reduce(
        (acc, s) => acc + getCollectAmount(s, filteredScope.studentIdSet),
        0
      );
      totalPaid = fromRecords + fromSessions;
    }

    const totalRemaining =
      selectedMonth === 'all'
        ? stList.reduce(
            (acc, s) =>
              acc +
              Math.max(
                0,
                (Number(s.tuitionAmountDue) || 0) - (Number(s.tuitionAmountPaid) || 0)
              ),
            0
          )
        : Math.max(0, totalDue - totalPaid);

    const collectionRate =
      totalDue > 0 ? Math.min(100, Math.round((totalPaid / totalDue) * 100)) : totalPaid > 0 ? 100 : 0;

    // Session entry metrics
    let attTotal = 0;
    let attPresent = 0;
    let attExcused = 0;
    let attAbsent = 0;

    let hwCount = 0;
    let hwSum = 0;
    let studiedCount = 0;
    let studiedSum = 0;
    let recitCount = 0;
    let recitSum = 0;
    let actCount = 0;
    let actSum = 0;
    let examCount = 0;
    let examPctSum = 0;

    const customSums: Record<string, { sum: number; count: number }> = {};

    sessList.forEach((sess) => {
      const criteria = sess.enabledCriteria || ['attendance', 'homework', 'studied'];
      const hasExam =
        criteria.includes('exam') ||
        sess.assessmentType === 'امتحان حصة' ||
        sess.assessmentType === 'امتحان شامل';

      sess.entries.forEach((entry) => {
        if (selectedGrade !== 'الكل' && !filteredScope.studentIdSet.has(entry.studentId)) return;

        if (criteria.includes('attendance') || !sess.enabledCriteria) {
          attTotal += 1;
          if (entry.attendance === 'حضر') attPresent += 1;
          else if (entry.attendance === 'اعتذر') attExcused += 1;
          else attAbsent += 1;
        }

        if (criteria.includes('homework') && entry.homeworkStatus !== 'لا يوجد واجب') {
          hwCount += 1;
          if (entry.homeworkStatus === 'عمل الواجب') hwSum += 100;
          else if (entry.homeworkStatus === 'غير مكتمل') hwSum += 50;
        }

        if (criteria.includes('studied')) {
          studiedCount += 1;
          if (entry.studiedStatus === 'كان مذاكر') studiedSum += 100;
          else if (entry.studiedStatus === 'نصف مذاكرة') studiedSum += 50;
        }

        if (entry.recitationStatus) {
          recitCount += 1;
          if (entry.recitationStatus === 'أتقن التسميع') recitSum += 100;
          else if (entry.recitationStatus === 'تسميع متوسط') recitSum += 60;
        }

        if (entry.activityStatus) {
          actCount += 1;
          if (entry.activityStatus === 'تفاعل ممتاز') actSum += 100;
          else if (entry.activityStatus === 'متفاعل') actSum += 80;
          else if (entry.activityStatus === 'مشاركة محدودة') actSum += 45;
        }

        const maxS = entry.examMaxScore ?? sess.examMaxScore;
        if (
          hasExam &&
          typeof entry.examScore === 'number' &&
          typeof maxS === 'number' &&
          maxS > 0
        ) {
          examCount += 1;
          examPctSum += Math.min(100, Math.max(0, Math.round((entry.examScore / maxS) * 100)));
        }

        // Custom criteria tags
        if (entry.notes) {
          const re = /\[بند:([a-zA-Z0-9_-]+)=(\d{1,3})\]/g;
          let m: RegExpExecArray | null;
          while ((m = re.exec(entry.notes)) !== null) {
            const val = Math.min(100, Math.max(0, Number(m[2])));
            if (!customSums[m[1]]) customSums[m[1]] = { sum: 0, count: 0 };
            customSums[m[1]].sum += val;
            customSums[m[1]].count += 1;
          }
        }
      });
    });

    // Also include manual exam records
    recList.forEach((r) => {
      if (r.recordType === 'exam_grade' && typeof r.maxScore === 'number' && r.maxScore > 0) {
        examCount += 1;
        examPctSum += Math.min(100, Math.max(0, Math.round(((r.score || 0) / r.maxScore) * 100)));
      }
    });

    const attendanceRate = attTotal > 0 ? Math.round((attPresent / attTotal) * 100) : 0;
    const examAvgRate = examCount > 0 ? Math.round(examPctSum / examCount) : 0;
    const homeworkRate = hwCount > 0 ? Math.round(hwSum / hwCount) : 0;
    const studiedRate = studiedCount > 0 ? Math.round(studiedSum / studiedCount) : 0;
    const recitationRate = recitCount > 0 ? Math.round(recitSum / recitCount) : 0;
    const activityRate = actCount > 0 ? Math.round(actSum / actCount) : 0;

    // Tier distribution & Student Rankings
    const tierCounts: Record<AcademicStatus, number> = {
      ممتاز: 0,
      'جيد جدا': 0,
      جيد: 0,
      'يحتاج متابعة': 0,
      متعثر: 0,
    };

    const evaluatedStudents: Array<{
      student: Student;
      overallPercent: number | null;
      attendancePercent: number | null;
      examAvgPercent: number | null;
      absentCount: number;
      tierLabel: AcademicStatus;
      remainingDue: number;
    }> = [];

    stList.forEach((st) => {
      const m = computeStudentMetrics(st.id, sessList, recList, teacherMethodology);
      const tier =
        m.overallLevelPercent !== null
          ? getPercentageTierLabel(m.overallLevelPercent, teacherMethodology.thresholds).label
          : st.academicStatus || 'جيد';
      tierCounts[tier] = (tierCounts[tier] || 0) + 1;
      evaluatedStudents.push({
        student: st,
        overallPercent: m.overallLevelPercent,
        attendancePercent: m.attendancePercent,
        examAvgPercent: m.examAvgPercent,
        absentCount: m.absentCount,
        tierLabel: tier,
        remainingDue: Math.max(0, (Number(st.tuitionAmountDue) || 0) - (Number(st.tuitionAmountPaid) || 0)),
      });
    });

    const tierDonutData = TIER_ORDER.map((name) => ({
      name,
      value: tierCounts[name] || 0,
      color: TIER_COLORS[name],
    })).filter((d) => d.value > 0);

    const openAlerts = alertList.filter((a) => a.status === 'جديد').length;
    const resolvedAlerts = alertList.length - openAlerts;
    const alertResolutionRate =
      alertList.length > 0 ? Math.round((resolvedAlerts / alertList.length) * 100) : 100;

    // Top performers & attention needed
    const topPerformers = [...evaluatedStudents]
      .filter((e) => e.overallPercent !== null)
      .sort((a, b) => (b.overallPercent ?? 0) - (a.overallPercent ?? 0))
      .slice(0, 6);

    const needsAttention = [...evaluatedStudents]
      .filter(
        (e) =>
          (e.overallPercent !== null && e.overallPercent < teacherMethodology.thresholds.goodMin) ||
          e.absentCount >= 2 ||
          e.remainingDue > 0
      )
      .sort((a, b) => {
        const aScore = (a.overallPercent ?? 100) - a.absentCount * 10;
        const bScore = (b.overallPercent ?? 100) - b.absentCount * 10;
        return aScore - bScore;
      })
      .slice(0, 6);

    // Criteria Compliance Chart Data (respecting open methodology labels & custom criteria)
    const criteriaChartData: Array<{ name: string; percent: number; fill: string }> = [
      {
        name: getCriterionLabel(teacherMethodology, 'attendance', 'الحضور'),
        percent: attendanceRate,
        fill: '#0D6E52',
      },
      {
        name: getCriterionLabel(teacherMethodology, 'exam', 'الامتحانات'),
        percent: examAvgRate,
        fill: '#9E7221',
      },
      {
        name: getCriterionLabel(teacherMethodology, 'homework', 'الواجب'),
        percent: homeworkRate,
        fill: '#0B3B32',
      },
      {
        name: getCriterionLabel(teacherMethodology, 'studied', 'المذاكرة'),
        percent: studiedRate,
        fill: '#2563EB',
      },
      {
        name: getCriterionLabel(teacherMethodology, 'recitation', 'التسميع'),
        percent: recitationRate,
        fill: '#0F766E',
      },
      {
        name: getCriterionLabel(teacherMethodology, 'activity', 'النشاط'),
        percent: activityRate,
        fill: '#D97706',
      },
      {
        name: getCriterionLabel(teacherMethodology, 'fees', 'تحصيل المصاريف'),
        percent: collectionRate,
        fill: '#0F1E2E',
      },
    ];

    teacherMethodology.criteria
      .filter((c) => c.isCustom && c.enabled)
      .forEach((cc) => {
        const stat = customSums[cc.key];
        const avg = stat && stat.count > 0 ? Math.round(stat.sum / stat.count) : 0;
        criteriaChartData.push({
          name: cc.shortLabel || cc.label,
          percent: avg,
          fill: '#7C3AED',
        });
      });

    return {
      totalStudents: stList.length,
      totalSessions: sessList.length,
      totalDue,
      totalPaid,
      totalRemaining,
      collectionRate,
      attTotal,
      attPresent,
      attExcused,
      attAbsent,
      attendanceRate,
      examCount,
      examAvgRate,
      homeworkRate,
      studiedRate,
      recitationRate,
      activityRate,
      tierDonutData,
      openAlerts,
      resolvedAlerts,
      totalAlerts: alertList.length,
      alertResolutionRate,
      topPerformers,
      needsAttention,
      criteriaChartData,
      evaluatedStudents,
    };
  }, [filteredScope, selectedMonth, selectedGrade, teacherMethodology]);

  // Monthly Trend Chart (across all availableMonths in scopedBase)
  const monthlyTrendData = useMemo(() => {
    const monthsToPlot = availableMonths.slice(-8);
    return monthsToPlot.map((prefix) => {
      const mSessions = scopedBase.sessions.filter((s) =>
        (s.sessionDate || '').startsWith(prefix)
      );
      const mRecords = scopedBase.records.filter((r) =>
        (r.dateLabel || '').startsWith(prefix)
      );

      let attT = 0;
      let attP = 0;
      let hwT = 0;
      let hwP = 0;
      let exT = 0;
      let exSum = 0;
      let collected = 0;

      mSessions.forEach((sess) => {
        const criteria = sess.enabledCriteria || ['attendance', 'homework', 'studied'];
        const hasExam =
          criteria.includes('exam') ||
          sess.assessmentType === 'امتحان حصة' ||
          sess.assessmentType === 'امتحان شامل';

        sess.entries.forEach((entry) => {
          if (selectedGrade !== 'الكل' && !filteredScope.studentIdSet.has(entry.studentId)) return;

          if (criteria.includes('attendance') || !sess.enabledCriteria) {
            attT += 1;
            if (entry.attendance === 'حضر') attP += 1;
          }
          if (criteria.includes('homework') && entry.homeworkStatus !== 'لا يوجد واجب') {
            hwT += 1;
            if (entry.homeworkStatus === 'عمل الواجب') hwP += 100;
            else if (entry.homeworkStatus === 'غير مكتمل') hwP += 50;
          }
          const maxS = entry.examMaxScore ?? sess.examMaxScore;
          if (
            hasExam &&
            typeof entry.examScore === 'number' &&
            typeof maxS === 'number' &&
            maxS > 0
          ) {
            exT += 1;
            exSum += Math.min(
              100,
              Math.max(0, Math.round((entry.examScore / maxS) * 100))
            );
          }
          if (Number(entry.tuitionPaidAmount) > 0) {
            collected += Number(entry.tuitionPaidAmount) || 0;
          }
        });
      });

      mRecords.forEach((r) => {
        if (selectedGrade !== 'الكل' && !filteredScope.studentIdSet.has(r.studentId)) return;
        if (r.recordType === 'tuition_payment') {
          collected += Number(r.amount) || 0;
        } else if (r.recordType === 'exam_grade' && typeof r.maxScore === 'number' && r.maxScore > 0) {
          exT += 1;
          exSum += Math.min(
            100,
            Math.max(0, Math.round(((r.score || 0) / r.maxScore) * 100))
          );
        }
      });

      return {
        month: formatMonthLabel(prefix),
        الحضور: attT > 0 ? Math.round((attP / attT) * 100) : 0,
        الامتحانات: exT > 0 ? Math.round(exSum / exT) : 0,
        الواجب: hwT > 0 ? Math.round(hwP / hwT) : 0,
        المحصل: collected,
        الحصص: mSessions.length,
      };
    });
  }, [availableMonths, scopedBase, selectedGrade, filteredScope.studentIdSet]);

  // Grade Breakdown Chart Data
  const gradeBreakdownData = useMemo(() => {
    const map = new Map<
      string,
      {
        grade: string;
        students: number;
        attPresent: number;
        attTotal: number;
        absences: number;
        collected: number;
      }
    >();

    scopedBase.students.forEach((st) => {
      const g = st.gradeLevel || 'غير محدد';
      if (!map.has(g)) {
        map.set(g, {
          grade: g,
          students: 0,
          attPresent: 0,
          attTotal: 0,
          absences: 0,
          collected: 0,
        });
      }
      const row = map.get(g)!;
      row.students += 1;
      row.collected += Number(st.tuitionAmountPaid) || 0;
    });

    const studentGradeLookup = new Map(scopedBase.students.map((s) => [s.id, s.gradeLevel || 'غير محدد']));

    filteredScope.sessions.forEach((sess) => {
      sess.entries.forEach((entry) => {
        const g = studentGradeLookup.get(entry.studentId) || sess.gradeLevel || 'غير محدد';
        if (!map.has(g)) {
          map.set(g, {
            grade: g,
            students: 0,
            attPresent: 0,
            attTotal: 0,
            absences: 0,
            collected: 0,
          });
        }
        const row = map.get(g)!;
        row.attTotal += 1;
        if (entry.attendance === 'حضر') row.attPresent += 1;
        else if (entry.attendance === 'غاب') row.absences += 1;
      });
    });

    return Array.from(map.values())
      .map((r) => ({
        grade: r.grade.replace('الصف ', ''),
        الطلاب: r.students,
        'نسبة الحضور %': r.attTotal > 0 ? Math.round((r.attPresent / r.attTotal) * 100) : 0,
        الغياب: r.absences,
        المحصل: r.collected,
      }))
      .sort((a, b) => b.الطلاب - a.الطلاب);
  }, [scopedBase.students, filteredScope.sessions]);

  // Multi-Teacher Comparison Data (for center_overview mode)
  const teacherComparisonData = useMemo(() => {
    if (mode !== 'center_overview') return [];
    return teacherProfiles.map((tp) => {
      const tStudents = students.filter((s) =>
        studentBelongsToTeacher(s, tp.id, studentLinks)
      );
      const tGroups = groups.filter((g) => g.teacherId === tp.id);
      const tSessions = sessions.filter(
        (s) =>
          (selectedMonth === 'all' || (s.sessionDate || '').startsWith(selectedMonth)) &&
          matchesTeacherOwnership(s.teacherId, tp, s.instructorName, s.title)
      );
      const tRecords = records.filter(
        (r) =>
          r.teacherId === tp.id &&
          (selectedMonth === 'all' || (r.dateLabel || '').startsWith(selectedMonth))
      );

      let attT = 0;
      let attP = 0;
      let exT = 0;
      let exSum = 0;
      tSessions.forEach((s) => {
        s.entries.forEach((e) => {
          attT += 1;
          if (e.attendance === 'حضر') attP += 1;
          const maxS = e.examMaxScore ?? s.examMaxScore;
          if (
            typeof e.examScore === 'number' &&
            typeof maxS === 'number' &&
            maxS > 0
          ) {
            exT += 1;
            exSum += Math.min(100, Math.round((e.examScore / maxS) * 100));
          }
        });
      });

      const due = tStudents.reduce((a, s) => a + Math.max(0, Number(s.tuitionAmountDue) || 0), 0);
      const paid =
        selectedMonth === 'all'
          ? tStudents.reduce((a, s) => a + Math.max(0, Number(s.tuitionAmountPaid) || 0), 0)
          : tRecords
              .filter((r) => r.recordType === 'tuition_payment')
              .reduce((a, r) => a + (Number(r.amount) || 0), 0) +
            tSessions.reduce((a, s) => a + getCollectAmount(s), 0);

      const rem =
        selectedMonth === 'all'
          ? tStudents.reduce(
              (a, s) =>
                a + Math.max(0, (Number(s.tuitionAmountDue) || 0) - (Number(s.tuitionAmountPaid) || 0)),
              0
            )
          : Math.max(0, due - paid);

      const collPct = due > 0 ? Math.min(100, Math.round((paid / due) * 100)) : paid > 0 ? 100 : 0;

      return {
        teacher: tp,
        name: tp.name.replace('مستر ', '').replace('أستاذ ', ''),
        الطلاب: tStudents.length,
        الحصص: tSessions.length,
        المجموعات: tGroups.length,
        المحصل: paid,
        المتبقي: rem,
        'نسبة التحصيل %': collPct,
        'نسبة الحضور %': attT > 0 ? Math.round((attP / attT) * 100) : 0,
        'متوسط الامتحان %': exT > 0 ? Math.round(exSum / exT) : 0,
      };
    });
  }, [mode, teacherProfiles, students, studentLinks, groups, sessions, records, selectedMonth]);

  // Complete 360 Diagnostics (Everything recorded, written, tracked + SWOT + Action Plan)
  const diagnostics360 = useMemo(
    () =>
      computeTeacher360Diagnostics({
        teacher: mode === 'teacher_report' ? teacher : null,
        students,
        records,
        sessions,
        groups,
        parentAlerts,
        studentLinks,
        schedules,
        registrations,
        honors,
        summaries,
        announcements,
        accomplishments,
        teacherTasks,
        supportMessages,
        forms,
        formResponses,
        auditLogs,
        teacherPageTabs,
        methodology: teacherMethodology,
        selectedMonth,
        selectedGrade,
      }),
    [
      mode,
      teacher,
      students,
      records,
      sessions,
      groups,
      parentAlerts,
      studentLinks,
      schedules,
      registrations,
      honors,
      summaries,
      announcements,
      accomplishments,
      teacherTasks,
      supportMessages,
      forms,
      formResponses,
      auditLogs,
      teacherPageTabs,
      teacherMethodology,
      selectedMonth,
      selectedGrade,
    ]
  );

  // Per-Teacher 360 Diagnostics Matrix (for Admin center_overview mode)
  const allTeachers360 = useMemo(() => {
    if (mode !== 'center_overview') return [];
    return teacherProfiles.map((tp) => {
      const meth = extractMethodologyFromPageTabs(teacherPageTabs, tp.id);
      const diag = computeTeacher360Diagnostics({
        teacher: tp,
        students,
        records,
        sessions,
        groups,
        parentAlerts,
        studentLinks,
        schedules,
        registrations,
        honors,
        summaries,
        announcements,
        accomplishments,
        teacherTasks,
        supportMessages,
        forms,
        formResponses,
        auditLogs,
        teacherPageTabs,
        methodology: meth,
        selectedMonth,
        selectedGrade,
      });
      return { teacher: tp, diag };
    });
  }, [
    mode,
    teacherProfiles,
    teacherPageTabs,
    students,
    records,
    sessions,
    groups,
    parentAlerts,
    studentLinks,
    schedules,
    registrations,
    honors,
    summaries,
    announcements,
    accomplishments,
    teacherTasks,
    supportMessages,
    forms,
    formResponses,
    auditLogs,
    selectedMonth,
    selectedGrade,
  ]);

  const recordedActivityChartData = useMemo(() => {
    const inv = diagnostics360.inventory;
    return [
      { name: 'حصة متابعة', count: inv.sessionsByType['حصة متابعة'], fill: '#0B3B32' },
      { name: 'امتحان حصة', count: inv.sessionsByType['امتحان حصة'], fill: '#9E7221' },
      { name: 'امتحان شامل', count: inv.sessionsByType['امتحان شامل'], fill: '#0D6E52' },
      { name: 'تسميع', count: inv.sessionsByType['تسميع'], fill: '#0F766E' },
      { name: 'نشاط تفاعلي', count: inv.sessionsByType['نشاط تفاعلي'], fill: '#D97706' },
      { name: 'قيود يدوية', count: inv.totalManualRecords, fill: '#2563EB' },
      { name: 'ملاحظات مكتوبة', count: inv.totalWrittenNotes, fill: '#7C3AED' },
      { name: 'ملخصات دروس', count: inv.summariesCount, fill: '#059669' },
      { name: 'تنبيهات', count: inv.alertsTotal, fill: '#DC2626' },
      { name: 'تكريمات أوائل', count: inv.honorsCount, fill: '#B45309' },
      { name: 'نماذج وردود', count: inv.formsCount + inv.formResponsesCount, fill: '#0F1E2E' },
    ];
  }, [diagnostics360]);

  return (
    <div className="space-y-6">
      {/* Corporate Analytics Filter Bar */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold text-[#8A641E]">
              {mode === 'center_overview'
                ? 'تقارير وإحصائيات الإدارة العليا — نظام تحليلي شامل'
                : `التقرير التحليلي والرسومات البيانية · ${teacher?.name || 'المعلم'} (${teacher?.subject || ''})`}
            </p>
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#0F1E2E]">
              {mode === 'center_overview'
                ? 'لوحة مؤشرات الأداء والرسومات البيانية للسنتر بالكامل'
                : `مؤشرات الأداء والنسب والرسومات البيانية لطلاب ${teacher?.name || 'المعلم'}`}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-xl px-3 py-1.5">
            <Calendar className="w-3.5 h-3.5 text-[#8A641E]" />
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="bg-transparent text-xs font-bold text-[#0F1E2E] focus:outline-none cursor-pointer"
            >
              <option value="all">كل الشهور (التراكمي)</option>
              {[...availableMonths].reverse().map((m) => (
                <option key={m} value={m}>
                  شهر {formatMonthLabel(m)}
                </option>
              ))}
            </select>
          </div>

          {availableGrades.length > 0 && (
            <div className="inline-flex items-center gap-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-xl px-3 py-1.5">
              <Filter className="w-3.5 h-3.5 text-[#0B3B32]" />
              <select
                value={selectedGrade}
                onChange={(e) => setSelectedGrade(e.target.value)}
                className="bg-transparent text-xs font-bold text-[#0F1E2E] focus:outline-none cursor-pointer"
              >
                <option value="الكل">كل الصفوف ({scopedBase.students.length})</option>
                {availableGrades.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#ECFDF5] border border-[#0D6E52]/30 text-xs font-bold text-[#0D6E52]">
            <Activity className="w-3.5 h-3.5" />
            <span>مؤشر الأداء العام:</span>
            <span className="font-mono tabular-nums">{diagnostics360.overallHealthScore}%</span>
            <span className="text-[11px] font-semibold text-[#0B3B32]">
              ({diagnostics360.healthLabel})
            </span>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B3B32] text-white text-xs font-bold hover:bg-[#134E42] cursor-pointer whitespace-nowrap print:hidden"
          >
            <Printer className="w-3.5 h-3.5 text-[#F5D08A]" />
            <span>طباعة التقرير</span>
          </button>

          <TableExportActions
            filename={
              mode === 'center_overview'
                ? 'center_visual_analytics_report'
                : `teacher_analytics_${teacher?.id || 'report'}`
            }
            headers={[
              'الكود',
              'اسم الطالب',
              'الصف الدراسي',
              'نسبة الحضور %',
              'متوسط الامتحانات %',
              'المستوى العام %',
              'التقدير',
              'المتبقي (ج.م)',
            ]}
            rows={analytics.evaluatedStudents.map((e) => [
              e.student.studentCode,
              e.student.fullName,
              e.student.gradeLevel,
              e.attendancePercent ?? '—',
              e.examAvgPercent ?? '—',
              e.overallPercent ?? '—',
              e.tierLabel,
              e.remainingDue,
            ])}
          />
        </div>
      </div>

      {/* 360-DEGREE DIAGNOSTIC INTELLIGENCE: Strengths, Weaknesses, & Actionable Needs */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 1. Strengths */}
        <div className="bg-white border border-[#10B981]/40 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between pb-2.5 border-b border-[#E5E0D5]">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#ECFDF5] text-[#0D6E52] flex items-center justify-center">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#0F1E2E]">
                  نقاط القوة والتميز
                </h3>
                <p className="text-[11px] text-[#64748B]">ما تحقق بمعدلات قوية ومستقرة</p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] text-[#0D6E52] font-mono text-xs font-bold">
              {diagnostics360.strengths.length}
            </span>
          </div>

          <div className="space-y-2.5 max-h-80 overflow-y-auto pl-1">
            {diagnostics360.strengths.map((item) => (
              <div
                key={item.id}
                className="p-3 rounded-xl bg-[#ECFDF5]/60 border border-[#10B981]/25 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#065F46]">{item.title}</p>
                  <span className="px-2 py-0.5 rounded-full bg-white border border-[#10B981]/30 font-mono text-[10px] font-bold text-[#0D6E52] shrink-0">
                    {item.metricBadge}
                  </span>
                </div>
                <p className="text-[11px] text-[#334155] leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>

        {/* 2. Weaknesses */}
        <div className="bg-white border border-[#FECACA] rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between pb-2.5 border-b border-[#E5E0D5]">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#0F1E2E]">
                  نقاط الضعف والتحديات
                </h3>
                <p className="text-[11px] text-[#64748B]">الفجوات المرصودة في الحضور أو الدرجات أو التحصيل</p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-[#FEF2F2] text-[#B91C1C] font-mono text-xs font-bold">
              {diagnostics360.weaknesses.length}
            </span>
          </div>

          <div className="space-y-2.5 max-h-80 overflow-y-auto pl-1">
            {diagnostics360.weaknesses.map((item) => (
              <div
                key={item.id}
                className="p-3 rounded-xl bg-[#FEF2F2]/60 border border-[#FECACA] space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#991B1B]">{item.title}</p>
                  <span className="px-2 py-0.5 rounded-full bg-white border border-[#FECACA] font-mono text-[10px] font-bold text-[#B91C1C] shrink-0">
                    {item.metricBadge}
                  </span>
                </div>
                <p className="text-[11px] text-[#334155] leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>

        {/* 3. What We Need / Action Plan */}
        <div className="bg-white border border-[#9E7221]/50 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between pb-2.5 border-b border-[#E5E0D5]">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#FAF5EB] text-[#8A641E] flex items-center justify-center">
                <Compass className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#0F1E2E]">
                  محتاجين إيه الآن؟ (خطة العمل)
                </h3>
                <p className="text-[11px] text-[#64748B]">أولويات واضحة لتطوير الأداء فوراً</p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-[#FAF5EB] text-[#8A641E] font-mono text-xs font-bold">
              {diagnostics360.needsActionPlan.length}
            </span>
          </div>

          <div className="space-y-2.5 max-h-80 overflow-y-auto pl-1">
            {diagnostics360.needsActionPlan.map((need) => (
              <div
                key={need.id}
                className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      need.priority === 'عاجل'
                        ? 'bg-[#B91C1C] text-white'
                        : need.priority === 'مهم'
                        ? 'bg-[#9E7221] text-white'
                        : 'bg-[#0B3B32] text-white'
                    }`}
                  >
                    {need.priority}
                  </span>
                  <span className="font-mono text-[10px] font-bold text-[#4A5568]">
                    {need.metricBadge}
                  </span>
                </div>
                <p className="text-xs font-bold text-[#0F1E2E]">{need.title}</p>
                <p className="text-[11px] text-[#4A5568] leading-relaxed">{need.reason}</p>
                {onNavigateAction && need.targetSection && (
                  <button
                    type="button"
                    onClick={() => onNavigateAction(need.targetSection!, need.targetContentTab)}
                    className="text-[11px] font-bold text-[#0B3B32] hover:underline cursor-pointer"
                  >
                    تنفيذ الإجراء الآن ←
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Corporate 5-Card KPI Strip with Percentage Badges */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#64748B]">إجمالي الطلاب</span>
            <Users className="w-4 h-4 text-[#0B3B32]" />
          </div>
          <p className="font-display text-2xl font-bold text-[#0F1E2E] tabular-nums">
            {analytics.totalStudents.toLocaleString('en-US')}
          </p>
          <p className="text-[11px] text-[#64748B] tabular-nums">
            {analytics.totalSessions} حصة مسجلة · {availableGrades.length} صفوف
          </p>
        </div>

        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#64748B]">نسبة الحضور العامة</span>
            <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] text-[#0D6E52] font-mono text-[11px] font-bold tabular-nums">
              {analytics.attendanceRate}%
            </span>
          </div>
          <div className="h-2 bg-[#E5E0D5] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#0D6E52] rounded-full"
              style={{ width: `${analytics.attendanceRate}%` }}
            />
          </div>
          <p className="text-[11px] text-[#64748B] tabular-nums">
            حضر {analytics.attPresent} · غاب {analytics.attAbsent} · عذر {analytics.attExcused}
          </p>
        </div>

        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#64748B]">متوسط الامتحانات</span>
            <span className="px-2 py-0.5 rounded-full bg-[#FAF5EB] text-[#8A641E] font-mono text-[11px] font-bold tabular-nums">
              {analytics.examAvgRate}%
            </span>
          </div>
          <div className="h-2 bg-[#E5E0D5] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#9E7221] rounded-full"
              style={{ width: `${analytics.examAvgRate}%` }}
            />
          </div>
          <p className="text-[11px] text-[#64748B] tabular-nums">
            من {analytics.examCount} تقييم اختبار مرصود
          </p>
        </div>

        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#64748B]">نسبة التحصيل المالي</span>
            <span className="px-2 py-0.5 rounded-full bg-[#EFF6FF] text-[#1D4ED8] font-mono text-[11px] font-bold tabular-nums">
              {analytics.collectionRate}%
            </span>
          </div>
          <p className="font-mono text-lg font-bold text-[#0D6E52] tabular-nums">
            {analytics.totalPaid.toLocaleString('en-US')} ج.م
          </p>
          <p className="text-[11px] text-[#B91C1C] tabular-nums">
            المتبقي: {analytics.totalRemaining.toLocaleString('en-US')} ج.م
          </p>
        </div>

        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2 col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#64748B]">التزام الواجب والتنبيهات</span>
            <span className="px-2 py-0.5 rounded-full bg-[#F1F5F9] text-[#0F1E2E] font-mono text-[11px] font-bold tabular-nums">
              {analytics.homeworkRate}% واجب
            </span>
          </div>
          <p className="font-display text-xl font-bold text-[#0F1E2E] tabular-nums">
            {analytics.openAlerts} مفتوح
          </p>
          <p className="text-[11px] text-[#64748B] tabular-nums">
            نسبة معالجة التنبيهات: {analytics.alertResolutionRate}%
          </p>
        </div>
      </div>

      {/* CENTER OVERVIEW MODE: Teacher Comparison Charts */}
      {mode === 'center_overview' && teacherComparisonData.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Chart 1: Students & Sessions by Teacher */}
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                  مقارنة حجم الطلاب والحصص حسب المعلم
                </h3>
                <p className="text-xs text-[#64748B]">
                  توزيع أعداد الطلاب والحصص والمجموعات لكل مدرس بالسنتر
                </p>
              </div>
              <GraduationCap className="w-5 h-5 text-[#8A641E]" />
            </div>
            <div className="h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={teacherComparisonData}
                  margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E0D5" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#334155', fontSize: 11, fontWeight: 600 }}
                    axisLine={{ stroke: '#D8D1C4' }}
                  />
                  <YAxis tick={{ fill: '#64748B', fontSize: 11 }} axisLine={false} />
                  <Tooltip content={<CorporateTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="الطلاب" fill="#0B3B32" radius={[6, 6, 0, 0]} maxBarSize={38} />
                  <Bar dataKey="الحصص" fill="#9E7221" radius={[6, 6, 0, 0]} maxBarSize={38} />
                  <Bar dataKey="المجموعات" fill="#0D6E52" radius={[6, 6, 0, 0]} maxBarSize={38} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 2: Financial Performance by Teacher + Collection % */}
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                  المقارنة المالية لكل معلم (المحصل مقابل المتبقي)
                </h3>
                <p className="text-xs text-[#64748B]">
                  إجمالي المحصل والمتبقي بالجنيه ونسبة التحصيل المئوية
                </p>
              </div>
              <Wallet className="w-5 h-5 text-[#0D6E52]" />
            </div>
            <div className="h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={teacherComparisonData}
                  margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E0D5" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#334155', fontSize: 11, fontWeight: 600 }}
                    axisLine={{ stroke: '#D8D1C4' }}
                  />
                  <YAxis yAxisId="left" tick={{ fill: '#64748B', fontSize: 11 }} axisLine={false} />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    domain={[0, 100]}
                    tick={{ fill: '#9E7221', fontSize: 11 }}
                    axisLine={false}
                  />
                  <Tooltip content={<CorporateTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar
                    yAxisId="left"
                    dataKey="المحصل"
                    fill="#0D6E52"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={34}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="المتبقي"
                    fill="#DC2626"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={34}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="نسبة التحصيل %"
                    stroke="#9E7221"
                    strokeWidth={3}
                    dot={{ r: 4, fill: '#9E7221' }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* ROW: Monthly Timeline Trend + Academic Tier Distribution Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                المنحنى الشهري للأداء العام والنسب المئوية
              </h3>
              <p className="text-xs text-[#64748B]">
                تتبع نسبة الحضور، متوسط الامتحانات، والواجب، وحجم التحصيل عبر الشهور
              </p>
            </div>
            <TrendingUp className="w-5 h-5 text-[#0D6E52]" />
          </div>

          <div className="h-72 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={monthlyTrendData}
                margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
              >
                <defs>
                  <linearGradient id="revenueAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0B3B32" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#0B3B32" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E0D5" vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fill: '#334155', fontSize: 11, fontWeight: 600 }}
                  axisLine={{ stroke: '#D8D1C4' }}
                />
                <YAxis
                  yAxisId="pct"
                  domain={[0, 100]}
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  axisLine={false}
                />
                <YAxis
                  yAxisId="egp"
                  orientation="right"
                  tick={{ fill: '#0B3B32', fontSize: 11 }}
                  axisLine={false}
                />
                <Tooltip content={<CorporateTooltip />} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Area
                  yAxisId="egp"
                  type="monotone"
                  dataKey="المحصل"
                  stroke="#0B3B32"
                  fill="url(#revenueAreaFill)"
                  strokeWidth={2}
                />
                <Line
                  yAxisId="pct"
                  type="monotone"
                  dataKey="الحضور"
                  stroke="#0D6E52"
                  strokeWidth={3}
                  dot={{ r: 4, fill: '#0D6E52' }}
                />
                <Line
                  yAxisId="pct"
                  type="monotone"
                  dataKey="الامتحانات"
                  stroke="#9E7221"
                  strokeWidth={3}
                  dot={{ r: 4, fill: '#9E7221' }}
                />
                <Line
                  yAxisId="pct"
                  type="monotone"
                  dataKey="الواجب"
                  stroke="#2563EB"
                  strokeDasharray="4 4"
                  strokeWidth={2}
                  dot={{ r: 3, fill: '#2563EB' }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Academic Tier Donut */}
        <div className="lg:col-span-5 bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                توزيع المستويات الأكاديمية للطلاب
              </h3>
              <p className="text-xs text-[#64748B]">
                محسوب وفق منهجية المعلم وحدود التقديرات المفتوحة
              </p>
            </div>
            <PieChartIcon className="w-5 h-5 text-[#9E7221]" />
          </div>

          {analytics.tierDonutData.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center text-xs text-[#64748B] bg-[#FAF8F5] rounded-xl">
              <Users className="w-8 h-8 text-[#9E7221] mb-2" />
              <p>لا توجد بيانات طلاب كافية في هذا النطاق بعد</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-4">
              <div className="h-56 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={analytics.tierDonutData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={78}
                      paddingAngle={3}
                    >
                      {analytics.tierDonutData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<CorporateTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2">
                {analytics.tierDonutData.map((item) => {
                  const share =
                    analytics.totalStudents > 0
                      ? Math.round((item.value / analytics.totalStudents) * 100)
                      : 0;
                  return (
                    <div
                      key={item.name}
                      className="flex items-center justify-between p-2 rounded-lg bg-[#FAF8F5] border border-[#E5E0D5] text-xs"
                    >
                      <span className="inline-flex items-center gap-2 font-bold text-[#0F1E2E]">
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span>{item.name}</span>
                      </span>
                      <span className="font-mono font-bold text-[#334155] tabular-nums">
                        {item.value} ({share}%)
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ROW: Criteria Compliance Horizontal Bars + Grade Breakdown BarChart */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Open Criteria / Methodology Percentage Compliance */}
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                مؤشرات بنود التقييم والالتزام (%)
              </h3>
              <p className="text-xs text-[#64748B]">
                نسبة تحقيق كل بند من البنود المفتوحة (الحضور · الامتحانات · الواجب · المذاكرة · التسميع · النشاط · المصاريف)
              </p>
            </div>
            <ClipboardCheck className="w-5 h-5 text-[#0B3B32]" />
          </div>

          <div className="h-72 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.criteriaChartData}
                layout="vertical"
                margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E0D5" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  axisLine={{ stroke: '#D8D1C4' }}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={95}
                  tick={{ fill: '#0F1E2E', fontSize: 11, fontWeight: 700 }}
                  axisLine={false}
                />
                <Tooltip content={<CorporateTooltip />} />
                <Bar dataKey="percent" name="النسبة المئوية %" radius={[0, 6, 6, 0]} maxBarSize={22}>
                  {analytics.criteriaChartData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Grade-level Breakdown Chart */}
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                تحليل الصفوف الدراسية (عدد الطلاب ونسبة الحضور %)
              </h3>
              <p className="text-xs text-[#64748B]">
                مقارنة أعداد الطلاب ونسبة الالتزام بالحضور وحالات الغياب في كل صف
              </p>
            </div>
            <Users className="w-5 h-5 text-[#9E7221]" />
          </div>

          {gradeBreakdownData.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-xs text-[#64748B] bg-[#FAF8F5] rounded-xl">
              لا توجد صفوف مسجلة حتى الآن
            </div>
          ) : (
            <div className="h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={gradeBreakdownData}
                  margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E0D5" vertical={false} />
                  <XAxis
                    dataKey="grade"
                    tick={{ fill: '#334155', fontSize: 11, fontWeight: 600 }}
                    axisLine={{ stroke: '#D8D1C4' }}
                  />
                  <YAxis yAxisId="cnt" tick={{ fill: '#64748B', fontSize: 11 }} axisLine={false} />
                  <YAxis
                    yAxisId="pct"
                    orientation="right"
                    domain={[0, 100]}
                    tick={{ fill: '#0D6E52', fontSize: 11 }}
                    axisLine={false}
                  />
                  <Tooltip content={<CorporateTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar
                    yAxisId="cnt"
                    dataKey="الطلاب"
                    fill="#0B3B32"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={34}
                  />
                  <Bar
                    yAxisId="cnt"
                    dataKey="الغياب"
                    fill="#DC2626"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={34}
                  />
                  <Line
                    yAxisId="pct"
                    type="monotone"
                    dataKey="نسبة الحضور %"
                    stroke="#0D6E52"
                    strokeWidth={3}
                    dot={{ r: 4, fill: '#0D6E52' }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* CENTER OVERVIEW MODE: Per-Teacher Performance Ranking Cards with 1-Click Visual Report */}
      {mode === 'center_overview' && teacherComparisonData.length > 0 && (
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                بطاقات أداء المعلمين (اضغط لفتح التقرير التحليلي المستقل لأي معلم)
              </h3>
              <p className="text-xs text-[#64748B]">
                مؤشرات مستقلة لكل مدرس: عدد الطلاب، نسبة الحضور، متوسط الامتحان، ونسبة التحصيل المالي
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {teacherComparisonData.map((tc) => (
              <div
                key={tc.teacher.id}
                className="bg-[#FAF8F5] border border-[#E5E0D5] hover:border-[#0B3B32] rounded-xl p-4 space-y-3 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-display text-sm font-bold text-[#0F1E2E]">
                      {tc.teacher.name}
                    </h4>
                    <p className="text-xs font-semibold text-[#8A641E]">
                      مادة: {tc.teacher.subject}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-white border border-[#D8D1C4] font-mono text-xs font-bold text-[#0B3B32] tabular-nums">
                    {tc.الطلاب} طالب
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-white rounded-lg p-2 border border-[#E5E0D5]">
                    <p className="text-[10px] text-[#64748B]">الحضور</p>
                    <p className="font-mono text-xs font-bold text-[#0D6E52] tabular-nums">
                      {tc['نسبة الحضور %']}%
                    </p>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-[#E5E0D5]">
                    <p className="text-[10px] text-[#64748B]">الامتحانات</p>
                    <p className="font-mono text-xs font-bold text-[#8A641E] tabular-nums">
                      {tc['متوسط الامتحان %']}%
                    </p>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-[#E5E0D5]">
                    <p className="text-[10px] text-[#64748B]">التحصيل</p>
                    <p className="font-mono text-xs font-bold text-[#0F1E2E] tabular-nums">
                      {tc['نسبة التحصيل %']}%
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] pt-1 border-t border-[#E5E0D5]">
                  <span className="text-[#0D6E52] font-mono font-bold tabular-nums">
                    محصل: {tc.المحصل.toLocaleString('en-US')} ج.م
                  </span>
                  <span className="text-[#B91C1C] font-mono font-bold tabular-nums">
                    متبقي: {tc.المتبقي.toLocaleString('en-US')} ج.م
                  </span>
                </div>

                {onInspectTeacher && (
                  <button
                    type="button"
                    onClick={() => onInspectTeacher(tc.teacher.id)}
                    className="w-full py-2 bg-[#0B3B32] text-white text-xs font-bold rounded-lg hover:bg-[#134E42] cursor-pointer"
                  >
                    عرض التقرير والرسومات البيانية للمعلم ←
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* COMPLETE INVENTORY & CHART OF EVERYTHING WRITTEN, RECORDED & TRACKED */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E0D5]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#0F1E2E] text-[#F5D08A] flex items-center justify-center">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                جرد وإحصائيات كل ما تم تسجيله وكتابته ورصده (360°)
              </h3>
              <p className="text-xs text-[#64748B]">
                رصد شامل لجميع الحصص، التقييمات، الملاحظات المكتوبة، الملخصات، الأوائل، المهام، الاستمارات، والطلبات
              </p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-[#FAF5EB] border border-[#9E7221]/40 font-mono text-xs font-bold text-[#8A641E] tabular-nums">
            إجمالي السجلات والأنشطة: {diagnostics360.inventory.totalTrackedItemsCount.toLocaleString('en-US')}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          {/* Inventory Mini-Cards */}
          <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5]">
              <p className="text-[11px] text-[#64748B] flex items-center gap-1">
                <ClipboardCheck className="w-3.5 h-3.5 text-[#0B3B32]" />
                <span>الحصص والامتحانات</span>
              </p>
              <p className="font-mono text-lg font-bold text-[#0F1E2E] mt-0.5 tabular-nums">
                {diagnostics360.metrics.totalSessions}
              </p>
              <p className="text-[10px] text-[#64748B] tabular-nums">
                شامل {diagnostics360.inventory.sessionsByType['امتحان شامل']} · حصة{' '}
                {diagnostics360.inventory.sessionsByType['امتحان حصة']}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5]">
              <p className="text-[11px] text-[#64748B] flex items-center gap-1">
                <FileText className="w-3.5 h-3.5 text-[#7C3AED]" />
                <span>ملاحظات وتوثيق مكتوب</span>
              </p>
              <p className="font-mono text-lg font-bold text-[#0F1E2E] mt-0.5 tabular-nums">
                {diagnostics360.inventory.totalWrittenNotes}
              </p>
              <p className="text-[10px] text-[#64748B] tabular-nums">
                ملاحظات {diagnostics360.inventory.writtenEntryNotes} · أسباب غياب{' '}
                {diagnostics360.inventory.documentedAbsenceReasons}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5]">
              <p className="text-[11px] text-[#64748B] flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5 text-[#0D6E52]" />
                <span>ملخصات الدروس</span>
              </p>
              <p className="font-mono text-lg font-bold text-[#0F1E2E] mt-0.5 tabular-nums">
                {diagnostics360.inventory.summariesCount}
              </p>
              <p className="text-[10px] text-[#64748B] tabular-nums">
                {diagnostics360.inventory.totalKeyPointsWritten} نقطة تركيز مكتوبة
              </p>
            </div>

            <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5]">
              <p className="text-[11px] text-[#64748B] flex items-center gap-1">
                <Award className="w-3.5 h-3.5 text-[#9E7221]" />
                <span>الأوائل والمنشورات</span>
              </p>
              <p className="font-mono text-lg font-bold text-[#0F1E2E] mt-0.5 tabular-nums">
                {diagnostics360.inventory.honorsCount + diagnostics360.inventory.announcementsCount}
              </p>
              <p className="text-[10px] text-[#64748B] tabular-nums">
                تكريم {diagnostics360.inventory.honorsCount} · نصائح{' '}
                {diagnostics360.inventory.announcementsCount}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5]">
              <p className="text-[11px] text-[#64748B] flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>تابات المنهج والجدول</span>
              </p>
              <p className="font-mono text-lg font-bold text-[#0F1E2E] mt-0.5 tabular-nums">
                {diagnostics360.inventory.pageTabsCount} / {diagnostics360.inventory.activeSchedulesCount}
              </p>
              <p className="text-[10px] text-[#64748B] tabular-nums">
                {diagnostics360.inventory.completedTopicsCount} درس منجز ·{' '}
                {diagnostics360.metrics.activeGroups} مجموعة
              </p>
            </div>

            <div className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5]">
              <p className="text-[11px] text-[#64748B] flex items-center gap-1">
                <ListChecks className="w-3.5 h-3.5 text-[#0F1E2E]" />
                <span>المهام والفورم والدعم</span>
              </p>
              <p className="font-mono text-lg font-bold text-[#0F1E2E] mt-0.5 tabular-nums">
                {diagnostics360.inventory.tasksDone}/{diagnostics360.inventory.tasksTotal} مهام
              </p>
              <p className="text-[10px] text-[#64748B] tabular-nums">
                {diagnostics360.inventory.formsCount} فورم ({diagnostics360.inventory.formResponsesCount} رد) · {diagnostics360.inventory.auditLogsCount} حركة
              </p>
            </div>
          </div>

          {/* Inventory Distribution Chart */}
          <div className="lg:col-span-6 h-64 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={recordedActivityChartData}
                margin={{ top: 8, right: 12, left: 0, bottom: 26 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E0D5" vertical={false} />
                <XAxis
                  dataKey="name"
                  interval={0}
                  angle={-20}
                  textAnchor="end"
                  tick={{ fill: '#334155', fontSize: 10, fontWeight: 600 }}
                  axisLine={{ stroke: '#D8D1C4' }}
                />
                <YAxis tick={{ fill: '#64748B', fontSize: 11 }} axisLine={false} allowDecimals={false} />
                <Tooltip content={<CorporateTooltip />} />
                <Bar dataKey="count" name="العدد المرصود" radius={[5, 5, 0, 0]} maxBarSize={28}>
                  {recordedActivityChartData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* CENTER OVERVIEW MODE: Full 360 Executive Matrix + Teacher Cards */}
      {mode === 'center_overview' && allTeachers360.length > 0 && (
        <div className="bg-white border border-[#E5E0D5] rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                التقرير التنفيذي الشامل لكل معلم (القوة · الضعف · محتاجين إيه · كافة الإحصائيات)
              </h3>
              <p className="text-xs text-[#64748B]">
                مقارنة تفصيلية لكل مدرس بالسنتر وتشخيص آلي فوري لنقاط القوة والفجوات والاحتياجات
              </p>
            </div>
            <TableExportActions
              filename="teachers_360_swot_report"
              headers={[
                'المعلم',
                'المادة',
                'مؤشر الصحة %',
                'الطلاب',
                'الحصص',
                'الحضور %',
                'الامتحانات %',
                'الواجب %',
                'التحصيل %',
                'إجمالي المرصود والمكتوب',
                'أبرز نقطة قوة',
                'أبرز نقطة ضعف',
                'أول احتياج مطلوب',
              ]}
              rows={allTeachers360.map(({ teacher: t, diag }) => [
                t.name,
                t.subject,
                diag.overallHealthScore,
                diag.metrics.totalStudents,
                diag.metrics.totalSessions,
                diag.metrics.attendanceRate,
                diag.metrics.examAvgRate,
                diag.metrics.homeworkRate,
                diag.metrics.collectionRate,
                diag.inventory.totalTrackedItemsCount,
                diag.strengths[0]?.title || '—',
                diag.weaknesses[0]?.title || '—',
                diag.needsActionPlan[0]?.title || '—',
              ])}
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="bg-[#F7F4EE] border-b border-[#E5E0D5] font-bold text-[#4A5568]">
                  <th className="py-3 px-4">المعلم والمادة</th>
                  <th className="py-3 px-3">الصحة %</th>
                  <th className="py-3 px-3">الطلاب والحصص</th>
                  <th className="py-3 px-3">النسب (حضور / امتحان / تحصيل)</th>
                  <th className="py-3 px-3">كل المرصود</th>
                  <th className="py-3 px-4">أبرز نقطة قوة</th>
                  <th className="py-3 px-4">أبرز نقطة ضعف</th>
                  <th className="py-3 px-4">محتاجين إيه الآن؟</th>
                  <th className="py-3 px-4">التقرير</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E0D5]">
                {allTeachers360.map(({ teacher: tp, diag }) => (
                  <tr key={tp.id} className="hover:bg-[#FAF8F5] align-top">
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <p className="font-bold text-[#0F1E2E]">{tp.name}</p>
                      <p className="text-[11px] text-[#8A641E] font-semibold">{tp.subject}</p>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2.5 py-1 rounded-full font-mono font-bold tabular-nums ${
                          diag.overallHealthScore >= 80
                            ? 'bg-[#ECFDF5] text-[#0D6E52]'
                            : diag.overallHealthScore >= 60
                            ? 'bg-[#FAF5EB] text-[#8A641E]'
                            : 'bg-[#FEF2F2] text-[#B91C1C]'
                        }`}
                      >
                        {diag.overallHealthScore}%
                      </span>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums">
                      <div className="font-bold text-[#0F1E2E]">{diag.metrics.totalStudents} طالب</div>
                      <div className="text-[11px] text-[#64748B]">
                        {diag.metrics.totalSessions} حصة · {diag.metrics.totalGroups} مجموعة
                      </div>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums">
                      <div className="text-[#0D6E52] font-bold">حضور {diag.metrics.attendanceRate}%</div>
                      <div className="text-[#8A641E]">
                        امتحان {diag.metrics.examAvgRate}% · تحصيل {diag.metrics.collectionRate}%
                      </div>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums">
                      <div className="font-bold text-[#0B3B32]">
                        {diag.inventory.totalTrackedItemsCount} سجل
                      </div>
                      <div className="text-[10px] text-[#64748B]">
                        ملخص {diag.inventory.summariesCount} · ملاحظات {diag.inventory.totalWrittenNotes}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 max-w-[190px]">
                      <p className="font-semibold text-[#0D6E52]">
                        {diag.strengths[0]?.title || '—'}
                      </p>
                      <p className="text-[10px] text-[#64748B] mt-0.5 line-clamp-2">
                        {diag.strengths[0]?.metricBadge}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 max-w-[190px]">
                      <p className="font-semibold text-[#B91C1C]">
                        {diag.weaknesses[0]?.title || '—'}
                      </p>
                      <p className="text-[10px] text-[#64748B] mt-0.5 line-clamp-2">
                        {diag.weaknesses[0]?.metricBadge}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 max-w-[200px]">
                      <p className="font-semibold text-[#0F1E2E]">
                        {diag.needsActionPlan[0]?.title || '—'}
                      </p>
                      <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-[#FAF5EB] text-[#8A641E] text-[10px] font-bold">
                        {diag.needsActionPlan[0]?.priority || 'تحسين'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {onInspectTeacher && (
                        <button
                          type="button"
                          onClick={() => onInspectTeacher(tp.id)}
                          className="px-3 py-1.5 bg-[#0B3B32] text-white text-[11px] font-bold rounded-lg hover:bg-[#134E42] cursor-pointer"
                        >
                          تقرير 360° ←
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TEACHER REPORT MODE: Top Performers & Needs Follow-up Lists */}
      {mode === 'teacher_report' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Top Performers */}
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Award className="w-5 h-5 text-[#0D6E52]" />
                <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                  أوائل الشيت والأعلى تقييماً
                </h3>
              </div>
              <span className="text-xs font-mono text-[#0D6E52] font-bold">
                {analytics.topPerformers.length} طلاب
              </span>
            </div>

            {analytics.topPerformers.length === 0 ? (
              <p className="text-xs text-[#64748B] py-6 text-center bg-[#FAF8F5] rounded-xl">
                سجّل حصصاً أو امتحانات ليظهر ترتيب أوائل الطلاب تلقائياً.
              </p>
            ) : (
              <div className="space-y-2">
                {analytics.topPerformers.map((item, idx) => (
                  <div
                    key={item.student.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-[#0B3B32] text-[#F5D08A] font-mono text-xs font-bold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#0F1E2E] truncate">
                          {item.student.fullName}{' '}
                          <span className="font-mono text-[#8A641E]">#{item.student.studentCode}</span>
                        </p>
                        <p className="text-[11px] text-[#64748B] truncate">
                          {item.student.gradeLevel} · حضور {item.attendancePercent ?? '—'}%
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2.5 py-1 rounded-full bg-[#ECFDF5] text-[#0D6E52] font-mono text-xs font-bold tabular-nums">
                        {item.overallPercent}%
                      </span>
                      {onOpenStudentById && (
                        <button
                          type="button"
                          onClick={() => onOpenStudentById(item.student.id)}
                          className="text-[11px] font-bold text-[#0B3B32] hover:underline cursor-pointer"
                        >
                          ملفه
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Needs Follow-up */}
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-[#B91C1C]" />
                <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                  طلاب يحتاجون متابعة (غياب / مستوى / مصاريف)
                </h3>
              </div>
              <span className="text-xs font-mono text-[#B91C1C] font-bold">
                {analytics.needsAttention.length} طلاب
              </span>
            </div>

            {analytics.needsAttention.length === 0 ? (
              <div className="py-6 text-center bg-[#ECFDF5] rounded-xl text-xs font-semibold text-[#0D6E52] flex items-center justify-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                <span>جميع طلاب هذا النطاق في حالة مستقرة وممتازة.</span>
              </div>
            ) : (
              <div className="space-y-2">
                {analytics.needsAttention.map((item) => (
                  <div
                    key={item.student.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#FEF2F2]/60 border border-[#FECACA]"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0F1E2E] truncate">
                        {item.student.fullName}{' '}
                        <span className="font-mono text-[#8A641E]">#{item.student.studentCode}</span>
                      </p>
                      <p className="text-[11px] text-[#64748B] truncate">
                        {item.absentCount > 0 ? `غياب ${item.absentCount} مرات · ` : ''}
                        {item.remainingDue > 0 ? `متبقي ${item.remainingDue} ج.م · ` : ''}
                        {item.student.gradeLevel}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2.5 py-1 rounded-full bg-white border border-[#FECACA] font-mono text-xs font-bold text-[#B91C1C] tabular-nums">
                        {item.overallPercent !== null ? `${item.overallPercent}%` : item.tierLabel}
                      </span>
                      {onOpenStudentById && (
                        <button
                          type="button"
                          onClick={() => onOpenStudentById(item.student.id)}
                          className="text-[11px] font-bold text-[#0B3B32] hover:underline cursor-pointer"
                        >
                          متابعة
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
