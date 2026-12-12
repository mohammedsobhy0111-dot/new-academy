import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  computeStudentMetrics,
  matchesSubjectFilter,
  type ClassGroup,
  type ClassSession,
  type ParentAlert,
  type PortalRegistration,
  type Student,
  type StudentRecord,
  type TeacherProfile,
} from '../types';
import { buildLiveParentCardFields } from './parentPortalToken';
import type { EnrollmentCard } from '../types';

function normText(v: string | undefined): string {
  return (v || '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

function normDigits(v: string | undefined): string {
  const digits = (v || '').replace(/\D/g, '');
  if (digits.startsWith('20') && digits.length >= 12) return `0${digits.slice(2)}`;
  return digits;
}

export function findStudentForRegistration(
  reg: PortalRegistration,
  students: Student[]
): Student | undefined {
  const deterministicId = `std_reg_${reg.id}`;
  const byId = students.find((s) => s.id === deterministicId);
  if (byId) return byId;

  const targetName = normText(
    reg.roleType === 'parent' ? reg.studentName || reg.fullName : reg.fullName
  );
  const targetGrade = normText(reg.gradeLevel);
  const targetPhone = normDigits(reg.phone);

  return students.find((s) => {
    const sameName = normText(s.fullName) === targetName;
    const sameGrade = !targetGrade || normText(s.gradeLevel) === targetGrade;
    const sPhone = normDigits(s.parentPhone);
    const samePhone = !targetPhone || !sPhone || sPhone === targetPhone;
    return sameName && sameGrade && samePhone;
  });
}

export async function syncStudentsProgressToCards(params: {
  targetStudentIds?: string[];
  students: Student[];
  sessions: ClassSession[];
  records: StudentRecord[];
  parentAlerts: ParentAlert[];
  registrations: PortalRegistration[];
  groups?: ClassGroup[];
  teacherProfiles?: TeacherProfile[];
  skipRecentAlertSync?: boolean;
}): Promise<number> {
  const {
    targetStudentIds,
    students,
    sessions,
    records,
    parentAlerts,
    registrations,
    groups = [],
    teacherProfiles = [],
    skipRecentAlertSync = false,
  } = params;
  if (students.length === 0) return 0;

  const targetSet =
    targetStudentIds && targetStudentIds.length > 0 ? new Set(targetStudentIds) : null;

  let updatedCount = 0;
  const tasks: Promise<void>[] = [];
  const syncedCardIds = new Set<string>();

  // 1) Sync registration-linked enrollment cards
  for (const reg of registrations) {
    if (!reg.enrollmentCardId) continue;
    const student = findStudentForRegistration(reg, students);
    if (!student) continue;
    if (targetSet && !targetSet.has(student.id)) continue;

    const cardId = reg.enrollmentCardId;
    syncedCardIds.add(cardId);
    const regTeacherId = reg.teacherId || '';
    const regTeacherName = reg.teacherName || '';
    const regSubject = reg.subjectName || '';

    const scopedSessions = sessions.filter((sess) => {
      if (regTeacherId && sess.teacherId) return sess.teacherId === regTeacherId;
      if (regTeacherName && sess.instructorName && sess.instructorName.includes(regTeacherName)) {
        return true;
      }
      if (regSubject && matchesSubjectFilter(sess.title, regSubject)) return true;
      return !regTeacherId;
    });

    const scopedRecords = records.filter((rec) => {
      if (regTeacherId && rec.teacherId) return rec.teacherId === regTeacherId;
      return !regTeacherId;
    });

    const metrics = computeStudentMetrics(student.id, scopedSessions, scopedRecords);

    const matchingAlerts = skipRecentAlertSync
      ? []
      : parentAlerts
          .filter((a) => {
            const matchesStudent =
              a.studentId === student.id || normText(a.studentName) === normText(student.fullName);
            if (!matchesStudent) return false;
            if (regTeacherId && a.teacherId) return a.teacherId === regTeacherId;
            return true;
          })
          .sort((a, b) => {
            const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : Date.now();
            const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : Date.now();
            return tb - ta;
          });

    const latestAlert = matchingAlerts[0];
    const latestExam = metrics.recentExams[0];

    const patch: Record<string, unknown> = {
      studentId: student.id.slice(0, 128),
      studentCode: student.studentCode.slice(0, 32),
      groupName: (student.groupName || '').slice(0, 100),
      academicStatus: student.academicStatus,
      tuitionStatus: student.tuitionStatus,
      monthlyDue: Math.max(0, Number(student.tuitionAmountDue) || 0),
      monthlyPaid: Math.max(0, Number(student.tuitionAmountPaid) || 0),
      totalSessions: metrics.totalSessions,
      attendedCount: metrics.attendedCount,
      absentCount: metrics.absentCount,
      reportUpdatedAt: serverTimestamp(),
    };

    if (typeof metrics.overallLevelPercent === 'number') {
      patch.overallLevelPercent = metrics.overallLevelPercent;
    }
    if (typeof metrics.attendancePercent === 'number') {
      patch.attendancePercent = metrics.attendancePercent;
    }
    if (typeof metrics.homeworkPercent === 'number') {
      patch.homeworkPercent = metrics.homeworkPercent;
    }
    if (typeof metrics.recitationPercent === 'number') {
      patch.recitationPercent = metrics.recitationPercent;
    }
    if (typeof metrics.activityPercent === 'number') {
      patch.activityPercent = metrics.activityPercent;
    }
    if (typeof metrics.examAvgPercent === 'number') {
      patch.examAvgPercent = metrics.examAvgPercent;
    }
    if (latestExam) {
      patch.latestExamTitle = latestExam.title.slice(0, 160);
      patch.latestExamPercent = latestExam.percent;
      patch.latestExamDate = latestExam.dateLabel.slice(0, 40);
    }
    if (student.generalNote && student.generalNote.trim()) {
      patch.teacherFeedbackNote = student.generalNote.trim().slice(0, 500);
    } else if (student.attendanceNote && student.attendanceNote.trim()) {
      patch.teacherFeedbackNote = student.attendanceNote.trim().slice(0, 500);
    }
    if (student.dayOneFocusTopic && student.dayOneFocusTopic.trim()) {
      patch.dayOneAttendance = (student.dayOneAttendance || 'حاضر').slice(0, 40);
      patch.dayOneEngagement = (student.dayOneEngagement || 'تفاعل ممتاز').slice(0, 40);
      patch.dayOneFocusTopic = student.dayOneFocusTopic.trim().slice(0, 200);
      if (student.dayOneWelcomeNote) {
        patch.dayOneWelcomeNote = student.dayOneWelcomeNote.trim().slice(0, 400);
      }
      if (student.dayOneRecordedDate) {
        patch.dayOneRecordedDate = student.dayOneRecordedDate.trim().slice(0, 40);
      }
    }
    if (latestAlert && !skipRecentAlertSync) {
      patch.recentAlertTitle = latestAlert.title.slice(0, 160);
      patch.recentAlertMessage = latestAlert.message.slice(0, 1200);
      patch.recentAlertPriority = latestAlert.priority;
      patch.recentAlertDate = new Date().toISOString().slice(0, 10);
    }

    tasks.push(
      (async () => {
        try {
          const ref = doc(db, 'enrollment_cards', cardId);
          const snap = await getDoc(ref);
          if (snap.exists()) {
            await updateDoc(ref, patch);
            updatedCount += 1;
          }
        } catch (err) {
          console.warn('Enrollment card sync skipped:', cardId, err);
        }
      })()
    );
  }

  // 2) Always sync live tokenized parent portal cards (?parent=<token>)
  for (const student of students) {
    const token = (student.parentPortalToken || '').trim();
    if (!token || syncedCardIds.has(token)) continue;
    if (targetSet && !targetSet.has(student.id)) continue;

    const liveFields = buildLiveParentCardFields({
      student,
      token,
      sessions,
      records,
      groups,
      teacherProfiles,
      parentAlerts,
      skipRecentAlertSync,
    });

    tasks.push(
      (async () => {
        try {
          const ref = doc(db, 'enrollment_cards', token);
          const snap = await getDoc(ref);
          if (snap.exists()) {
            const existingCard = snap.data() as EnrollmentCard;
            // Respect locked finalized report on card until teacher explicitly clicks إعادة فتح
            if (existingCard.isReportLocked && liveFields.isReportLocked) {
              const preservedFields = { ...liveFields };
              delete preservedFields.monthlyReportJson;
              delete preservedFields.reportMonthLabel;
              delete preservedFields.isReportLocked;
              await updateDoc(ref, preservedFields);
            } else {
              await updateDoc(ref, liveFields);
            }
          } else {
            await setDoc(ref, {
              ...liveFields,
              submittedAt: serverTimestamp(),
            });
          }
          updatedCount += 1;
        } catch (err) {
          console.warn('Parent portal token card sync skipped:', token, err);
        }
      })()
    );
  }

  await Promise.all(tasks);
  return updatedCount;
}
