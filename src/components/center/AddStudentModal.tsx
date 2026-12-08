import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Hash,
  MessageCircle,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import { useCenterStore } from '../../context/CenterStoreContext';
import {
  DEFAULT_GRADE_OPTIONS,
  INITIAL_ENGAGEMENT_OPTIONS,
  TERM_MONTHS,
  TERM_OPTIONS,
  buildCenterWhatsAppLink,
  buildDayOneWelcomeWhatsAppText,
  buildScorecardShareUrl,
  getNextTeacherStudentCode,
  type CenterAttendanceStatus,
  type CenterStudent,
  type InitialEngagementLevel,
  type TermName,
} from '../../types/center';

interface AddStudentModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultTeacherId?: string;
  defaultGradeLevel?: string;
  defaultTerm?: TermName;
  defaultMonthLabel?: string;
  onCreated?: (student: CenterStudent) => void;
}

const FOCUS_SUGGESTIONS_BY_SUBJECT: Record<string, string[]> = {
  الرياضيات: [
    'تأسيس العمليات الجبرية والإشارات',
    'حل المعادلات والمسائل اللفظية',
    'قوانين الهندسة وخطوات البرهان',
    'النسب المثلثية وتطبيقات الميل',
  ],
  العلوم: [
    'ربط المفاهيم العلمية بالتطبيقات العملية',
    'حل مسائل السرعة والكثافة والمعادلات',
    'التوزيع الإلكتروني وخواص العناصر',
  ],
  'اللغة الإنجليزية': [
    'تأسيس الأزمنة والقواعد الأساسية',
    'بناء حصيلة المفردات وفهم القطعة',
  ],
  'اللغة العربية': [
    'الإعراب وضبط قواعد النحو الأساسية',
    'فهم النصوص والتعبير الإبداعي',
  ],
};

