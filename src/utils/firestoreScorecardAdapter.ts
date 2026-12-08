import {
  DEFAULT_TEACHER_PROFILES,
  resolveArabicMonthLabel,
  type ClassSession,
  type SessionAttendanceStatus,
  type SessionHomeworkStatus,
  type Student,
  type StudentRecord,
  type TeacherProfile,
  type TuitionStatus,
} from '../types';
import {
  getMonthPeriodKey,
  TERM_MONTHS,
  type CenterActivityStatus,
  type CenterAttendanceStatus,
  type CenterHomeworkStatus,
  type CenterRecitationStatus,
  type CenterSession,
  type CenterStudent,
  type CenterTeacher,
  type InitialEngagementLevel,
  type TermName,
} from '../types/center';

export function inferTermForMonthLabel(monthLabel: string): TermName {
  if (TERM_MONTHS['الترم الثاني'].includes(monthLabel)) return 'الترم الثاني';
  return 'الترم الأول';
}

export function getCurrentArabicMonthInfo(): { term: TermName; monthLabel: string } {
  const monthIdx = new Date().getMonth() + 1;
  const map: Record<number, string> = {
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
  const monthLabel = map[monthIdx] || 'سبتمبر';
  return {
    term: inferTermForMonthLabel(monthLabel),
    monthLabel,
  };
}

function mapAttendance(status: SessionAttendanceStatus | string | undefined): CenterAttendanceStatus {
  if (status === 'حاضر' || status === 'حضر') return 'حاضر';
  if (status === 'اعتذر' || status === 'غائب بعذر مسبق') return 'غائب بعذر مسبق';
  return 'غائب بدون عذر';
}

function mapHomework(status: SessionHomeworkStatus | string | undefined): CenterHomeworkStatus {
  if (status === 'عمل الواجب') return 'عمل الواجب';
  if (status === 'غير مكتمل') return 'غير مكتمل';
  return 'لم يعمل الواجب';
}

function mapRecitation(status: string | undefined): CenterRecitationStatus {
  if (status === 'أتقن التسميع') return 'أتقن التسميع';
  if (status === 'تسميع متوسط') return 'تسميع متوسط';
  return 'لم يُسمّع';
}

function mapActivity(status: string | undefined): CenterActivityStatus {
  if (status === 'تفاعل ممتاز') return 'تفاعل ممتاز';
  if (status === 'متفاعل') return 'متفاعل';
  if (status === 'مشاركة محدودة') return 'مشاركة محدودة';
  return 'لم يشارك';
}

function mapEngagement(raw?: string): InitialEngagementLevel {
  if (raw === 'تفاعل ممتاز' || raw === 'تفاعل جيد' || raw === 'يحتاج تشجيع') return raw;
  return 'تفاعل جيد';
}

export function adaptFirestoreTeacherToCenter(
  teacher?: TeacherProfile | null,
  fallbackId = 'tch_center',
  fallbackName = 'معلم المادة',
  fallbackSubject = 'المادة الدراسية'
): CenterTeacher {
  return {
    id: teacher?.id || fallbackId,
    name: teacher?.name || fallbackName,
    subject: teacher?.subject || fallbackSubject,
    phone: teacher?.phone || '',
    bio: teacher?.bio || '',
    centerCommissionPercent: 25,
    baseFixedSalary: 0,
    monthlyFeeDefault: 250,
    grades: teacher?.activeGrades || [],
    groupsByGrade: {},
    historicalSnapshots: [],
  };
}

export function adaptFirestoreStudentToScorecard(params: {
  student: Student;
  teacher?: TeacherProfile | null;
  teacherProfiles?: TeacherProfile[];
  sessions: ClassSession[];
  records: StudentRecord[];
  selectedMonth?: string;
}): {
  student: CenterStudent;
  teacher: CenterTeacher;
  sessions: CenterSession[];
  term: TermName;
  monthLabel: string;
} {
  const { student, teacherProfiles = DEFAULT_TEACHER_PROFILES, sessions, records } = params;
  const resolvedProfile =
    params.teacher ||
    teacherProfiles.find((t) => t.id === student.teacherId) ||
    teacherProfiles[0];

  const teacher = adaptFirestoreTeacherToCenter(resolvedProfile);
  const currentInfo = getCurrentArabicMonthInfo();

  const studentSessions = sessions
    .filter((s) => s.entries.some((e) => e.studentId === student.id))
    .sort((a, b) => a.sessionDate.localeCompare(b.sessionDate));

  const latestSessionMonth =
    studentSessions.length > 0
      ? resolveArabicMonthLabel(undefined, studentSessions[studentSessions.length - 1].sessionDate)
      : currentInfo.monthLabel;

  const monthLabel =
    params.selectedMonth ||
    (latestSessionMonth !== 'عام' ? latestSessionMonth : currentInfo.monthLabel);
  const term = inferTermForMonthLabel(monthLabel);
  const periodKey = getMonthPeriodKey(term, monthLabel);

  const centerStudent: CenterStudent = {
    id: student.id,
    teacherId: teacher.id,
    studentCode: student.studentCode || '101',
    fullName: student.fullName,
    parentName: student.parentName || 'ولي الأمر',
    groupName: student.groupName || 'عام',
    studentPhone: student.studentPhone || '',
    parentPhone: student.parentPhone || '',
    fatherJob: '',
    gradeLevel: student.gradeLevel,
    term,
    monthLabel,
    monthlyFeeAmount: Math.max(0, Number(student.tuitionAmountDue) || 0),
    paidByMonth: {
      [periodKey]: Math.max(0, Number(student.tuitionAmountPaid) || 0),
    },
    notes: student.generalNote || student.attendanceNote || '',
    firstSessionDiagnostic: student.dayOneFocusTopic
      ? {
          enabled: true,
          recordedDate: student.dayOneRecordedDate || new Date().toISOString().slice(0, 10),
          attendanceStatus: mapAttendance(student.dayOneAttendance || 'حضر'),
          initialEngagement: mapEngagement(student.dayOneEngagement),
          focusTopic: student.dayOneFocusTopic,
          welcomeNote: student.dayOneWelcomeNote,
        }
      : undefined,
    createdAt: student.dayOneRecordedDate || new Date().toISOString().slice(0, 10),
  };

  const adaptedSessions: CenterSession[] = studentSessions.map((s) => {
    const sessMonth = resolveArabicMonthLabel(undefined, s.sessionDate);
    const resolvedMonth = sessMonth !== 'عام' ? sessMonth : monthLabel;
    const sessTerm = inferTermForMonthLabel(resolvedMonth);
    const entry = s.entries.find((e) => e.studentId === student.id)!;
    const maxScore = entry.examMaxScore ?? s.examMaxScore ?? 20;
    const hasExam = entry.examScore !== undefined && entry.examScore !== null;

    return {
      id: s.id,
      teacherId: s.teacherId || teacher.id,
      gradeLevel: s.gradeLevel,
      term: sessTerm,
      monthLabel: resolvedMonth,
      groupName: s.groupName || student.groupName,
      title: s.title,
      sessionDate: s.sessionDate,
      hasExam,
      examMaxScore: maxScore,
      passThresholdPercent: 60,
      entries: [
        {
          studentId: student.id,
          studentName: student.fullName,
          studentCode: student.studentCode,
          attendance: mapAttendance(entry.attendance),
          absenceReason: entry.absenceReason || '',
          examScore: hasExam ? entry.examScore : undefined,
          examMaxScore: hasExam ? maxScore : undefined,
          recitation: mapRecitation(entry.recitationStatus),
          homework: mapHomework(entry.homeworkStatus),
          activity: mapActivity(entry.activityStatus),
          feePaidInSession: Number(entry.tuitionPaidAmount) || 0,
          notes: entry.notes || '',
        },
      ],
    };
  });

  // Also include manual exam_grade records if not already covered by sessions
  records
    .filter((r) => r.studentId === student.id && r.recordType === 'exam_grade' && r.score !== undefined)
    .forEach((rec) => {
      const recMonth = resolveArabicMonthLabel(undefined, rec.dateLabel);
      const resolvedMonth = recMonth !== 'عام' ? recMonth : monthLabel;
      const recTerm = inferTermForMonthLabel(resolvedMonth);
      adaptedSessions.push({
        id: `rec_${rec.id}`,
        teacherId: rec.teacherId || teacher.id,
        gradeLevel: student.gradeLevel,
        term: recTerm,
        monthLabel: resolvedMonth,
        groupName: student.groupName,
        title: rec.title,
        sessionDate: rec.dateLabel,
        hasExam: true,
        examMaxScore: rec.maxScore || 100,
        passThresholdPercent: 60,
        entries: [
          {
            studentId: student.id,
            studentName: student.fullName,
            studentCode: student.studentCode,
            attendance: 'حاضر',
            examScore: rec.score,
            examMaxScore: rec.maxScore || 100,
            recitation: 'أتقن التسميع',
            homework: 'عمل الواجب',
            activity: 'متفاعل',
            feePaidInSession: 0,
            notes: rec.notes || '',
          },
        ],
      });
    });

  return {
    student: centerStudent,
    teacher,
    sessions: adaptedSessions,
    term,
    monthLabel,
  };
}

export interface PortalEnrollmentScorecardInput {
  cardId: string;
  studentName: string;
  studentCode?: string;
  parentName?: string;
  gradeLevel: string;
  subjectName: string;
  teacherId?: string;
  teacherName: string;
  academicStatus?: string;
  overallLevelPercent?: number;
  attendancePercent?: number;
  attendedCount?: number;
  totalSessions?: number;
  homeworkPercent?: number;
  examAvgPercent?: number;
  latestExamTitle?: string;
  latestExamPercent?: number;
  latestExamDate?: string;
  teacherFeedbackNote?: string;
  monthlyDue?: number;
  monthlyPaid?: number;
  tuitionStatus?: TuitionStatus;
  dayOneAttendance?: string;
  dayOneEngagement?: string;
  dayOneFocusTopic?: string;
  dayOneWelcomeNote?: string;
  dayOneRecordedDate?: string;
}

export function adaptEnrollmentCardToScorecard(
  card: PortalEnrollmentScorecardInput,
  teacherProfiles: TeacherProfile[] = DEFAULT_TEACHER_PROFILES
): {
  student: CenterStudent;
  teacher: CenterTeacher;
  sessions: CenterSession[];
  term: TermName;
  monthLabel: string;
} {
  const matchedProfile =
    teacherProfiles.find(
      (t) =>
        (card.teacherId && t.id === card.teacherId) || t.name === card.teacherName
    ) || null;
  const teacher = adaptFirestoreTeacherToCenter(
    matchedProfile,
    card.teacherId || 'tch_portal',
    card.teacherName,
    card.subjectName
  );
  const { term, monthLabel } = getCurrentArabicMonthInfo();
  const periodKey = getMonthPeriodKey(term, monthLabel);

  const due =
    typeof card.monthlyDue === 'number'
      ? card.monthlyDue
      : card.tuitionStatus === 'مدفوع'
      ? 250
      : 250;
  const paid =
    typeof card.monthlyPaid === 'number'
      ? card.monthlyPaid
      : card.tuitionStatus === 'مدفوع'
      ? due
      : card.tuitionStatus === 'جزئي'
      ? Math.round(due / 2)
      : 0;

  const student: CenterStudent = {
    id: card.cardId,
    teacherId: teacher.id,
    studentCode: card.studentCode || '101',
    fullName: card.studentName,
    parentName: card.parentName || 'ولي الأمر',
    groupName: `${card.subjectName} — ${card.gradeLevel}`,
    studentPhone: '',
    parentPhone: '',
    fatherJob: '',
    gradeLevel: card.gradeLevel,
    term,
    monthLabel,
    monthlyFeeAmount: due,
    paidByMonth: { [periodKey]: paid },
    notes: card.teacherFeedbackNote || '',
    firstSessionDiagnostic: card.dayOneFocusTopic
      ? {
          enabled: true,
          recordedDate: card.dayOneRecordedDate || new Date().toISOString().slice(0, 10),
          attendanceStatus: mapAttendance(card.dayOneAttendance || 'حضر'),
          initialEngagement: mapEngagement(card.dayOneEngagement),
          focusTopic: card.dayOneFocusTopic,
          welcomeNote: card.dayOneWelcomeNote,
        }
      : undefined,
    createdAt: card.dayOneRecordedDate || new Date().toISOString().slice(0, 10),
  };

  const count = Math.max(0, Math.min(12, Number(card.totalSessions) || 0));
  const attended = Math.max(0, Math.min(count, Number(card.attendedCount) || 0));
  const hwDoneTarget =
    typeof card.homeworkPercent === 'number'
      ? Math.round((card.homeworkPercent / 100) * Math.max(1, count))
      : count;

  const sessions: CenterSession[] = [];
  for (let i = 0; i < count; i += 1) {
    const isPresent = i < attended;
    const hwDone = i < hwDoneTarget;
    const isLatest = i === count - 1;
    const score =
      isLatest && typeof card.latestExamPercent === 'number'
        ? card.latestExamPercent
        : typeof card.examAvgPercent === 'number' && i % 2 === 1
        ? card.examAvgPercent
        : undefined;

    sessions.push({
      id: `${card.cardId}_s_${i + 1}`,
      teacherId: teacher.id,
      gradeLevel: card.gradeLevel,
      term,
      monthLabel,
      groupName: student.groupName,
      title:
        isLatest && card.latestExamTitle
          ? card.latestExamTitle
          : `حصة ${card.subjectName} (${i + 1})`,
      sessionDate:
        isLatest && card.latestExamDate
          ? card.latestExamDate
          : new Date(Date.now() - (count - 1 - i) * 3 * 86400000).toISOString().slice(0, 10),
      hasExam: score !== undefined,
      examMaxScore: 100,
      passThresholdPercent: 60,
      entries: [
        {
          studentId: student.id,
          studentName: student.fullName,
          studentCode: student.studentCode,
          attendance: isPresent ? 'حاضر' : 'غائب بدون عذر',
          examScore: score,
          examMaxScore: score !== undefined ? 100 : undefined,
          recitation: isPresent ? 'أتقن التسميع' : 'لم يُسمّع',
          homework: hwDone ? 'عمل الواجب' : 'غير مكتمل',
          activity: isPresent ? 'متفاعل' : 'لم يشارك',
          feePaidInSession: i === 0 ? paid : 0,
          notes: isLatest && card.teacherFeedbackNote ? card.teacherFeedbackNote : '',
        },
      ],
    });
  }

  return { student, teacher, sessions, term, monthLabel };
}
