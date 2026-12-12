import React, { useEffect, useState } from 'react';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Calendar, Plus, Users, Wallet, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  computeGroupTotalFee,
  createDocId,
  DAYS_OF_WEEK,
  FIELD_LIMITS,
  GRADE_LEVELS,
  type ClassGroup,
  type GroupFeeItem,
  type GroupScheduleSlot,
  type TeacherProfile,
} from '../../types';
import { attachAuditToBatch, type AuditActorContext } from '../../utils/auditLog';

interface InlineGroupSetupPanelProps {
  teacherId: string;
  teacherProfiles: TeacherProfile[];
  availableGrades: string[];
  initialGrade: string;
  editingGroup?: ClassGroup | null;
  ownerId: string;
  auditActor?: AuditActorContext;
  promptBanner?: string | null;
  onSaved: (savedGroup: ClassGroup) => void;
  onCancel: () => void;
}

export const InlineGroupSetupPanel: React.FC<InlineGroupSetupPanelProps> = ({
  teacherId,
  teacherProfiles,
  availableGrades,
  initialGrade,
  editingGroup = null,
  ownerId,
  auditActor,
  promptBanner,
  onSaved,
  onCancel,
}) => {
  const teacherObj = teacherProfiles.find((tp) => tp.id === teacherId) || teacherProfiles[0];
  const gradeOptions = Array.from(
    new Set([...(availableGrades.length > 0 ? availableGrades : []), ...GRADE_LEVELS])
  );

  const [gradeLevel, setGradeLevel] = useState<string>(
    editingGroup?.gradeLevel || initialGrade || gradeOptions[0] || GRADE_LEVELS[3]
  );
  const [title, setTitle] = useState<string>(editingGroup?.title || '');
  const [monthlyFee, setMonthlyFee] = useState<string>(() => {
    if (editingGroup && typeof editingGroup.monthlyFee === 'number') {
      return String(editingGroup.monthlyFee);
    }
    const defFee = teacherObj?.gradeFees?.[initialGrade];
    return typeof defFee === 'number' && defFee > 0 ? String(defFee) : '';
  });
  const [scheduleDays, setScheduleDays] = useState<GroupScheduleSlot[]>(() => {
    if (editingGroup?.scheduleDays && editingGroup.scheduleDays.length > 0) {
      return editingGroup.scheduleDays.map((s) => ({ ...s }));
    }
    if (editingGroup?.dayOfWeek) {
      return [{ day: editingGroup.dayOfWeek, timeSlot: editingGroup.timeSlot || '04:00 م' }];
    }
    return [
      { day: 'السبت', timeSlot: '04:00 م' },
      { day: 'الثلاثاء', timeSlot: '04:00 م' },
    ];
  });
  const [extraFeeItems, setExtraFeeItems] = useState<GroupFeeItem[]>(
    Array.isArray(editingGroup?.extraFeeItems)
      ? editingGroup.extraFeeItems.map((it) => ({ ...it }))
      : []
  );
  const [newExtraName, setNewExtraName] = useState('');
  const [newExtraAmount, setNewExtraAmount] = useState('');
  const [location, setLocation] = useState<string>(
    editingGroup?.location || 'قاعة السنتر الرئيسية'
  );
  const [notes, setNotes] = useState<string>(editingGroup?.notes || '');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!editingGroup && initialGrade) {
      setGradeLevel(initialGrade);
      const defFee = teacherObj?.gradeFees?.[initialGrade];
      if (typeof defFee === 'number' && defFee > 0) {
        setMonthlyFee(String(defFee));
      }
    }
  }, [initialGrade, editingGroup, teacherObj]);

  const totalComputedFee = computeGroupTotalFee({
    monthlyFee: Number(monthlyFee) || 0,
    extraFeeItems,
  });

  const handleToggleDayChip = (dayName: string) => {
    const exists = scheduleDays.some((s) => s.day === dayName);
    if (exists) {
      if (scheduleDays.length <= 1) return;
      setScheduleDays((prev) => prev.filter((s) => s.day !== dayName));
    } else {
      if (scheduleDays.length >= 6) return;
      const defaultTime = scheduleDays[0]?.timeSlot || '04:00 م';
      setScheduleDays((prev) => [...prev, { day: dayName, timeSlot: defaultTime }]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const resolvedTeacherId = (teacherId || teacherObj?.id || '').trim();
    const cleanSlots = scheduleDays
      .map((s) => ({
        day: (s.day || '').trim().slice(0, FIELD_LIMITS.dayOfWeekMax),
        timeSlot: (s.timeSlot || '').trim().slice(0, FIELD_LIMITS.timeSlotMax),
      }))
      .filter((s) => s.day && s.timeSlot)
      .slice(0, 7);

    if (!resolvedTeacherId) {
      setFormError('يرجى تحديد المعلم أولاً.');
      return;
    }
    if (!title.trim()) {
      setFormError('يرجى إدخال اسم المجموعة (مثال: مجموعة السبت والثلاثاء).');
      return;
    }
    if (cleanSlots.length === 0) {
      setFormError('يرجى اختيار يوم وموعد واحد على الأقل للمجموعة.');
      return;
    }
    if (monthlyFee.trim() === '' || Number(monthlyFee) < 0) {
      setFormError('يرجى تحديد مصروفات المجموعة (أدخل 0 إذا كانت مجانية).');
      return;
    }

    setSaving(true);
    const id = editingGroup?.id || createDocId('grp');
    const path = `groups_or_classes/${id}`;
    const parsedFee = Math.min(1000000, Math.max(0, Math.round(Number(monthlyFee) || 0)));
    const cleanExtras: GroupFeeItem[] = extraFeeItems
      .map((item) => ({
        id: (item.id || createDocId('fee')).slice(0, 64),
        name: String(item.name || '').trim().slice(0, 80),
        amount: Math.min(1000000, Math.max(0, Math.round(Number(item.amount) || 0))),
      }))
      .filter((item) => item.name.length > 0)
      .slice(0, 15);

    const payload: Record<string, unknown> = {
      teacherId: resolvedTeacherId.slice(0, 128),
      teacherName: (teacherObj?.name || 'المعلم').slice(0, FIELD_LIMITS.fullNameMax),
      subject: (teacherObj?.subject || 'عام').slice(0, FIELD_LIMITS.subjectMax),
      title: title.trim().slice(0, FIELD_LIMITS.groupNameMax),
      gradeLevel: gradeLevel.slice(0, FIELD_LIMITS.gradeLevelMax),
      dayOfWeek: cleanSlots[0].day.slice(0, FIELD_LIMITS.dayOfWeekMax),
      timeSlot: cleanSlots[0].timeSlot.slice(0, FIELD_LIMITS.timeSlotMax),
      scheduleDays: cleanSlots,
      monthlyFee: parsedFee,
      extraFeeItems: cleanExtras,
      location: (location.trim() || 'قاعة السنتر الرئيسية').slice(0, FIELD_LIMITS.locationMax),
      notes: notes.trim().slice(0, FIELD_LIMITS.notesMax),
      isActive: true,
      updatedAt: serverTimestamp(),
    };

    const scheduleMirrorId = `sch_grp_${id}`.slice(0, 128);
    const schedulePayload = {
      title: `${payload.subject} — ${payload.title}`.slice(0, FIELD_LIMITS.recordTitleMax),
      gradeLevel: payload.gradeLevel,
      groupName: payload.title,
      dayOfWeek: cleanSlots.map((s) => s.day).join(' / ').slice(0, FIELD_LIMITS.dayOfWeekMax),
      timeSlot: cleanSlots[0].timeSlot,
      location: payload.location,
      instructor: payload.teacherName,
      notes: payload.notes,
      isActive: true,
      groupId: id,
      updatedAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      if (editingGroup) {
        batch.update(doc(db, 'groups_or_classes', id), payload);
        const mirrorRef = doc(db, 'schedules', scheduleMirrorId);
        const mirrorSnap = await getDoc(mirrorRef);
        if (mirrorSnap.exists()) {
          batch.update(mirrorRef, schedulePayload);
        } else {
          batch.set(mirrorRef, {
            ...schedulePayload,
            teacherId: payload.teacherId,
            ownerId,
            createdAt: serverTimestamp(),
          });
        }
      } else {
        batch.set(doc(db, 'groups_or_classes', id), {
          ...payload,
          ownerId,
          createdAt: serverTimestamp(),
        });
        batch.set(doc(db, 'schedules', scheduleMirrorId), {
          ...schedulePayload,
          teacherId: payload.teacherId,
          ownerId,
          createdAt: serverTimestamp(),
        });
      }

      attachAuditToBatch(batch, auditActor, {
        action: 'group_save',
        targetType: 'class_group',
        targetId: id,
        targetName: String(payload.title),
        teacherId: resolvedTeacherId,
        summary: `${editingGroup ? 'تحديث' : 'إنشاء'} مجموعة ${payload.title} (${gradeLevel} · ${cleanSlots.length} أيام · ${computeGroupTotalFee({ monthlyFee: parsedFee, extraFeeItems: cleanExtras })} ج.م)`,
      });

      await batch.commit();

      const savedObj: ClassGroup = {
        id,
        teacherId: String(payload.teacherId),
        teacherName: String(payload.teacherName),
        subject: String(payload.subject),
        title: String(payload.title),
        gradeLevel: String(payload.gradeLevel),
        dayOfWeek: String(payload.dayOfWeek),
        timeSlot: String(payload.timeSlot),
        scheduleDays: cleanSlots,
        monthlyFee: parsedFee,
        extraFeeItems: cleanExtras,
        location: String(payload.location),
        notes: String(payload.notes),
        isActive: true,
        ownerId,
      };
      onSaved(savedObj);
    } catch (err) {
      handleFirestoreError(err, editingGroup ? OperationType.UPDATE : OperationType.CREATE, path);
      setFormError('تعذر حفظ المجموعة، يرجى المحاولة مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      id="inline-group-panel"
      onSubmit={handleSubmit}
      className="bg-white border-2 border-[#0B3B32]/40 rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm"
    >
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E5E0D5]">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-display text-base sm:text-lg font-bold text-[#0F1E2E]">
              {editingGroup
                ? `تعديل مجموعة «${editingGroup.title}»`
                : `إضافة مجموعة جديدة داخل صف «${gradeLevel}»`}
            </h3>
            <p className="text-xs text-[#64748B]">
              حدّد اسم المجموعة، مصروفاتها الشهرية، وأيام ومواعيد العمل — وعند إضافة أي طالب فيها تُطبَّق له تلقائياً.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="p-1.5 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
          aria-label="إغلاق"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {promptBanner && (
        <div className="p-3 rounded-xl bg-[#FAF5EB] border border-[#9E7221]/50 text-xs font-bold text-[#8A641E]">
          {promptBanner}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs font-semibold text-[#334155] mb-1.5">
            الصف الدراسي *
          </label>
          <select
            value={gradeLevel}
            onChange={(e) => {
              const nextG = e.target.value;
              setGradeLevel(nextG);
              if (!editingGroup && typeof teacherObj?.gradeFees?.[nextG] === 'number') {
                setMonthlyFee(String(teacherObj.gradeFees[nextG]));
              }
            }}
            className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-bold text-[#0F1E2E]"
          >
            {gradeOptions.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#334155] mb-1.5">
            اسم المجموعة *
          </label>
          <input
            type="text"
            required
            autoFocus
            maxLength={FIELD_LIMITS.groupNameMax}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="مثال: مجموعة السبت والثلاثاء (عصراً)"
            className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#334155] mb-1.5">
            المصروفات الشهرية الأساسية للمجموعة (ج.م) *
          </label>
          <div className="relative">
            <Wallet className="w-4 h-4 text-[#8A641E] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="number"
              required
              min={0}
              max={1000000}
              value={monthlyFee}
              onChange={(e) => setMonthlyFee(e.target.value)}
              placeholder="مثال: 350"
              className="w-full pr-9 pl-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono font-bold tabular-nums"
            />
          </div>
        </div>
      </div>

      {/* Days & Times Builder */}
      <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#0B3B32]" />
            <p className="text-xs font-bold text-[#0F1E2E]">
              الأيام والمواعيد التي تشتغل فيها المجموعة *
            </p>
          </div>
          <span className="text-[11px] font-mono font-bold text-[#0B3B32]">
            {scheduleDays.length} يوم محدد
          </span>
        </div>

        {/* Quick day toggle chips */}
        <div className="flex flex-wrap gap-1.5">
          {DAYS_OF_WEEK.map((d) => {
            const active = scheduleDays.some((s) => s.day === d);
            return (
              <button
                key={d}
                type="button"
                onClick={() => handleToggleDayChip(d)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                    : 'bg-white text-[#4A5568] border-[#D8D1C4] hover:border-[#0B3B32]'
                }`}
              >
                {d}
              </button>
            );
          })}
        </div>

        {/* Per-day time inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {scheduleDays.map((slot, idx) => (
            <div
              key={`${slot.day}_${idx}`}
              className="flex items-center gap-2 bg-white border border-[#D8D1C4] rounded-xl p-2.5"
            >
              <span className="px-2 py-1 rounded bg-[#0B3B32]/10 text-[#0B3B32] text-xs font-bold shrink-0">
                {slot.day}
              </span>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.timeSlotMax}
                value={slot.timeSlot}
                onChange={(e) =>
                  setScheduleDays((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, timeSlot: e.target.value } : item))
                  )
                }
                placeholder="04:00 م"
                className="flex-1 min-w-0 px-2.5 py-1 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-semibold"
              />
              {scheduleDays.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setScheduleDays((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="p-1 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                  title="إزالة اليوم"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Extra Fee Items (Optional) */}
      <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold text-[#0F1E2E]">
            بنود مصروفات إضافية للمجموعة (اختياري — مذكرات، امتحانات...)
          </p>
          <span className="font-mono text-xs font-bold text-[#0D6E52] bg-white border border-[#D8D1C4] px-2.5 py-1 rounded-lg tabular-nums">
            إجمالي مصروفات المجموعة: {totalComputedFee.toLocaleString('en-US')} ج.م
          </span>
        </div>

        {extraFeeItems.length > 0 && (
          <div className="space-y-1.5">
            {extraFeeItems.map((ex, idx) => (
              <div key={ex.id} className="flex items-center gap-2 bg-white border border-[#D8D1C4] rounded-lg p-2">
                <span className="flex-1 text-xs font-semibold text-[#0F1E2E]">{ex.name}</span>
                <span className="text-xs font-mono font-bold text-[#0D6E52] tabular-nums">
                  {ex.amount} ج.م
                </span>
                <button
                  type="button"
                  onClick={() => setExtraFeeItems((prev) => prev.filter((_, i) => i !== idx))}
                  className="p-1 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {extraFeeItems.length < 15 && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              maxLength={80}
              value={newExtraName}
              onChange={(e) => setNewExtraName(e.target.value)}
              placeholder="اسم البند الإضافي (مثال: ملزمة المراجعة)"
              className="flex-1 min-w-[160px] px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-xs"
            />
            <input
              type="number"
              min={0}
              max={1000000}
              value={newExtraAmount}
              onChange={(e) => setNewExtraAmount(e.target.value)}
              placeholder="المبلغ (ج.م)"
              className="w-28 px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-xs font-mono tabular-nums"
            />
            <button
              type="button"
              disabled={!newExtraName.trim()}
              onClick={() => {
                const cleanName = newExtraName.trim().slice(0, 80);
                if (!cleanName) return;
                setExtraFeeItems((prev) => [
                  ...prev,
                  {
                    id: createDocId('fee'),
                    name: cleanName,
                    amount: Math.min(1000000, Math.max(0, Math.round(Number(newExtraAmount) || 0))),
                  },
                ]);
                setNewExtraName('');
                setNewExtraAmount('');
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-[#0B3B32] text-[#0B3B32] text-xs font-bold rounded-lg disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة بند</span>
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold text-[#334155] mb-1">القاعة / المكان</label>
          <input
            type="text"
            maxLength={FIELD_LIMITS.locationMax}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="قاعة السنتر الرئيسية"
            className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#334155] mb-1">ملاحظات (اختياري)</label>
          <input
            type="text"
            maxLength={FIELD_LIMITS.notesMax}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="ملاحظات المجموعة..."
            className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
          />
        </div>
      </div>

      {formError && (
        <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-semibold text-[#B91C1C]">
          {formError}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#E5E0D5]">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 border border-[#D8D1C4] text-[#4A5568] text-xs font-bold rounded-xl hover:bg-[#FAF8F5] cursor-pointer"
        >
          إلغاء
        </button>
        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 bg-[#0B3B32] text-white text-xs font-extrabold rounded-xl hover:opacity-95 disabled:opacity-50 cursor-pointer"
        >
          {saving
            ? 'جاري الحفظ...'
            : editingGroup
            ? 'حفظ تعديلات المجموعة'
            : 'حفظ المجموعة بالمصروفات والأيام'}
        </button>
      </div>
    </form>
  );
};
