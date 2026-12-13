import React, { useMemo, useState } from 'react';
import { confirmDelete } from '../ConfirmDeleteDialog';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Check, Edit3, FilePlus2, Plus, Search, Trash2, Wallet, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  calcExamPercentage,
  computeGroupTotalFee,
  createDocId,
  FIELD_LIMITS,
  getPercentageTierLabel,
  RECORD_TYPE_LABELS,
  todayIsoDate,
  type ClassGroup,
  type ClassSession,
  type GroupFeeItem,
  type ParentAlert,
  type PortalRegistration,
  type RecordType,
  type Student,
  type StudentRecord,
  type TeacherProfile,
  type TuitionStatus,
} from '../../types';
import { recordAuditLog, type AuditActorContext } from '../../utils/auditLog';
import { syncStudentsProgressToCards } from '../../utils/studentCardSync';
import type { ScopedTeacherContext } from './TeachersRosterManager';
import { TableExportActions } from '../center/TableExportActions';

interface ManualLedgerProps {
  students: Student[];
  records: StudentRecord[];
  groups?: ClassGroup[];
  sessions?: ClassSession[];
  parentAlerts?: ParentAlert[];
  registrations?: PortalRegistration[];
  teacherProfiles?: TeacherProfile[];
  scopedTeacher?: ScopedTeacherContext | null;
  auditActor?: AuditActorContext;
  ownerId: string;
}