export const AddStudentModal: React.FC<AddStudentModalProps> = ({
  isOpen,
  onClose,
  defaultTeacherId,
  defaultGradeLevel,
  defaultTerm,
  defaultMonthLabel,
  onCreated,
}) => {
  const { state, addStudent, openScorecard } = useCenterStore();

  const initialTeacherId = defaultTeacherId || state.teachers[0]?.id || '';
  const [teacherId, setTeacherId] = useState(initialTeacherId);
  const [fullName, setFullName] = useState('');
  const [parentName, setParentName] = useState('');
  const [fatherJob, setFatherJob] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [gradeLevel, setGradeLevel] = useState(defaultGradeLevel || 'أولى إعدادي');
  const [groupName, setGroupName] = useState('مجموعة السبت والثلاثاء (4 م)');
  const [term, setTerm] = useState<TermName>(defaultTerm || state.activeTerm);
  const [monthLabel, setMonthLabel] = useState(defaultMonthLabel || state.activeMonth);
  const [monthlyFeeAmount, setMonthlyFeeAmount] = useState('250');
  const [initialPaidAmount, setInitialPaidAmount] = useState('250');
  const [notes, setNotes] = useState('');

  // Day-1 Competitive Edge: First Session Fingerprint & Initial Diagnostic
  const [enableDayOneCard, setEnableDayOneCard] = useState(true);
  const [dayOneAttendance, setDayOneAttendance] = useState<CenterAttendanceStatus>('حاضر');
  const [dayOneEngagement, setDayOneEngagement] =
    useState<InitialEngagementLevel>('تفاعل ممتاز');
  const [dayOneFocusTopic, setDayOneFocusTopic] = useState(
    'تأسيس الأساسيات وحل التدريبات المتدرجة'
  );
  const [dayOneWelcomeNote, setDayOneWelcomeNote] = useState(
    'بداية مبشرة، نبدأ معاً بخطة متابعة أسبوعية لضمان التفوق منذ الحصة الأولى.'
  );

  const [createdStudentCard, setCreatedStudentCard] = useState<CenterStudent | null>(null);

  const selectedTeacher = useMemo(
    () => state.teachers.find((t) => t.id === teacherId) || state.teachers[0],
    [state.teachers, teacherId]
  );

  useEffect(() => {
    if (!isOpen) {
      setCreatedStudentCard(null);
      return;
    }
    setCreatedStudentCard(null);
    const tid = defaultTeacherId || state.teachers[0]?.id || '';
    setTeacherId(tid);
    const tObj = state.teachers.find((t) => t.id === tid) || state.teachers[0];
    const gr = defaultGradeLevel || tObj?.grades[0] || 'أولى إعدادي';
    setGradeLevel(gr);
    const groups = tObj?.groupsByGrade[gr] || [];
    setGroupName(groups[0] || 'مجموعة السبت والثلاثاء (4 م)');
    setTerm(defaultTerm || state.activeTerm);
    setMonthLabel(defaultMonthLabel || state.activeMonth);
    setMonthlyFeeAmount(String(tObj?.monthlyFeeDefault || 250));
    setInitialPaidAmount(String(tObj?.monthlyFeeDefault || 250));

    const suggestions = tObj ? FOCUS_SUGGESTIONS_BY_SUBJECT[tObj.subject] : undefined;
    setDayOneFocusTopic(
      suggestions?.[0] || 'تأسيس المهارات الأساسية وحل التدريبات المتدرجة'
    );
  }, [
    isOpen,
    defaultTeacherId,
    defaultGradeLevel,
    defaultTerm,
    defaultMonthLabel,
    state.teachers,
    state.activeTerm,
    state.activeMonth,
  ]);

  const previewNextCode = useMemo(
    () => (teacherId ? getNextTeacherStudentCode(state.students, teacherId) : '101'),
    [state.students, teacherId]
  );

  const availableGrades = useMemo(() => {
    const teacherGrades = selectedTeacher?.grades || [];
    const merged = new Set([...teacherGrades, ...DEFAULT_GRADE_OPTIONS]);
    return Array.from(merged);
  }, [selectedTeacher]);

  const availableGroups = useMemo(() => {
    return (
      selectedTeacher?.groupsByGrade[gradeLevel] || [
        'مجموعة السبت والثلاثاء (4 م)',
        'مجموعة الأحد والأربعاء (6 م)',
      ]
    );
  }, [selectedTeacher, gradeLevel]);

  const subjectFocusChips = useMemo(() => {
    if (!selectedTeacher) return FOCUS_SUGGESTIONS_BY_SUBJECT['الرياضيات'];
    return (
      FOCUS_SUGGESTIONS_BY_SUBJECT[selectedTeacher.subject] || [
        'تأسيس المفاهيم الأساسية للوحدة الأولى',
        'سرعة الفهم وحل نماذج الأسئلة التطبيقية',
      ]
    );
  }, [selectedTeacher]);

  if (!isOpen) return null;

  const handleTeacherChange = (nextTid: string) => {
    setTeacherId(nextTid);
    const tObj = state.teachers.find((t) => t.id === nextTid);
    if (tObj) {
      const firstGrade = tObj.grades[0] || gradeLevel;
      setGradeLevel(firstGrade);
      const firstGroup = tObj.groupsByGrade[firstGrade]?.[0] || groupName;
      setGroupName(firstGroup);
      setMonthlyFeeAmount(String(tObj.monthlyFeeDefault));
      setInitialPaidAmount(String(tObj.monthlyFeeDefault));
      const suggestions = FOCUS_SUGGESTIONS_BY_SUBJECT[tObj.subject];
      if (suggestions?.[0]) setDayOneFocusTopic(suggestions[0]);
    }
  };

  const handleTermChange = (nextTerm: TermName) => {
    setTerm(nextTerm);
    const months = TERM_MONTHS[nextTerm];
    if (!months.includes(monthLabel)) {
      setMonthLabel(months[0]);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!teacherId || !fullName.trim() || !parentName.trim()) return;
    const created = addStudent({
      teacherId,
      fullName,
      parentName,
      groupName,
      studentPhone,
      parentPhone,
      fatherJob,
      gradeLevel,
      term,
      monthLabel,
      monthlyFeeAmount: Number(monthlyFeeAmount) || 250,
      initialPaidAmount: Number(initialPaidAmount) || 0,
      notes,
      firstSessionDiagnostic: enableDayOneCard
        ? {
            enabled: true,
            recordedDate: new Date().toISOString().slice(0, 10),
            attendanceStatus: dayOneAttendance,
            initialEngagement: dayOneEngagement,
            focusTopic: dayOneFocusTopic.trim() || 'تأسيس الأساسيات وحل التدريبات',
            welcomeNote: dayOneWelcomeNote.trim(),
          }
        : undefined,
    });

    onCreated?.(created);

    if (enableDayOneCard) {
      setCreatedStudentCard(created);
    } else {
      onClose();
    }
  };

  const createdTeacher = createdStudentCard
    ? state.teachers.find((t) => t.id === createdStudentCard.teacherId) || selectedTeacher
    : selectedTeacher;

  const dayOneMessage =
    createdStudentCard && createdTeacher
      ? buildDayOneWelcomeWhatsAppText(
          createdStudentCard,
          createdTeacher,
          buildScorecardShareUrl(
            createdStudentCard.id,
            createdStudentCard.term,
            createdStudentCard.monthLabel
          )
        )
      : '';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F1E2E]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-[#E5E0D5] rounded-2xl max-w-2xl w-full shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#E5E0D5] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#E8F3F0] text-[#0B3B32] flex items-center justify-center">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0F1E2E]">
                {createdStudentCard
                  ? 'تم تسجيل الطالب وتجهيز بطاقة اليوم الأول'
                  : 'إضافة طالب جديد'}
              </h3>
              <p className="text-xs text-[#64748B]">
                {createdStudentCard
                  ? 'يمكنك إرسال رسالة الترحيب والتشخيص الأولي لولي الأمر فور انتهاء الحصة الأولى'
                  : 'توليد الكود تلقائياً بعد 100 وتجهيز بصمة الحصة الأولى لولي الأمر'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#334155] hover:bg-[#F3EFE6] cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* POST-CREATION DAY-1 COMPETITIVE EDGE CARD */}
        {createdStudentCard && createdTeacher ? (
          <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
            <div className="bg-[#0B3B32] text-white rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="text-xs font-semibold text-[#F5D08A]">
                  بطاقة ترحيب وتشخيص أولي (اليوم الأول)
                </span>
                <h4 className="text-xl font-extrabold mt-1">
                  {createdStudentCard.fullName}
                </h4>
                <p className="text-xs text-slate-300 mt-1">
                  {createdTeacher.name} ({createdTeacher.subject}) · {createdStudentCard.gradeLevel}{' '}
                  · {createdStudentCard.groupName}
                </p>
              </div>
              <div className="px-3.5 py-2 rounded-lg bg-[#0B3B32] text-white font-mono text-lg font-bold tabular-nums">
                #{createdStudentCard.studentCode}
              </div>
            </div>

            {createdStudentCard.firstSessionDiagnostic && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="bg-[#FAF8F5] rounded-xl p-3.5">
                  <span className="text-[#64748B] block">حضور الحصة الأولى</span>
                  <strong className="text-emerald-700 text-sm block mt-0.5">
                    {createdStudentCard.firstSessionDiagnostic.attendanceStatus}
                  </strong>
                </div>
                <div className="bg-[#FAF8F5] rounded-xl p-3.5">
                  <span className="text-[#64748B] block">مستوى التفاعل المبدئي</span>
                  <strong className="text-[#0F1E2E] text-sm block mt-0.5">
                    {createdStudentCard.firstSessionDiagnostic.initialEngagement}
                  </strong>
                </div>
                <div className="bg-[#FAF8F5] rounded-xl p-3.5">
                  <span className="text-[#64748B] block">أول نقطة تركيز</span>
                  <strong className="text-[#0B3B32] text-xs block mt-0.5 leading-relaxed">
                    {createdStudentCard.firstSessionDiagnostic.focusTopic}
                  </strong>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <span className="text-xs font-bold text-[#334155] block">
                رسالة اليوم الأول الجاهزة لولي الأمر ({createdStudentCard.parentName}):
              </span>
              <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#334155] bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4">
                {dayOneMessage}
              </pre>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E0D5]">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={buildCenterWhatsAppLink(createdStudentCard.parentPhone, dayOneMessage)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                >
                  <MessageCircle className="w-4 h-4" />
                  إرسال رسالة اليوم الأول عبر واتساب
                </a>
                <button
                  type="button"
                  onClick={() => {
                    const target = createdStudentCard;
                    onClose();
                    openScorecard(target.id, target.term, target.monthLabel);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E5E0D5] hover:bg-[#FAF8F5] text-xs font-semibold text-[#0F1E2E] cursor-pointer"
                >
                  <BarChart3 className="w-4 h-4 text-[#0B3B32]" />
                  عرض التقرير الرقمي الشهري
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-[#0B3B32] text-white text-xs font-semibold hover:bg-[#093029] cursor-pointer"
              >
                تم
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
            {/* Teacher + Auto Code Preview Banner */}
            <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex-1 min-w-[200px]">
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  المعلم والمادة *
                </label>
                <select
                  value={teacherId}
                  onChange={(e) => handleTeacherChange(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32] font-semibold"
                >
                  {state.teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} — {t.subject}
                    </option>
                  ))}
                </select>
              </div>

              <div className="text-left">
                <span className="text-xs text-[#64748B] block">الكود التلقائي الجديد للطالب</span>
                <div className="inline-flex items-center gap-1 mt-1 px-3 py-1 rounded-lg bg-[#0B3B32] text-white font-mono text-base font-bold tabular-nums">
                  <Hash className="w-4 h-4" />
                  {previewNextCode}
                </div>
              </div>
            </div>

            {/* 7 Required Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  1. اسم الطالب *
                </label>
                <input
                  required
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="الاسم ثلاثي أو رباعي"
                  className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  2. اسم ولي الأمر *
                </label>
                <input
                  required
                  type="text"
                  value={parentName}
                  onChange={(e) => setParentName(e.target.value)}
                  placeholder="اسم ولي الأمر الكامل"
                  className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  3. رقم هاتف الطالب *
                </label>
                <input
                  required
                  type="tel"
                  value={studentPhone}
                  onChange={(e) => setStudentPhone(e.target.value)}
                  placeholder="010xxxxxxxx"
                  className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32] tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  4. رقم هاتف ولي الأمر (واتساب) *
                </label>
                <input
                  required
                  type="tel"
                  value={parentPhone}
                  onChange={(e) => setParentPhone(e.target.value)}
                  placeholder="010xxxxxxxx"
                  className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32] tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  5. وظيفة الأب *
                </label>
                <input
                  required
                  type="text"
                  value={fatherJob}
                  onChange={(e) => setFatherJob(e.target.value)}
                  placeholder="مثال: مهندس مدني / طبيب / محاسب"
                  className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  6. المجموعة التي يحضر فيها *
                </label>
                <input
                  required
                  list="add-student-groups-list"
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="اختر أو اكتب اسم المجموعة"
                  className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                />
                <datalist id="add-student-groups-list">
                  {availableGroups.map((grp) => (
                    <option key={grp} value={grp} />
                  ))}
                </datalist>
              </div>
            </div>

            {/* 7. Grade Level / Term / Month */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  7. السنة الدراسية *
                </label>
                <select
                  value={gradeLevel}
                  onChange={(e) => setGradeLevel(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                >
                  {availableGrades.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  الترم الدراسي *
                </label>
                <select
                  value={term}
                  onChange={(e) => handleTermChange(e.target.value as TermName)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                >
                  {TERM_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  شهر التسجيل *
                </label>
                <select
                  value={monthLabel}
                  onChange={(e) => setMonthLabel(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                >
                  {TERM_MONTHS[term].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Tuition Fees & Notes */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2 border-t border-[#E5E0D5]">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  المصروف الشهري (ج.م)
                </label>
                <input
                  type="number"
                  min={0}
                  value={monthlyFeeAmount}
                  onChange={(e) => setMonthlyFeeAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32] tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  المدفوع عن شهر {monthLabel} (ج.م)
                </label>
                <input
                  type="number"
                  min={0}
                  value={initialPaidAmount}
                  onChange={(e) => setInitialPaidAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32] tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  ملاحظات (اختياري)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="أي ملاحظات متابعة"
                  className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                />
              </div>
            </div>

            {/* Day-1 Competitive Edge Section */}
            <div className="bg-[#E8F3F0]/60 border border-[#B9DBD1] rounded-xl p-4 space-y-3">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#0B3B32] shrink-0" />
                  <div>
                    <span className="text-xs font-bold text-[#0F1E2E] block">
                      إنشاء بطاقة ترحيب وبصمة الحصة الأولى (انطباع اليوم الأول لولي الأمر)
                    </span>
                    <span className="text-[11px] text-[#4A5568]">
                      يظهر في ملف الطالب وبطاقته الرقمية مع رسالة واتساب جاهزة عقب الحصة الأولى
                    </span>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={enableDayOneCard}
                  onChange={(e) => setEnableDayOneCard(e.target.checked)}
                  className="rounded border-teal-400 text-[#0B3B32]"
                />
              </label>

              {enableDayOneCard && (
                <div className="space-y-3 pt-2 border-t border-[#B9DBD1]/70 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <span className="block font-semibold text-[#334155] mb-1">
                        حالة الحضور في الحصة الأولى
                      </span>
                      <div className="inline-flex bg-white border border-[#E5E0D5] p-0.5 rounded-lg gap-1">
                        {(['حاضر', 'غائب بعذر مسبق'] as CenterAttendanceStatus[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setDayOneAttendance(st)}
                            className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                              dayOneAttendance === st
                                ? 'bg-[#0B3B32] text-white'
                                : 'text-[#4A5568] hover:text-[#0F1E2E]'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="block font-semibold text-[#334155] mb-1">
                        مستوى التفاعل المبدئي
                      </span>
                      <div className="inline-flex bg-white border border-[#E5E0D5] p-0.5 rounded-lg gap-1 flex-wrap">
                        {INITIAL_ENGAGEMENT_OPTIONS.map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => setDayOneEngagement(lvl)}
                            className={`px-2.5 py-1.5 rounded-md font-semibold cursor-pointer ${
                              dayOneEngagement === lvl
                                ? 'bg-[#0B3B32] text-white'
                                : 'text-[#4A5568] hover:text-[#0F1E2E]'
                            }`}
                          >
                            {lvl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      أول نقطة تركيز / تحسين في {selectedTeacher?.subject || 'المادة'}
                    </label>
                    <input
                      type="text"
                      value={dayOneFocusTopic}
                      onChange={(e) => setDayOneFocusTopic(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                    />
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {subjectFocusChips.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => setDayOneFocusTopic(chip)}
                          className="px-2 py-1 rounded-md bg-white border border-[#E5E0D5] hover:border-teal-600 text-[11px] text-[#334155] cursor-pointer"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      ملاحظة المعلم الترحيبية لولي الأمر
                    </label>
                    <input
                      type="text"
                      value={dayOneWelcomeNote}
                      onChange={(e) => setDayOneWelcomeNote(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-[#E5E0D5]">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-[#E5E0D5] text-xs font-semibold text-[#334155] hover:bg-[#FAF8F5] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#0B3B32] hover:bg-[#093029] text-white text-xs font-semibold cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                حفظ الطالب بالكود #{previewNextCode}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
