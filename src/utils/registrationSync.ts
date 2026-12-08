import { arrayUnion, doc, getDoc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import {
  DEFAULT_TEACHER_PROFILES,
  FIELD_LIMITS,
  getNextSequentialStudentCode,
  matchesSubjectFilter,
  studentBelongsToTeacher,
  type PortalRegistration,
  type Student,
  type StudentTeacherLink,
  type TeacherProfile,
} from '../types';
import { attachAuditToBatch, type AuditActorContext } from './auditLog';
import type { ScopedTeacherContext } from '../components/teacher/TeachersRosterManager';

function normalizeArabicText(value: string | undefined): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

function normalizePhoneDigits(value: string | undefined): string {
  const digits = (value || '').replace(/\D/g, '');
  if (digits.startsWith('20') && digits.length >= 12) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

export function resolveTeacherForRegistration(
  reg: PortalRegistration,
  teacherProfiles: TeacherProfile[],
  scopedTeacher?: ScopedTeacherContext | null
): TeacherProfile | null {
  const pool = teacherProfiles.length > 0 ? teacherProfiles : DEFAULT_TEACHER_PROFILES;

  if (reg.teacherId) {
    const byId = pool.find((t) => t.id === reg.teacherId);
    if (byId) return byId;
  }

  if (reg.teacherName) {
    const normRegTeacher = normalizeArabicText(reg.teacherName);
    const byName = pool.find((t) => {
      const normProfile = normalizeArabicText(t.name);
      return (
        normProfile === normRegTeacher ||
        normRegTeacher.includes(normProfile) ||
        normProfile.includes(normRegTeacher)
      );
    });
    if (byName) return byName;
  }

  if (reg.subjectName) {
    const bySubject = pool.find((t) => matchesSubjectFilter(t.subject, reg.subjectName));
    if (bySubject) return bySubject;
  }

  if (scopedTeacher) {
    const fromScoped = pool.find((t) => t.id === scopedTeacher.id);
    if (fromScoped) return fromScoped;
  }

  return null;
}

export interface SyncRegistrationsResult {
  syncedCount: number;
  linkedExistingCount: number;
  createdNewCount: number;
  syncedRegIds: string[];
}

export async function syncRegistrationsToTeacherSheets(params: {
  registrations: PortalRegistration[];
  existingStudents: Student[];
  existingLinks: StudentTeacherLink[];
  teacherProfiles: TeacherProfile[];
  scopedTeacher?: ScopedTeacherContext | null;
  isCenterAdmin: boolean;
  ownerId: string;
  auditActor?: AuditActorContext;
}): Promise<SyncRegistrationsResult> {
  const {
    registrations,
    existingStudents,
    existingLinks,
    teacherProfiles,
    scopedTeacher = null,
    isCenterAdmin,
    ownerId,
    auditActor,
  } = params;

  if (!ownerId || registrations.length === 0) {
    return {
      syncedCount: 0,
      linkedExistingCount: 0,
      createdNewCount: 0,
      syncedRegIds: [],
    };
  }

  const batch = writeBatch(db);
  let syncedCount = 0;
  let linkedExistingCount = 0;
  let createdNewCount = 0;
  const syncedRegIds: string[] = [];
  const enrollmentUpdates: Array<{ cardId: string; fields: Record<string, unknown> }> = [];

  // Track virtual newly added docs inside same batch so sequential numeric codes stay unique (>100)
  const localStudentsSnapshot = [...existingStudents];

  for (const reg of registrations.slice(0, 60)) {
    const isParent = reg.roleType === 'parent';
    const rawStudentName = isParent
      ? (reg.studentName || reg.fullName).trim()
      : reg.fullName.trim();
    const studentName = rawStudentName.slice(0, FIELD_LIMITS.fullNameMax) || 'طالب جديد';

    const resolvedTeacher = resolveTeacherForRegistration(reg, teacherProfiles, scopedTeacher);
    const resolvedTeacherId = (resolvedTeacher?.id || reg.teacherId || scopedTeacher?.id || '').slice(
      0,
      128
    );
    const resolvedTeacherName = (
      resolvedTeacher?.name ||
      reg.teacherName ||
      scopedTeacher?.name ||
      'معلم السنتر'
    ).slice(0, 120);
    const resolvedSubject = (
      resolvedTeacher?.subject ||
      reg.subjectName ||
      scopedTeacher?.subject ||
      ''
    ).slice(0, 100);

    const subjectLabel = resolvedSubject ? `مادة ${resolvedSubject}` : 'مجموعة جديدة';
    const groupLabel = `${subjectLabel} · ${resolvedTeacherName}`.slice(0, FIELD_LIMITS.groupNameMax);

    const deterministicStdId = `std_reg_${reg.id}`.slice(0, 128);
    const normTargetName = normalizeArabicText(studentName);
    const normTargetPhone = normalizePhoneDigits(reg.phone);

    // Check if student already exists (either deterministic ID or same name + phone + grade)
    const matchedExisting = localStudentsSnapshot.find((s) => {
      if (s.id === deterministicStdId) return true;
      const sameName = normalizeArabicText(s.fullName) === normTargetName;
      const sameGrade = normalizeArabicText(s.gradeLevel) === normalizeArabicText(reg.gradeLevel);
      const sPhone = normalizePhoneDigits(s.parentPhone);
      const samePhone = normTargetPhone && sPhone && sPhone === normTargetPhone;
      return sameName && sameGrade && samePhone;
    });

    if (matchedExisting) {
      const canUpdateExisting =
        isCenterAdmin ||
        (scopedTeacher && studentBelongsToTeacher(matchedExisting, scopedTeacher.id, existingLinks));

      if (canUpdateExisting && resolvedTeacherId) {
        const alreadyLinked = studentBelongsToTeacher(
          matchedExisting,
          resolvedTeacherId,
          existingLinks
        );
        if (!alreadyLinked && isCenterAdmin) {
          batch.update(doc(db, 'students', matchedExisting.id), {
            assignedTeacherIds: arrayUnion(resolvedTeacherId),
            updatedAt: serverTimestamp(),
          });
          matchedExisting.assignedTeacherIds = Array.from(
            new Set([...(matchedExisting.assignedTeacherIds || []), resolvedTeacherId])
          );
        }

        const linkId = `${matchedExisting.id}__${resolvedTeacherId}`.slice(0, 128);
        const linkExists = existingLinks.some((l) => l.id === linkId);
        if (!linkExists) {
          batch.set(doc(db, 'student_teacher', linkId), {
            studentId: matchedExisting.id,
            studentName,
            teacherId: resolvedTeacherId,
            teacherName: resolvedTeacherName,
            subject: resolvedSubject,
            groupId: '',
            groupName: groupLabel,
            status: 'نشط',
            assignedBy: ownerId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        linkedExistingCount += 1;
      } else if (!canUpdateExisting && resolvedTeacherId) {
        // Scoped teacher cannot read/update another teacher's student doc: create isolated sheet record
        const studentCode = getNextSequentialStudentCode(localStudentsSnapshot);
        const studentFields = {
          fullName: studentName,
          studentCode,
          gradeLevel: reg.gradeLevel,
          groupName: groupLabel,
          parentName: isParent ? reg.fullName.slice(0, FIELD_LIMITS.parentNameMax) : '',
          parentPhone: reg.phone.slice(0, FIELD_LIMITS.parentPhoneMax),
          academicStatus: 'جيد' as const,
          tuitionStatus: 'غير مدفوع' as const,
          tuitionAmountDue: 0,
          tuitionAmountPaid: 0,
          attendanceNote: 'مسجل عبر البوابة الإلكترونية',
          generalNote: (reg.notes || '').slice(0, FIELD_LIMITS.generalNoteMax),
          teacherId: resolvedTeacherId,
          assignedTeacherIds: [resolvedTeacherId],
          primaryGroupId: '',
          ownerId,
        };
        batch.set(doc(db, 'students', deterministicStdId), {
          ...studentFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'student_teacher', `${deterministicStdId}__${resolvedTeacherId}`.slice(0, 128)), {
          studentId: deterministicStdId,
          studentName,
          teacherId: resolvedTeacherId,
          teacherName: resolvedTeacherName,
          subject: resolvedSubject,
          groupId: '',
          groupName: groupLabel,
          status: 'نشط',
          assignedBy: ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        localStudentsSnapshot.push({ id: deterministicStdId, ...studentFields });
        createdNewCount += 1;
      }
    } else {
      const studentCode = getNextSequentialStudentCode(localStudentsSnapshot);
      const studentFields = {
        fullName: studentName,
        studentCode,
        gradeLevel: reg.gradeLevel,
        groupName: groupLabel,
        parentName: isParent ? reg.fullName.slice(0, FIELD_LIMITS.parentNameMax) : '',
        parentPhone: reg.phone.slice(0, FIELD_LIMITS.parentPhoneMax),
        academicStatus: 'جيد' as const,
        tuitionStatus: 'غير مدفوع' as const,
        tuitionAmountDue: 0,
        tuitionAmountPaid: 0,
        attendanceNote: 'مسجل عبر البوابة الإلكترونية',
        generalNote: (reg.notes || '').slice(0, FIELD_LIMITS.generalNoteMax),
        teacherId: resolvedTeacherId,
        assignedTeacherIds: resolvedTeacherId ? [resolvedTeacherId] : [],
        primaryGroupId: '',
        ownerId,
      };
      batch.set(doc(db, 'students', deterministicStdId), {
        ...studentFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (resolvedTeacherId) {
        batch.set(
          doc(db, 'student_teacher', `${deterministicStdId}__${resolvedTeacherId}`.slice(0, 128)),
          {
            studentId: deterministicStdId,
            studentName,
            teacherId: resolvedTeacherId,
            teacherName: resolvedTeacherName,
            subject: resolvedSubject,
            groupId: '',
            groupName: groupLabel,
            status: 'نشط',
            assignedBy: ownerId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }
        );
      }

      localStudentsSnapshot.push({ id: deterministicStdId, ...studentFields });
      createdNewCount += 1;
    }

    // Update registration status & normalized teacherId if missing
    const regPatch: Record<string, unknown> = {
      status: 'مسجل بالسنتر',
    };
    if (resolvedTeacherId && !reg.teacherId) {
      regPatch.teacherId = resolvedTeacherId;
      regPatch.teacherName = resolvedTeacherName;
    }
    batch.update(doc(db, 'portal_registrations', reg.id), regPatch);

    if (reg.enrollmentCardId) {
      enrollmentUpdates.push({
        cardId: reg.enrollmentCardId,
        fields: {
          status: 'مسجل بالسنتر',
          studentId: (matchedExisting?.id || deterministicStdId).slice(0, 128),
          academicStatus: matchedExisting?.academicStatus || 'جيد',
          ...(resolvedTeacherId && !reg.teacherId
            ? { teacherId: resolvedTeacherId, teacherName: resolvedTeacherName }
            : {}),
        },
      });
    }

    attachAuditToBatch(batch, auditActor, {
      action: 'registration_convert',
      targetType: 'student',
      targetId: matchedExisting?.id || deterministicStdId,
      targetName: studentName,
      teacherId: resolvedTeacherId,
      summary: `ترحيل تسجيل «${studentName}» (${reg.gradeLevel}) إلى شيت ${resolvedTeacherName}`,
    });

    syncedCount += 1;
    syncedRegIds.push(reg.id);
  }

  if (syncedCount > 0) {
    await batch.commit();

    // Non-blocking sync for public receipt enrollment cards
    await Promise.all(
      enrollmentUpdates.map(async ({ cardId, fields }) => {
        try {
          const ref = doc(db, 'enrollment_cards', cardId);
          const snap = await getDoc(ref);
          if (snap.exists()) {
            await updateDoc(ref, fields);
          }
        } catch {
          // Ignore missing or restricted enrollment cards
        }
      })
    );
  }

  return {
    syncedCount,
    linkedExistingCount,
    createdNewCount,
    syncedRegIds,
  };
}