export const ManualLedger: React.FC<ManualLedgerProps> = ({
  students,
  records,
  groups = [],
  sessions = [],
  parentAlerts = [],
  registrations = [],
  teacherProfiles = [],
  scopedTeacher = null,
  auditActor,
  ownerId,
}) => {
  const [typeFilter, setTypeFilter] = useState<string>('الكل');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [studentId, setStudentId] = useState('');
  const [recordType, setRecordType] = useState<RecordType>('exam_grade');
  const [title, setTitle] = useState('');
  const [score, setScore] = useState('');
  const [maxScore, setMaxScore] = useState('100');
  const [amount, setAmount] = useState('');
  const [statusLabel, setStatusLabel] = useState('');
  const [dateLabel, setDateLabel] = useState(todayIsoDate());
  const [notes, setNotes] = useState('');
  const [syncTuitionBalance, setSyncTuitionBalance] = useState(true);
  const [saving, setSaving] = useState(false);

  // Per-group fees + extra fee items management state
  const [editingFeeGroupId, setEditingFeeGroupId] = useState<string | null>(null);
  const [draftGroupBaseFee, setDraftGroupBaseFee] = useState<string>('0');
  const [draftExtraItems, setDraftExtraItems] = useState<GroupFeeItem[]>([]);
  const [newExtraName, setNewExtraName] = useState('');
  const [newExtraAmount, setNewExtraAmount] = useState('');
  const [savingGroupFee, setSavingGroupFee] = useState(false);
  const [groupFeeFeedback, setGroupFeeFeedback] = useState<string | null>(null);

  const scopedGroups = useMemo(() => {
    return groups.filter((g) => !scopedTeacher || g.teacherId === scopedTeacher.id);
  }, [groups, scopedTeacher]);

  const openGroupFeeEditor = (grp: ClassGroup) => {
    setEditingFeeGroupId(grp.id);
    setDraftGroupBaseFee(String(Math.max(0, Number(grp.monthlyFee) || 0)));
    setDraftExtraItems(
      Array.isArray(grp.extraFeeItems)
        ? grp.extraFeeItems.map((it) => ({ ...it }))
        : []
    );
    setNewExtraName('');
    setNewExtraAmount('');
    setGroupFeeFeedback(null);
  };

  const handleAddDraftExtraItem = () => {
    const cleanName = newExtraName.trim().slice(0, 80);
    const cleanAmt = Math.min(1000000, Math.max(0, Math.round(Number(newExtraAmount) || 0)));
    if (!cleanName || draftExtraItems.length >= 15) return;
    setDraftExtraItems((prev) => [
      ...prev,
      { id: createDocId('fee'), name: cleanName, amount: cleanAmt },
    ]);
    setNewExtraName('');
    setNewExtraAmount('');
  };

  const handleSaveGroupFees = async (grp: ClassGroup) => {
    const baseFee = Math.min(1000000, Math.max(0, Math.round(Number(draftGroupBaseFee) || 0)));
    const cleanExtras: GroupFeeItem[] = draftExtraItems
      .map((item) => ({
        id: (item.id || createDocId('fee')).slice(0, 64),
        name: String(item.name || '').trim().slice(0, 80),
        amount: Math.min(1000000, Math.max(0, Math.round(Number(item.amount) || 0))),
      }))
      .filter((item) => item.name.length > 0)
      .slice(0, 15);

    setSavingGroupFee(true);
    setGroupFeeFeedback(null);
    const path = `groups_or_classes/${grp.id}`;
    try {
      await updateDoc(doc(db, 'groups_or_classes', grp.id), {
        monthlyFee: baseFee,
        extraFeeItems: cleanExtras,
        updatedAt: serverTimestamp(),
      });

      const updatedGroupObj: ClassGroup = {
        ...grp,
        monthlyFee: baseFee,
        extraFeeItems: cleanExtras,
      };
      const totalFee = computeGroupTotalFee(updatedGroupObj);

      await recordAuditLog(auditActor, {
        action: 'group_save',
        targetType: 'class_group',
        targetId: grp.id,
        targetName: grp.title,
        teacherId: grp.teacherId || scopedTeacher?.id || '',
        summary: `تحديث مصروفات مجموعة ${grp.title}: أساسي ${baseFee} ج.م + ${cleanExtras.length} بند إضافي (الإجمالي ${totalFee} ج.م)`,
      });

      // Live sync for any students in this group with a parent portal card
      const groupStudentIds = students
        .filter(
          (s) =>
            (s.primaryGroupId === grp.id || s.groupName === grp.title) &&
            (Boolean(s.parentPortalToken) || registrations.length > 0)
        )
        .map((s) => s.id);
      if (groupStudentIds.length > 0) {
        const updatedGroupsList = groups.map((g) => (g.id === grp.id ? updatedGroupObj : g));
        void syncStudentsProgressToCards({
          targetStudentIds: groupStudentIds,
          students,
          sessions,
          records,
          parentAlerts,
          registrations,
          groups: updatedGroupsList,
          teacherProfiles,
        });
      }

      setEditingFeeGroupId(null);
      setGroupFeeFeedback(
        `تم حفظ مصروفات مجموعة «${grp.title}» بنجاح — الإجمالي: ${totalFee.toLocaleString('en-US')} ج.م.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } finally {
      setSavingGroupFee(false);
    }
  };

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      const matchType = typeFilter === 'الكل' || r.recordType === typeFilter;
      const matchSearch =
        !q ||
        r.studentName.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        (r.notes || '').toLowerCase().includes(q);
      return matchType && matchSearch;
    });
  }, [records, typeFilter, search]);

  const teacherLedgerStats = useMemo(() => {
    const tuitionRecords = records.filter((r) => r.recordType === 'tuition_payment');
    const examRecords = records.filter(
      (r) => r.recordType === 'exam_grade' && r.score !== undefined && r.maxScore
    );
    const totalCollectedFromRecords = tuitionRecords.reduce(
      (acc, r) => acc + (Number(r.amount) || 0),
      0
    );
    const totalPaidInSheets = students.reduce(
      (acc, s) => acc + (Number(s.tuitionAmountPaid) || 0),
      0
    );
    const totalDueInSheets = students.reduce(
      (acc, s) => acc + (Number(s.tuitionAmountDue) || 0),
      0
    );
    const examPercentages = examRecords
      .map((r) => calcExamPercentage(Number(r.score), Number(r.maxScore)))
      .filter((v): v is number => v !== null);
    const examAvg =
      examPercentages.length > 0
        ? Math.round(examPercentages.reduce((a, b) => a + b, 0) / examPercentages.length)
        : null;

    return {
      tuitionCount: tuitionRecords.length,
      totalCollected: totalCollectedFromRecords > 0 ? totalCollectedFromRecords : totalPaidInSheets,
      totalDueInSheets,
      examCount: examRecords.length,
      examAvg,
    };
  }, [records, students]);

  const openNew = (presetType: RecordType = 'exam_grade') => {
    setEditingId(null);
    setStudentId(students[0]?.id || '');
    setRecordType(presetType);
    setTitle('');
    setScore('');
    setMaxScore('100');
    setAmount('');
    setStatusLabel('');
    setDateLabel(todayIsoDate());
    setNotes('');
    setSyncTuitionBalance(true);
    setShowForm(true);
  };

  const openEdit = (rec: StudentRecord) => {
    setEditingId(rec.id);
    setStudentId(rec.studentId);
    setRecordType(rec.recordType);
    setTitle(rec.title);
    setScore(rec.score !== undefined ? String(rec.score) : '');
    setMaxScore(rec.maxScore !== undefined ? String(rec.maxScore) : '100');
    setAmount(rec.amount !== undefined ? String(rec.amount) : '');
    setStatusLabel(rec.statusLabel || '');
    setDateLabel(rec.dateLabel);
    setNotes(rec.notes || '');
    setSyncTuitionBalance(false);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetStudent = students.find((s) => s.id === studentId);
    if (!targetStudent || !title.trim()) return;

    setSaving(true);
    const id = editingId || createDocId('rec');
    const path = `student_records/${id}`;
    const resolvedTeacherId = (
      scopedTeacher?.id ||
      targetStudent.teacherId ||
      ''
    ).slice(0, 128);

    try {
      let computedStatus = statusLabel.trim();
      const payload: Record<string, unknown> = {
        studentName: targetStudent.fullName.slice(0, FIELD_LIMITS.fullNameMax),
        recordType,
        title: title.trim().slice(0, FIELD_LIMITS.recordTitleMax),
        dateLabel: (dateLabel || todayIsoDate()).slice(0, FIELD_LIMITS.dateLabelMax),
        notes: notes.trim().slice(0, FIELD_LIMITS.notesMax),
        teacherId: resolvedTeacherId,
        updatedAt: serverTimestamp(),
      };

      if (recordType === 'exam_grade') {
        const sVal = Math.max(0, Number(score) || 0);
        const mVal = Math.max(1, Number(maxScore) || 100);
        payload.score = sVal;
        payload.maxScore = mVal;
        if (!computedStatus) computedStatus = `${sVal} / ${mVal}`;
      } else if (recordType === 'tuition_payment') {
        const amtVal = Math.max(0, Number(amount) || 0);
        payload.amount = amtVal;
        if (!computedStatus) computedStatus = `${amtVal} ج.م`;
      }

      payload.statusLabel = computedStatus.slice(0, FIELD_LIMITS.statusLabelMax);

      let updatedStudentsForSync = students;
      if (editingId) {
        await updateDoc(doc(db, 'student_records', editingId), payload);
      } else {
        await setDoc(doc(db, 'student_records', id), {
          ...payload,
          studentId: targetStudent.id,
          ownerId,
          createdAt: serverTimestamp(),
        });

        if (recordType === 'tuition_payment' && syncTuitionBalance) {
          const added = Math.max(0, Number(amount) || 0);
          const newPaid = (targetStudent.tuitionAmountPaid || 0) + added;
          const due = targetStudent.tuitionAmountDue || 0;
          const nextStatus: TuitionStatus =
            due > 0 && newPaid >= due ? 'مدفوع' : newPaid > 0 ? 'جزئي' : 'غير مدفوع';
          await updateDoc(doc(db, 'students', targetStudent.id), {
            tuitionAmountPaid: newPaid,
            tuitionStatus: nextStatus,
            updatedAt: serverTimestamp(),
          });
          updatedStudentsForSync = students.map((st) =>
            st.id === targetStudent.id
              ? { ...st, tuitionAmountPaid: newPaid, tuitionStatus: nextStatus }
              : st
          );
        }
      }

      await recordAuditLog(auditActor, {
        action: 'grade_or_tuition_record',
        targetType: 'student_record',
        targetId: id,
        targetName: targetStudent.fullName,
        teacherId: resolvedTeacherId,
        summary: `${editingId ? 'تعديل' : 'إضافة'} ${RECORD_TYPE_LABELS[recordType]}: ${title.trim()} (${targetStudent.fullName})`,
      });

      if (targetStudent.parentPortalToken || registrations.length > 0) {
        const syncedRecord: StudentRecord = {
          id,
          studentId: targetStudent.id,
          studentName: targetStudent.fullName,
          recordType,
          title: String(payload.title),
          score: payload.score as number | undefined,
          maxScore: payload.maxScore as number | undefined,
          amount: payload.amount as number | undefined,
          statusLabel: String(payload.statusLabel),
          dateLabel: String(payload.dateLabel),
          notes: String(payload.notes),
          teacherId: resolvedTeacherId,
          ownerId,
        };
        const nextRecords = editingId
          ? records.map((r) => (r.id === editingId ? { ...r, ...syncedRecord } : r))
          : [syncedRecord, ...records];
        void syncStudentsProgressToCards({
          targetStudentIds: [targetStudent.id],
          students: updatedStudentsForSync,
          sessions,
          records: nextRecords,
          parentAlerts,
          registrations,
          groups,
          teacherProfiles,
        });
      }

      setShowForm(false);
      setEditingId(null);
    } catch (err) {
      handleFirestoreError(err, editingId ? OperationType.UPDATE : OperationType.CREATE, path);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (rec: StudentRecord) => {
    const path = `student_records/${rec.id}`;
    confirmDelete({
      label: `سجل «${rec.title || rec.studentName}»`,
      detail: 'الحذف نهائي ومش هينفع ترجعه.',
      onConfirm: async () => {
    try {
      await deleteDoc(doc(db, 'student_records', rec.id));
      await recordAuditLog(auditActor, {
        action: 'grade_or_tuition_record',
        targetType: 'student_record',
        targetId: rec.id,
        targetName: rec.studentName,
        teacherId: scopedTeacher?.id || rec.teacherId || '',
        summary: `حذف سجل ${rec.title} للطالب ${rec.studentName}`,
      });
      const targetStudent = students.find((s) => s.id === rec.studentId);
      if (targetStudent && (targetStudent.parentPortalToken || registrations.length > 0)) {
        void syncStudentsProgressToCards({
          targetStudentIds: [targetStudent.id],
          students,
          sessions,
          records: records.filter((r) => r.id !== rec.id),
          parentAlerts,
          registrations,
          groups,
          teacherProfiles,
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
            {scopedTeacher
              ? `مصاريف ودرجات طلاب ${scopedTeacher.name} (${scopedTeacher.subject})`
              : 'الإضافات اليدوية السريعة (الدرجات والمصاريف والسجلات)'}
          </h2>
          <p className="text-sm text-[#4A5568]">
            {scopedTeacher
              ? `سجل درجات الامتحانات ومصاريف طلاب مادتك فقط (${students.length} طالب في الشيت).`
              : 'سجل درجات الامتحانات، دفعات المصاريف، الحضور، أو أي ملاحظات يدوية مخصصة لأي طالب.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={students.length === 0}
            onClick={() => openNew('exam_grade')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#0F1E2E] text-white text-xs font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>تسجيل درجة امتحان</span>
          </button>
          <button
            type="button"
            disabled={students.length === 0}
            onClick={() => openNew('tuition_payment')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#9E7221] text-white text-xs font-semibold rounded-lg hover:bg-[#845E1A] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>تسجيل دفع مصاريف</span>
          </button>
          <button
            type="button"
            disabled={students.length === 0}
            onClick={() => openNew('custom')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>إضافة يدوية أخرى</span>
          </button>
        </div>
      </div>

      {/* Per-teacher Tuition & Exam Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-3 bg-white border border-[#E5E0D5] rounded-xl divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#E5E0D5]">
        <div className="p-4">
          <p className="text-xs text-[#64748B]">إجمالي المصاريف المحصلة لهذا المعلم</p>
          <p className="font-mono text-2xl font-bold text-[#9E7221] tabular-nums mt-1">
            {teacherLedgerStats.totalCollected.toLocaleString('en-US')} ج.م
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
            {teacherLedgerStats.tuitionCount} دفعة مسجلة
            {teacherLedgerStats.totalDueInSheets > 0
              ? ` · مطلوب بالشيت ${teacherLedgerStats.totalDueInSheets.toLocaleString('en-US')} ج.م`
              : ''}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#64748B]">امتحانات ودرجات الطلاب</p>
          <p className="font-mono text-2xl font-bold text-[#0D6E52] tabular-nums mt-1">
            {teacherLedgerStats.examAvg !== null ? `${teacherLedgerStats.examAvg}%` : '—'}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
            متوسط {teacherLedgerStats.examCount} درجة مسجلة
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#64748B]">إجمالي سجلات المادة</p>
          <p className="font-mono text-2xl font-bold text-[#0F1E2E] tabular-nums mt-1">
            {records.length}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
            لعدد {students.length} طالب في الشيت
          </p>
        </div>
      </div>

      {groupFeeFeedback && (
        <div className="p-3 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-bold text-[#065F46] flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <Check className="w-4 h-4 text-[#0D6E52]" />
            {groupFeeFeedback}
          </span>
          <button type="button" onClick={() => setGroupFeeFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Group Annual/Base Tuition + Extra Fee Items */}
      {scopedGroups.length > 0 && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E] flex items-center gap-2">
                <Wallet className="w-4 h-4 text-[#9E7221]" />
                <span>مصروفات السنة الدراسية للمجموعات والبنود الإضافية</span>
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                حدّد المصروف الأساسي لكل مجموعة مع إمكانية إضافة بنود إضافية (مثل: مذكرات، امتحانات، مراجعات) محفوظة مباشرة على وثيقة المجموعة.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {scopedGroups.map((grp) => {
              const baseFee = Math.max(0, Number(grp.monthlyFee) || 0);
              const extras = Array.isArray(grp.extraFeeItems) ? grp.extraFeeItems : [];
              const totalFee = computeGroupTotalFee(grp);
              const isEditingThis = editingFeeGroupId === grp.id;

              return (
                <div
                  key={grp.id}
                  className={`rounded-xl border p-4 space-y-3 transition-colors ${
                    isEditingThis
                      ? 'bg-[#FAF5EB]/55 border-[#9E7221]'
                      : 'bg-[#FAF8F5] border-[#E5E0D5]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-bold text-[#8A641E]">{grp.gradeLevel}</p>
                      <h4 className="font-display text-sm font-bold text-[#0F1E2E] mt-0.5">
                        {grp.title}
                      </h4>
                      <p className="text-[11px] text-[#64748B]">
                        {grp.teacherName} · {grp.subject}
                      </p>
                    </div>
                    {!isEditingThis && (
                      <button
                        type="button"
                        onClick={() => openGroupFeeEditor(grp)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#D8D1C4] text-[11px] font-semibold text-[#0F1E2E] rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>تعديل</span>
                      </button>
                    )}
                  </div>

                  {!isEditingThis ? (
                    <div className="space-y-2 pt-2 border-t border-[#E5E0D5] text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[#4A5568]">المبلغ الأساسي:</span>
                        <span className="font-mono font-bold text-[#0F1E2E] tabular-nums">
                          {baseFee.toLocaleString('en-US')} ج.م
                        </span>
                      </div>
                      {extras.length > 0 && (
                        <div className="space-y-1">
                          {extras.map((ex) => (
                            <div key={ex.id} className="flex items-center justify-between text-[11px] text-[#4A5568]">
                              <span>+ {ex.name}</span>
                              <span className="font-mono font-semibold tabular-nums">
                                {Number(ex.amount).toLocaleString('en-US')} ج.م
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center justify-between pt-1.5 border-t border-[#E5E0D5]/70 font-bold">
                        <span className="text-[#0B3B32]">إجمالي المجموعة:</span>
                        <span className="font-mono text-sm text-[#0D6E52] tabular-nums">
                          {totalFee.toLocaleString('en-US')} ج.م
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 pt-2 border-t border-[#E5E0D5]">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                          المصروف الأساسي للمجموعة (ج.م)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={1000000}
                          value={draftGroupBaseFee}
                          onChange={(e) => setDraftGroupBaseFee(e.target.value)}
                          className="w-full px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-xs font-mono font-bold tabular-nums"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-[#334155]">
                          <span>بنود إضافية ({draftExtraItems.length}/15)</span>
                        </div>
                        {draftExtraItems.map((ex, idx) => (
                          <div key={ex.id} className="flex items-center gap-1.5">
                            <input
                              type="text"
                              maxLength={80}
                              value={ex.name}
                              onChange={(e) =>
                                setDraftExtraItems((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, name: e.target.value } : it))
                                )
                              }
                              placeholder="اسم البند"
                              className="flex-1 min-w-0 px-2.5 py-1 bg-white border border-[#D8D1C4] rounded text-[11px]"
                            />
                            <input
                              type="number"
                              min={0}
                              max={1000000}
                              value={ex.amount}
                              onChange={(e) =>
                                setDraftExtraItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx ? { ...it, amount: Number(e.target.value) || 0 } : it
                                  )
                                )
                              }
                              className="w-20 px-2 py-1 bg-white border border-[#D8D1C4] rounded text-[11px] font-mono tabular-nums"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setDraftExtraItems((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                              title="حذف البند"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}

                        {draftExtraItems.length < 15 && (
                          <div className="flex items-center gap-1.5 pt-1">
                            <input
                              type="text"
                              maxLength={80}
                              value={newExtraName}
                              onChange={(e) => setNewExtraName(e.target.value)}
                              placeholder="بند جديد (مثال: ملزمة)"
                              className="flex-1 min-w-0 px-2.5 py-1 bg-white border border-[#D8D1C4] rounded text-[11px]"
                            />
                            <input
                              type="number"
                              min={0}
                              max={1000000}
                              value={newExtraAmount}
                              onChange={(e) => setNewExtraAmount(e.target.value)}
                              placeholder="المبلغ"
                              className="w-20 px-2 py-1 bg-white border border-[#D8D1C4] rounded text-[11px] font-mono tabular-nums"
                            />
                            <button
                              type="button"
                              onClick={handleAddDraftExtraItem}
                              disabled={!newExtraName.trim()}
                              className="px-2 py-1 bg-[#0B3B32] text-white text-[11px] font-bold rounded disabled:opacity-40 cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-xs font-bold text-[#0B3B32] pt-1 border-t border-[#E5E0D5]">
                        <span>الإجمالي بعد الحفظ:</span>
                        <span className="font-mono tabular-nums">
                          {computeGroupTotalFee({
                            monthlyFee: Number(draftGroupBaseFee) || 0,
                            extraFeeItems: draftExtraItems,
                          }).toLocaleString('en-US')}{' '}
                          ج.م
                        </span>
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingFeeGroupId(null)}
                          className="px-3 py-1.5 bg-white border border-[#D8D1C4] text-[11px] rounded-lg cursor-pointer"
                        >
                          إلغاء
                        </button>
                        <button
                          type="button"
                          disabled={savingGroupFee}
                          onClick={() => void handleSaveGroupFees(grp)}
                          className="px-3.5 py-1.5 bg-[#0D6E52] text-white text-[11px] font-bold rounded-lg hover:bg-[#0B5942] disabled:opacity-50 cursor-pointer"
                        >
                          {savingGroupFee ? 'جاري الحفظ...' : 'حفظ مصروفات المجموعة'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {students.length === 0 && (
        <div className="bg-[#FAF5EB] border border-[#9E7221]/40 rounded-xl p-5 text-sm text-[#0F1E2E]">
          يرجى إضافة طالب واحد على الأقل من تبويب <strong>"الطلاب وحالاتهم"</strong> حتى تتمكن من تسجيل الدرجات والمصاريف له.
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSave}
          className="bg-white border border-[#9E7221]/50 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              {editingId ? 'تعديل السجل' : 'إضافة سجل يدوي جديد'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1.5 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">الطالب *</label>
              <select
                required
                disabled={Boolean(editingId)}
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm disabled:opacity-60"
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.studentCode})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                نوع الإضافة *
              </label>
              <select
                value={recordType}
                onChange={(e) => setRecordType(e.target.value as RecordType)}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                {Object.entries(RECORD_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                العنوان / البند *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.recordTitleMax}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  recordType === 'exam_grade'
                    ? 'مثال: امتحان الوحدة الثانية'
                    : recordType === 'tuition_payment'
                    ? 'مثال: مصاريف شهر ديسمبر'
                    : 'مثال: تقييم الحضور الأسبوعي'
                }
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            {recordType === 'exam_grade' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                    درجة الطالب *
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    required
                    value={score}
                    onChange={(e) => setScore(e.target.value)}
                    className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                    الدرجة الكاملة (من كام؟) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={maxScore}
                    onChange={(e) => setMaxScore(e.target.value)}
                    className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono tabular-nums"
                  />
                </div>
                {score !== '' && Number(maxScore) > 0 && (() => {
                  const pct = calcExamPercentage(Number(score), Number(maxScore));
                  if (pct === null) return null;
                  const t = getPercentageTierLabel(pct);
                  return (
                    <div className="flex flex-col justify-center px-3.5 py-2 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg">
                      <span className="text-[11px] text-[#64748B]">النسبة المئوية المحسوبة</span>
                      <span className={`font-mono text-base font-bold tabular-nums ${t.colorClass}`}>
                        {pct}% ({t.label})
                      </span>
                    </div>
                  );
                })()}
              </>
            )}

            {recordType === 'tuition_payment' && (
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  المبلغ المدفوع (ج.م) *
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono tabular-nums"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                التاريخ *
              </label>
              <input
                type="date"
                required
                value={dateLabel}
                onChange={(e) => setDateLabel(e.target.value)}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                توصيف / حالة مختصرة
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.statusLabelMax}
                value={statusLabel}
                onChange={(e) => setStatusLabel(e.target.value)}
                placeholder="مثال: ممتاز / تم التسليم / مقبول"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                ملاحظات إضافية
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.notesMax}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="أي تفاصيل أخرى حول الدرجة أو الدفعة..."
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>
          </div>

          {!editingId && recordType === 'tuition_payment' && (
            <label className="flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={syncTuitionBalance}
                onChange={(e) => setSyncTuitionBalance(e.target.checked)}
                className="accent-[#9E7221] w-4 h-4"
              />
              <span>إضافة المبلغ تلقائياً إلى إجمالي المصاريف المدفوعة في ملف الطالب</span>
            </label>
          )}

          <div className="flex justify-end gap-3 pt-3 border-t border-[#E5E0D5]">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 border border-[#D8D1C4] text-sm rounded-lg cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'جاري الحفظ...' : editingId ? 'حفظ التعديل' : 'تسجيل الإضافة'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F3F0EA] rounded-lg">
          {['الكل', 'exam_grade', 'tuition_payment', 'attendance', 'homework', 'custom'].map(
            (key) => (
              <button
                key={key}
                type="button"
                onClick={() => setTypeFilter(key)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  typeFilter === key
                    ? 'bg-white text-[#0F1E2E] shadow-xs'
                    : 'text-[#4A5568] hover:text-[#0F1E2E]'
                }`}
              >
                {key === 'الكل' ? 'الكل' : RECORD_TYPE_LABELS[key as RecordType]}
              </button>
            )
          )}
        </div>
        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[#64748B] absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث باسم الطالب أو البند..."
            className="w-full pr-10 pl-4 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
          />
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
        {filteredRecords.length === 0 ? (
          <div className="p-12 text-center">
            <FilePlus2 className="w-9 h-9 text-[#9E7221] mx-auto mb-3" />
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">لا توجد سجلات بعد</h3>
            <p className="mt-1 text-sm text-[#64748B]">
              استخدم الأزرار أعلاه لتسجيل درجات الامتحانات أو المصاريف أو الملاحظات اليدوية.
            </p>
          </div>
        ) : (
          <>
            <div className="px-4 py-3 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-2 bg-[#FAF8F5]">
              <span className="text-xs font-semibold text-[#4A5568] tabular-nums">
                السجلات المعروضة: {filteredRecords.length} سجل
              </span>
              <TableExportActions
                filename="manual_ledger_records"
                headers={[
                  'التاريخ',
                  'الطالب',
                  'النوع',
                  'العنوان / البند',
                  'الدرجة / المبلغ',
                  'النسبة % / الحالة',
                  'ملاحظات',
                ]}
                rows={filteredRecords.map((rec) => {
                  const pct =
                    rec.recordType === 'exam_grade' && rec.score !== undefined && rec.maxScore
                      ? calcExamPercentage(rec.score, rec.maxScore)
                      : null;
                  const valueCol =
                    rec.recordType === 'exam_grade' && rec.score !== undefined && rec.maxScore
                      ? `${rec.score}/${rec.maxScore}`
                      : rec.recordType === 'tuition_payment' && rec.amount !== undefined
                      ? `${rec.amount} ج.م`
                      : rec.statusLabel || '—';
                  const statusCol =
                    pct !== null ? `${pct}%` : rec.statusLabel || '—';
                  return [
                    rec.dateLabel,
                    rec.studentName,
                    RECORD_TYPE_LABELS[rec.recordType],
                    rec.title,
                    valueCol,
                    statusCol,
                    rec.notes || '—',
                  ];
                })}
              />
            </div>
            <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead>
                <tr className="bg-[#F7F4EE] border-b border-[#E5E0D5] text-xs font-semibold text-[#4A5568]">
                  <th className="py-3 px-4">التاريخ</th>
                  <th className="py-3 px-4">الطالب</th>
                  <th className="py-3 px-4">النوع</th>
                  <th className="py-3 px-4">العنوان / البند</th>
                  <th className="py-3 px-4">القيمة / الدرجة</th>
                  <th className="py-3 px-4">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E0D5] text-sm">
                {filteredRecords.map((rec) => (
                  <tr key={rec.id} className="hover:bg-[#FAF8F5]">
                    <td className="py-3.5 px-4 font-mono text-xs text-[#64748B] tabular-nums whitespace-nowrap">
                      {rec.dateLabel}
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-[#0F1E2E]">{rec.studentName}</td>
                    <td className="py-3.5 px-4 text-xs text-[#8A641E] font-medium">
                      {RECORD_TYPE_LABELS[rec.recordType]}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-[#0F1E2E] font-medium">{rec.title}</div>
                      {rec.notes && <div className="text-xs text-[#64748B]">{rec.notes}</div>}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs font-semibold text-[#0D6E52] tabular-nums whitespace-nowrap">
                      {rec.recordType === 'exam_grade' && rec.score !== undefined && rec.maxScore
                        ? `${calcExamPercentage(rec.score, rec.maxScore) ?? 0}% (${rec.score}/${rec.maxScore})`
                        : rec.statusLabel || '—'}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(rec)}
                          className="p-1.5 text-[#4A5568] hover:text-[#0F1E2E] hover:bg-[#F3F0EA] rounded cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(rec)}
                          className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>
    </div>
  );
};
