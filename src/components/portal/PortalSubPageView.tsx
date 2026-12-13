import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  ClipboardCheck,
  Crown,
  ExternalLink,
  GraduationCap,
  Layers,
  MessageSquare,
  UserCircle2,
} from 'lucide-react';
import {
  GRADE_LEVELS,
  getAcademicMonthOrderIndex,
  matchesGradeFilter,
  matchesSubjectFilter,
  resolveArabicMonthLabel,
  type SubjectTab,
  type TeacherBuiltInTabId,
  type TeacherPageTab,
  type TeacherProfile,
  hasSocialLinks,
} from '../../types';
import { buildPortalUrl } from '../../utils/portalUrls';
import { getDayOrderIndex, renderHonorTierEmblem } from './portalHelpers';
import { SocialLinksBar } from '../SocialLinksBar';

// Extracted from StudentPortal.tsx to keep that file under the editor size cap.
// The component scope is passed in as one context object.
export interface PortalSubPageCtx {
  accent: string;
  accomplishments: any[];
  activeSubjectTabId: any;
  activeSubjectTeacherId: any;
  activeTeacherGrade: any;
  activeTeacherMonth: any;
  announcements: any[];
  failedTabImageIds: any;
  honors: any[];
  iconBox: any;
  openSupportWithContext: any;
  openTabSummaryId: any;
  outerRadiusClass: string;
  portalView: any;
  primary: string;
  schedules: any[];
  setActiveTeacherMonth: any;
  setFailedTabImageIds: any;
  setOpenTabSummaryId: any;
  setSelectedTeacherModal: any;
  setShowAllGradeCards: any;
  setSummaryMonthFilter: any;
  setTeacherInnerView: any;
  showAllGradeCards: any;
  subjectTabs: any[];
  summaries: any[];
  summaryMonthFilter: any;
  teacherInnerView: any;
  teacherPageTabs: any[];
  teachers: any[];
  v: any;
}

export function renderPortalSubPage(ctx: PortalSubPageCtx) {
  const {
    accent, accomplishments, activeSubjectTabId, activeSubjectTeacherId, activeTeacherGrade,
    activeTeacherMonth, announcements, failedTabImageIds, honors, iconBox, openSupportWithContext,
    openTabSummaryId, outerRadiusClass, portalView, primary, schedules, setActiveTeacherMonth,
    setFailedTabImageIds, setOpenTabSummaryId, setSelectedTeacherModal, setShowAllGradeCards,
    setSummaryMonthFilter, setTeacherInnerView, showAllGradeCards, subjectTabs, summaries,
    summaryMonthFilter, teacherInnerView, teacherPageTabs, teachers, v,
  } = ctx;

    const matchedTabFromState = subjectTabs.find((t) => t.id === activeSubjectTabId) || null;
    const directTeacher =
      teachers.find((t) => t.id === activeSubjectTeacherId) || null;

    const effectiveTab: SubjectTab | null =
      matchedTabFromState ||
      (directTeacher
        ? {
            id: `virtual_${directTeacher.id}`,
            subjectName: directTeacher.subject,
            title: directTeacher.subject,
            subtitle: `صفحة المعلم ${directTeacher.name}`,
            teacherId: directTeacher.id,
            teacherName: directTeacher.name,
            showExamNotice: false,
            showInHome: true,
            displayOrder: 1,
            ownerId: '',
          }
        : subjectTabs[0] || null);

    if (!effectiveTab) {
      return (
        <section className="max-w-4xl mx-auto px-4 sm:px-6 py-12 text-center space-y-4">
          <p className="text-sm text-[#64748B]">لم يتم العثور على هذه المادة.</p>
          <a
            href={buildPortalUrl({})}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-5 py-2.5 text-white text-xs font-bold rounded-lg cursor-pointer"
            style={{ backgroundColor: primary }}
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة للرئيسية</span>
          </a>
        </section>
      );
    }

    const matchedTeachers = teachers.filter(
      (t) =>
        (effectiveTab.teacherId && t.id === effectiveTab.teacherId) ||
        matchesSubjectFilter(t.subject, effectiveTab.subjectName)
    );

    const tabTeachers: TeacherProfile[] =
      matchedTeachers.length > 0
        ? matchedTeachers
        : [
            {
              id: effectiveTab.teacherId || effectiveTab.id,
              name: effectiveTab.teacherName || `معلم مادة ${effectiveTab.subjectName}`,
              subject: effectiveTab.subjectName,
              title: `معلم ${effectiveTab.subjectName}`,
              bio: effectiveTab.subtitle || `متابعة شاملة لمادة ${effectiveTab.subjectName}.`,
              photoUrl: '',
              isVisible: true,
              displayOrder: 1,
            },
          ];

    const selectedTeacher =
      directTeacher ||
      tabTeachers.find((t) => t.id === activeSubjectTeacherId) ||
      tabTeachers[0];

    // 1. DEDICATED SUBJECT PAGE (Lists Subject Teachers)
    if (portalView === 'subject') {
      const imgFailed = Boolean(failedTabImageIds[effectiveTab.id]);
      return (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-16 space-y-6">
          {/* Top Navigation Bar & Breadcrumb */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E5E0D5] rounded-xl px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <a
                href={buildPortalUrl({})}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-bold hover:underline cursor-pointer"
                style={{ color: primary }}
              >
                <ArrowRight className="w-4 h-4" />
                <span>الرئيسية</span>
              </a>
              <ChevronLeft className="w-3.5 h-3.5 text-[#94A3B8]" />
              <span className="font-bold" style={{ color: accent }}>
                مادة {effectiveTab.title}
              </span>
            </div>
            <button
              type="button"
              onClick={() => openSupportWithContext(effectiveTab.subjectName, undefined, true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-semibold cursor-pointer hover:bg-[#F3F0EA]"
              style={{ color: primary }}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>استفسر عن المادة</span>
            </button>
          </div>

          {/* Subject Header Banner */}
          <div
            className={`${outerRadiusClass} overflow-hidden border border-[#E5E0D5] bg-white grid grid-cols-1 md:grid-cols-12`}
          >
            <div className="md:col-span-5 aspect-[16/10] md:aspect-auto bg-[#F3F0EA] relative min-h-[180px]">
              {effectiveTab.imageUrl && !imgFailed ? (
                <img
                  src={effectiveTab.imageUrl}
                  alt={effectiveTab.title}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedTabImageIds((prev: any) => ({ ...prev, [effectiveTab.id]: true }))
                  }
                  className="w-full h-full object-cover"
                />
              ) : (
                <div
                  className="w-full h-full flex flex-col items-center justify-center gap-2 p-6 text-white"
                  style={{
                    background: `linear-gradient(135deg, ${primary} 0%, #093029 65%, ${accent}BB 100%)`,
                  }}
                >
                  <BookOpen className="w-10 h-10 text-[#F5D08A]" />
                  <span className="font-display text-lg font-bold">{effectiveTab.subjectName}</span>
                </div>
              )}
            </div>
            <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-center space-y-2.5">
              <p className="text-xs font-bold" style={{ color: accent }}>
                صفحة المادة · {effectiveTab.subjectName}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold" style={{ color: primary }}>
                {effectiveTab.title}
              </h1>
              <p className="text-sm text-[#4A5568] leading-relaxed">
                {effectiveTab.subtitle ||
                  `اختر المعلم أدناه للدخول إلى صفحته المستقلة واختيار سنتك الدراسية لعرض المواعيد والخطط والملفات والأوائل.`}
              </p>
            </div>
          </div>

          {/* Teachers Teaching This Subject */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-bold" style={{ color: primary }}>
                  مدرسو مادة {effectiveTab.subjectName}
                </h2>
                <p className="text-xs text-[#64748B]">
                  اضغط على المعلم للدخول إلى صفحته الخاصة واختيار السنة الدراسية
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-[#64748B] tabular-nums">
                {tabTeachers.length} معلم
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {tabTeachers.map((t) => (
                <a
                  key={t.id}
                  href={buildPortalUrl({ subject: effectiveTab.id, teacher: t.id })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`text-right bg-white p-5 ${outerRadiusClass} border-2 border-[#E5E0D5] hover:border-[#0B3B32] transition-all hover:-translate-y-0.5 hover:shadow-sm cursor-pointer flex items-center gap-4`}
                >
                  {t.photoUrl ? (
                    <img
                      src={t.photoUrl}
                      alt={t.name}
                      referrerPolicy="no-referrer"
                      className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl object-cover shrink-0 border border-[#E5E0D5]"
                    />
                  ) : (
                    <div
                      className="w-16 h-16 rounded-2xl flex items-center justify-center shrink-0 text-white"
                      style={{ backgroundColor: primary }}
                    >
                      <UserCircle2 className="w-8 h-8 text-[#F5D08A]" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <h3 className="font-display text-lg font-bold truncate" style={{ color: primary }}>
                      {t.name}
                    </h3>
                    <p className="text-xs font-semibold" style={{ color: accent }}>
                      {t.title || `معلم ${t.subject}`}
                    </p>
                    {t.bio && (
                      <p className="text-xs text-[#64748B] line-clamp-2 mt-1">{t.bio}</p>
                    )}
                    <p className="mt-2 text-xs font-bold inline-flex items-center gap-1" style={{ color: primary }}>
                      <span>دخول صفحة المعلم</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </p>
                  </div>
                </a>
              ))}
            </div>
          </div>
        </section>
      );
    }

    // 2. DEDICATED TEACHER PAGE (Banner -> Mobile-Friendly Academic Years -> Scoped Details)
    const subjectLabel = selectedTeacher.subject || effectiveTab.subjectName;
    const belongsToTeacher = (
      itemTeacherId: string | undefined,
      subjectField: string | undefined,
      secondaryField?: string
    ) => {
      if (itemTeacherId && itemTeacherId.trim()) {
        return itemTeacherId === selectedTeacher.id;
      }
      const subjectMatch =
        matchesSubjectFilter(subjectField, subjectLabel) ||
        matchesSubjectFilter(secondaryField, subjectLabel);
      if (!subjectMatch) return false;
      if (tabTeachers.length <= 1) return true;
      return (
        (subjectField && subjectField.includes(selectedTeacher.name)) ||
        (secondaryField && secondaryField.includes(selectedTeacher.name)) ||
        false
      );
    };

    const teacherAllSchedules = schedules
      .filter((s) => belongsToTeacher(s.teacherId, s.title, s.instructor))
      .sort((a, b) => getDayOrderIndex(a.dayOfWeek) - getDayOrderIndex(b.dayOfWeek));
    const teacherAllSummaries = summaries.filter((sum) =>
      belongsToTeacher(sum.teacherId, sum.subject, sum.title)
    );
    const teacherAllAccomplishments = accomplishments.filter((acc) =>
      belongsToTeacher(acc.teacherId, acc.subjectOrTrack, acc.title)
    );
    const teacherAllHonors = honors.filter((hon) =>
      belongsToTeacher(hon.teacherId, hon.title, hon.description)
    );
    const teacherAllExams = announcements.filter(
      (ann) =>
        ann.category === 'موعد امتحان' &&
        belongsToTeacher(ann.teacherId, ann.title, ann.body)
    );
    const teacherAllCustomTabs = teacherPageTabs.filter(
      (pt) =>
        pt.isVisible &&
        pt.teacherId === selectedTeacher.id &&
        pt.title !== '__METHODOLOGY_CONFIG__' &&
        pt.gradeLevel !== '__SYSTEM__'
    );

    const gradeStats = GRADE_LEVELS.map((grade) => {
      const accCount = teacherAllAccomplishments.filter((a) =>
        matchesGradeFilter(a.gradeLevel, grade)
      ).length;
      const schCount = teacherAllSchedules.filter((s) =>
        matchesGradeFilter(s.gradeLevel, grade)
      ).length;
      const sumCount = teacherAllSummaries.filter((s) =>
        matchesGradeFilter(s.gradeLevel, grade)
      ).length;
      const honCount = teacherAllHonors.filter((h) =>
        matchesGradeFilter(h.gradeLevel, grade)
      ).length;
      const tabCount = teacherAllCustomTabs.filter(
        (pt) => pt.gradeLevel === 'الكل' || matchesGradeFilter(pt.gradeLevel, grade)
      ).length;
      return {
        grade,
        accCount,
        schCount,
        sumCount,
        honCount,
        tabCount,
        total: accCount + schCount + sumCount + honCount + tabCount,
      };
    });

    const activeGrades = gradeStats.filter((g) => g.total > 0);
    const visibleGradeCards = showAllGradeCards
      ? gradeStats
      : activeGrades.length > 0
      ? activeGrades
      : gradeStats;

    const resolvedGrade = activeTeacherGrade;
    const gradeMatch = (itemGrade?: string) =>
      resolvedGrade === 'الكل' || matchesGradeFilter(itemGrade, resolvedGrade);

    const gradeSchedules = resolvedGrade
      ? teacherAllSchedules.filter((s) => gradeMatch(s.gradeLevel))
      : [];
    const gradeSummaries = resolvedGrade
      ? teacherAllSummaries.filter((s) => gradeMatch(s.gradeLevel))
      : [];
    const gradeAccomplishments = resolvedGrade
      ? teacherAllAccomplishments.filter((a) => gradeMatch(a.gradeLevel))
      : [];
    const gradeHonors = resolvedGrade
      ? teacherAllHonors.filter((h) => gradeMatch(h.gradeLevel))
      : [];
    const gradeExams = resolvedGrade
      ? teacherAllExams.filter((e) => gradeMatch(e.gradeLevel))
      : [];
    const gradePageTabs = resolvedGrade
      ? teacherAllCustomTabs.filter((pt) => pt.gradeLevel === 'الكل' || gradeMatch(pt.gradeLevel))
      : [];
    const gradeMonthTabs = gradePageTabs.filter((pt) => pt.tabKind === 'month');
    const gradeCustomOnlyTabs = gradePageTabs.filter((pt) => pt.tabKind === 'custom');

    // Collect and sort unique academic months for the selected grade
    const monthSet = new Set<string>();
    gradeMonthTabs.forEach((mt) => {
      monthSet.add(resolveArabicMonthLabel(mt.monthLabel || mt.title));
    });
    gradeAccomplishments.forEach((a) => {
      monthSet.add(resolveArabicMonthLabel(a.monthLabel, a.dateLabel));
    });
    gradeSummaries.forEach((s) => {
      monthSet.add(resolveArabicMonthLabel(s.monthLabel, s.dateLabel));
    });
    gradeExams.forEach((e) => {
      monthSet.add(resolveArabicMonthLabel(e.monthLabel, e.dateLabel));
    });

    const sortedMonths = Array.from(monthSet).sort(
      (a, b) => getAcademicMonthOrderIndex(a) - getAcademicMonthOrderIndex(b)
    );
    const selectedMonth =
      activeTeacherMonth && sortedMonths.includes(activeTeacherMonth)
        ? activeTeacherMonth
        : sortedMonths[0] || '';

    const hiddenBuiltInSet = new Set<TeacherBuiltInTabId>(
      selectedTeacher.hiddenBuiltInTabs || []
    );

    const visibleTabs: { id: string; label: string; kind: 'builtin' | 'custom'; customTab?: TeacherPageTab }[] = [];
    if (!hiddenBuiltInSet.has('schedules') && v.subjectTabsSchedules) {
      visibleTabs.push({
        id: 'schedules',
        label: `مواعيد الحصص (${gradeSchedules.length})`,
        kind: 'builtin',
      });
    }
    if (!hiddenBuiltInSet.has('months')) {
      visibleTabs.push({
        id: 'months',
        label: sortedMonths.length > 0 ? `الشهور والمحتوى (${sortedMonths.length})` : 'الشهور والمحتوى',
        kind: 'builtin',
      });
    }
    if (!hiddenBuiltInSet.has('summaries') && v.subjectTabsSummaries) {
      visibleTabs.push({
        id: 'summaries',
        label: `كل الملفات والملازم (${gradeSummaries.length})`,
        kind: 'builtin',
      });
    }
    if (!hiddenBuiltInSet.has('exams_honors') && (v.subjectTabsExams || v.subjectTabsHonors)) {
      visibleTabs.push({
        id: 'exams_honors',
        label: `الامتحان الشامل والأوائل (${gradeHonors.length})`,
        kind: 'builtin',
      });
    }
    gradeCustomOnlyTabs.forEach((ct) => {
      visibleTabs.push({
        id: `custom:${ct.id}`,
        label: ct.title,
        kind: 'custom',
        customTab: ct,
      });
    });

    const activeWorkspaceTabId = visibleTabs.some((t) => t.id === teacherInnerView)
      ? teacherInnerView
      : visibleTabs[0]?.id || 'schedules';

    const selectedMonthCustomHubs = selectedMonth
      ? gradeMonthTabs.filter(
          (mt) => resolveArabicMonthLabel(mt.monthLabel || mt.title) === selectedMonth
        )
      : [];
    const selectedMonthAccomplishments = selectedMonth
      ? gradeAccomplishments.filter(
          (a) => resolveArabicMonthLabel(a.monthLabel, a.dateLabel) === selectedMonth
        )
      : [];
    const selectedMonthCompleted = selectedMonthAccomplishments.filter(
      (a) => a.progressPercent >= 100
    );
    const selectedMonthRemaining = selectedMonthAccomplishments.filter(
      (a) => a.progressPercent < 100
    );
    const selectedMonthSummaries = selectedMonth
      ? gradeSummaries.filter(
          (s) => resolveArabicMonthLabel(s.monthLabel, s.dateLabel) === selectedMonth
        )
      : [];
    const selectedMonthExams = selectedMonth
      ? gradeExams.filter(
          (e) => resolveArabicMonthLabel(e.monthLabel, e.dateLabel) === selectedMonth
        )
      : [];

    const filteredLibrarySummaries =
      summaryMonthFilter === 'الكل'
        ? gradeSummaries
        : gradeSummaries.filter(
            (s) => resolveArabicMonthLabel(s.monthLabel, s.dateLabel) === summaryMonthFilter
          );

    const activeCustomTabObj =
      activeWorkspaceTabId.startsWith('custom:')
        ? gradeCustomOnlyTabs.find((ct) => `custom:${ct.id}` === activeWorkspaceTabId) || null
        : null;

    const hasRealSubjectTab = subjectTabs.some((t) => t.id === effectiveTab.id);

    return (
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-16 space-y-6">
        {/* Top Mobile-Friendly Back & Breadcrumb Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-[#E5E0D5] rounded-xl px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <a
              href={buildPortalUrl({})}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-bold hover:underline cursor-pointer"
              style={{ color: primary }}
            >
              <ArrowRight className="w-4 h-4" />
              <span>الرئيسية</span>
            </a>
            {hasRealSubjectTab && (
              <>
                <ChevronLeft className="w-3.5 h-3.5 text-[#94A3B8]" />
                <a
                  href={buildPortalUrl({ subject: effectiveTab.id })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold hover:underline cursor-pointer"
                  style={{ color: accent }}
                >
                  {effectiveTab.title}
                </a>
              </>
            )}
            <ChevronLeft className="w-3.5 h-3.5 text-[#94A3B8]" />
            <span className="font-bold text-[#0F1E2E]">{selectedTeacher.name}</span>
          </div>

          {resolvedGrade && (
            <a
              href={buildPortalUrl({
                subject: hasRealSubjectTab ? effectiveTab.id : undefined,
                teacher: selectedTeacher.id,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-bold cursor-pointer hover:bg-[#F3F0EA]"
              style={{ color: primary }}
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>تغيير السنة الدراسية</span>
            </a>
          )}
        </div>

        {/* Dedicated Teacher Banner */}
        <div
          className="p-5 sm:p-7 rounded-2xl text-white flex flex-col lg:flex-row lg:items-center justify-between gap-5 shadow-sm"
          style={{
            background: `linear-gradient(135deg, ${primary} 0%, #093029 65%, ${accent}BB 100%)`,
          }}
        >
          <div className="flex items-start sm:items-center gap-4">
            {selectedTeacher.photoUrl ? (
              <img
                src={selectedTeacher.photoUrl}
                alt={selectedTeacher.name}
                referrerPolicy="no-referrer"
                className="w-24 h-24 sm:w-32 sm:h-32 rounded-2xl object-cover border-2 border-[#F5D08A]/60 shrink-0"
              />
            ) : (
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white/10 border border-white/25 flex items-center justify-center shrink-0">
                <UserCircle2 className="w-9 h-9 text-[#F5D08A]" />
              </div>
            )}
            <div className="space-y-1">
              <p className="text-xs font-medium text-[#F5D08A]">
                صفحة المعلم · مادة {subjectLabel}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold">
                {selectedTeacher.name}
              </h1>
              <p className="text-xs sm:text-sm text-white/85 max-w-2xl leading-relaxed">
                {selectedTeacher.bio ||
                  `كل ما يخص مادة ${subjectLabel} من مواعيد، شهور المنهج، ملفات، وأوائل مرتباً حسب السنة الدراسية.`}
              </p>
              {hasSocialLinks(selectedTeacher.socialLinks) && (
                <SocialLinksBar
                  links={selectedTeacher.socialLinks}
                  size={32}
                  align="start"
                  background="rgba(255,255,255,0.14)"
                  color="#F5D08A"
                  className="pt-2"
                />
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSelectedTeacherModal(selectedTeacher)}
              className="px-4 py-2.5 bg-white/10 border border-white/25 text-white text-xs font-semibold rounded-lg hover:bg-white/20 cursor-pointer whitespace-nowrap shrink-0"
            >
              نبذة ومواعيد المعلم
            </button>
            <button
              type="button"
              onClick={() => openSupportWithContext(subjectLabel, selectedTeacher, true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[#0F1E2E] text-xs font-bold rounded-lg cursor-pointer whitespace-nowrap shrink-0"
              style={{ backgroundColor: '#F5D08A' }}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>راسل {selectedTeacher.name}</span>
            </button>
          </div>
        </div>

        {/* Step A: Pick Academic Year (clean mobile-first card selector when none chosen yet) */}
        {!resolvedGrade ? (
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold" style={{ color: accent }}>
                  اختر السنة الدراسية
                </p>
                <h2 className="font-display text-xl font-bold mt-0.5" style={{ color: primary }}>
                  السنين الدراسية المتاحة عند {selectedTeacher.name}
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  اضغط على صفك الدراسي لفتح التابات المنظمة (المواعيد، الشهور، الملفات، والأوائل)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={buildPortalUrl({
                    subject: hasRealSubjectTab ? effectiveTab.id : undefined,
                    teacher: selectedTeacher.id,
                    grade: 'الكل',
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg border bg-[#FAF8F5] border-[#D8D1C4] hover:border-[#0B3B32] cursor-pointer whitespace-nowrap"
                  style={{ color: primary }}
                >
                  <span>عرض كل السنوات معاً</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => setShowAllGradeCards((prev: any) => !prev)}
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#E5E0D5] text-[#4A5568] hover:text-[#0F1E2E] cursor-pointer whitespace-nowrap"
                >
                  {showAllGradeCards ? 'إخفاء الصفوف الفارغة' : 'إظهار كل الصفوف'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {visibleGradeCards.map((gStat) => (
                <a
                  key={gStat.grade}
                  href={buildPortalUrl({
                    subject: hasRealSubjectTab ? effectiveTab.id : undefined,
                    teacher: selectedTeacher.id,
                    grade: gStat.grade,
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-4 sm:p-5 rounded-xl border-2 border-[#E5E0D5] hover:border-[#0B3B32] bg-[#FAF8F5] hover:bg-white text-right transition-all cursor-pointer flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <h3
                      className="font-display text-base font-bold truncate"
                      style={{ color: primary }}
                    >
                      {gStat.grade}
                    </h3>
                    <p className="text-xs text-[#64748B] mt-1 tabular-nums">
                      {gStat.total === 0
                        ? 'لا يوجد محتوى مضاف بعد'
                        : `${gStat.schCount} مواعيد · ${gStat.accCount + gStat.tabCount} خطط وتابات · ${gStat.sumCount} ملفات`}
                    </p>
                  </div>
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: `${accent}1A`, color: accent }}
                  >
                    <GraduationCap className="w-5 h-5" />
                  </div>
                </a>
              ))}
            </div>
          </div>
        ) : (
          /* Step B: Focused Single-Tab Workspace inside Dedicated Teacher Page (NO scattered dump) */
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 sm:p-6 space-y-6">
            <div className="flex flex-col gap-4 pb-4 border-b border-[#E5E0D5]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold" style={{ color: accent }}>
                    {selectedTeacher.name} · مادة {subjectLabel}
                  </p>
                  <h2 className="font-display text-xl sm:text-2xl font-bold" style={{ color: primary }}>
                    {resolvedGrade === 'الكل' ? 'جميع السنوات الدراسية' : resolvedGrade}
                  </h2>
                </div>
              </div>

              {/* Clean Segmented Tabs Bar (One active view at a time — zero vertical clutter) */}
              {visibleTabs.length > 0 && (
                <div className="flex items-center gap-1.5 p-1.5 bg-[#F3F0EA] rounded-xl overflow-x-auto max-w-full">
                  {visibleTabs.map((tabOpt) => {
                    const isActive = activeWorkspaceTabId === tabOpt.id;
                    return (
                      <button
                        key={tabOpt.id}
                        type="button"
                        onClick={() => {
                          setTeacherInnerView(tabOpt.id);
                          setOpenTabSummaryId(null);
                        }}
                        className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          isActive
                            ? 'bg-white shadow-xs'
                            : 'text-[#4A5568] hover:text-[#0F1E2E]'
                        }`}
                        style={isActive ? { color: primary } : undefined}
                      >
                        {tabOpt.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {visibleTabs.length === 0 ? (
              <div className="p-8 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl text-center text-xs text-[#64748B]">
                لا توجد تبويبات ظاهرة حالياً لهذا الصف. يمكن للمعلم تفعيل التابات من لوحة التحكم.
              </div>
            ) : null}

            {/* TAB 1: SCHEDULES ONLY */}
            {activeWorkspaceTabId === 'schedules' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className={iconBox.className} style={iconBox.style}>
                      <Calendar className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-display text-base font-bold" style={{ color: primary }}>
                        مواعيد الحصص الأسبوعية
                      </h3>
                      <p className="text-xs text-[#64748B]">
                        المواعيد الثابتة للمجموعات في {resolvedGrade === 'الكل' ? subjectLabel : resolvedGrade}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-bold text-[#0D6E52] tabular-nums">
                    {gradeSchedules.length} مواعيد
                  </span>
                </div>

                {gradeSchedules.length === 0 ? (
                  <p className="text-xs text-[#64748B] bg-[#FAF8F5] p-6 rounded-xl border border-[#E5E0D5] text-center">
                    لا توجد مواعيد مسجلة لهذه السنة حالياً.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {gradeSchedules.map((sch) => (
                      <div
                        key={sch.id}
                        className="p-4 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl flex items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <p className="font-display text-sm font-bold text-[#0F1E2E] truncate">
                            {sch.groupName || sch.title}
                          </p>
                          <p className="text-xs text-[#64748B]">
                            {sch.gradeLevel || 'جميع الصفوف'}
                            {sch.location ? ` · ${sch.location}` : ''}
                          </p>
                          {sch.notes && (
                            <p className="text-[11px] text-[#8A641E]">{sch.notes}</p>
                          )}
                        </div>
                        <div className="text-left font-mono text-xs font-bold text-[#0D6E52] tabular-nums shrink-0 bg-white border border-[#E5E0D5] px-3 py-2 rounded-lg">
                          <div>{sch.dayOfWeek}</div>
                          <div className="mt-0.5 text-[#0F1E2E]">{sch.timeSlot}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: MONTHS & ORGANIZED CONTENT */}
            {activeWorkspaceTabId === 'months' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className={iconBox.className} style={iconBox.style}>
                      <Layers className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-display text-base font-bold" style={{ color: primary }}>
                        خطة ومحتوى الشهور
                      </h3>
                      <p className="text-xs text-[#64748B]">
                        اختر الشهر لعرض حصصه وما تم إنجازه وملخصاته وامتحاناته في مكان واحد مرتب
                      </p>
                    </div>
                  </div>
                </div>

                {sortedMonths.length === 0 ? (
                  <div className="p-8 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl text-center space-y-2">
                    <p className="text-sm font-semibold text-[#0F1E2E]">
                      لم يتم تسجيل شهور أو خطط منهج لهذا الصف بعد.
                    </p>
                    <p className="text-xs text-[#64748B]">
                      يمكن للمعلم إضافة شهور المنهج (مثل شهر أكتوبر ونوفمبر) من «تابات وشهور صفحتي» في بوابة المعلم.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Month Selector Bar */}
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {sortedMonths.map((monthName) => {
                        const isSel = selectedMonth === monthName;
                        const labelText = monthName === 'عام' ? 'خطة عامة' : `شهر ${monthName}`;
                        return (
                          <button
                            key={monthName}
                            type="button"
                            onClick={() => {
                              setActiveTeacherMonth(monthName);
                              setOpenTabSummaryId(null);
                            }}
                            className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              isSel
                                ? 'text-white border-transparent'
                                : 'bg-[#FAF8F5] text-[#334155] border-[#D8D1C4] hover:border-[#0B3B32]'
                            }`}
                            style={isSel ? { backgroundColor: primary } : undefined}
                          >
                            {labelText}
                          </button>
                        );
                      })}
                    </div>

                    {/* Active Month Focused Workspace */}
                    <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-2xl p-4 sm:p-5 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E0D5]">
                        <h4 className="font-display text-lg font-bold" style={{ color: primary }}>
                          {selectedMonth === 'عام' ? 'الخطة والمحتوى العام' : `محتوى شهر ${selectedMonth}`}
                        </h4>
                        <span className="text-xs font-semibold text-[#64748B] tabular-nums">
                          {selectedMonthCompleted.length +
                            selectedMonthCustomHubs.reduce((acc, h) => acc + h.completedTopics.length, 0)}{' '}
                          منتهي ·{' '}
                          {selectedMonthSummaries.length} ملخصات
                        </span>
                      </div>

                      {/* A. Custom Month Cards created by Teacher */}
                      {selectedMonthCustomHubs.map((hub) => (
                        <div
                          key={hub.id}
                          className="bg-white border border-[#E5E0D5] rounded-xl p-4 sm:p-5 space-y-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <h5 className="font-display text-base font-bold" style={{ color: primary }}>
                                {hub.title}
                              </h5>
                              {hub.description && (
                                <p className="text-xs sm:text-sm text-[#4A5568] mt-1 leading-relaxed whitespace-pre-line">
                                  {hub.description}
                                </p>
                              )}
                            </div>
                            {hub.resourceUrl && (
                              <a
                                href={hub.resourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white rounded-lg shrink-0"
                                style={{ backgroundColor: primary }}
                              >
                                <span>{hub.resourceLabel || 'فتح ملف الشهر'}</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>

                          {(hub.completedTopics.length > 0 || hub.upcomingTopics.length > 0) && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {hub.completedTopics.length > 0 && (
                                <div className="p-3.5 bg-[#ECFDF5]/60 border border-[#A7F3D0] rounded-xl space-y-2">
                                  <p className="text-xs font-bold text-[#0D6E52]">
                                    ما تم شرحه (خلصنا إيه)
                                  </p>
                                  <ul className="space-y-1.5 text-xs text-[#1E293B]">
                                    {hub.completedTopics.map((topic: any, idx: any) => (
                                      <li key={idx} className="flex items-start gap-2">
                                        <CheckCircle2 className="w-3.5 h-3.5 text-[#0D6E52] shrink-0 mt-0.5" />
                                        <span>{topic}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {hub.upcomingTopics.length > 0 && (
                                <div className="p-3.5 bg-[#FDF9EE] border border-[#E5C97B] rounded-xl space-y-2">
                                  <p className="text-xs font-bold text-[#8A641E]">
                                    المتبقي والقادم في الشهر (فاضل إيه)
                                  </p>
                                  <ul className="space-y-1.5 text-xs text-[#1E293B]">
                                    {hub.upcomingTopics.map((topic: any, idx: any) => (
                                      <li key={idx} className="flex items-start gap-2">
                                        <span className="font-mono font-bold text-[#8A641E] shrink-0">
                                          {idx + 1}.
                                        </span>
                                        <span>{topic}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}

                      {/* B. Accomplishments mapped to this month */}
                      {selectedMonthAccomplishments.length > 0 && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                          <div className="bg-white border border-[#E5E0D5] rounded-xl p-4 space-y-3">
                            <div className="flex items-center justify-between text-xs font-bold text-[#0D6E52] pb-2 border-b border-[#E5E0D5]">
                              <span>ما تم إنجازه (خلصنا إيه)</span>
                              <span className="font-mono tabular-nums">{selectedMonthCompleted.length}</span>
                            </div>
                            {selectedMonthCompleted.length === 0 ? (
                              <p className="text-xs text-[#64748B]">
                                لم تُسجل وحدات مكتملة لهذا الشهر بعد.
                              </p>
                            ) : (
                              <div className="space-y-2.5">
                                {selectedMonthCompleted.map((acc) => (
                                  <div
                                    key={acc.id}
                                    className="p-3 bg-[#ECFDF5]/60 border border-[#A7F3D0] rounded-lg space-y-1"
                                  >
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                      <span className="font-bold text-[#0F1E2E]">{acc.title}</span>
                                      <span className="font-mono font-bold text-[#0D6E52] tabular-nums">
                                        ١٠٠٪
                                      </span>
                                    </div>
                                    {acc.description && (
                                      <p className="text-xs text-[#334155] leading-relaxed">
                                        {acc.description}
                                      </p>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="bg-white border border-[#E5E0D5] rounded-xl p-4 space-y-3">
                            <div className="flex items-center justify-between text-xs font-bold text-[#8A641E] pb-2 border-b border-[#E5E0D5]">
                              <span>المتبقي والقادم (فاضل إيه)</span>
                              <span className="font-mono tabular-nums">{selectedMonthRemaining.length}</span>
                            </div>
                            {selectedMonthRemaining.length === 0 ? (
                              <p className="text-xs text-[#64748B]">
                                لا توجد وحدات متبقية مسجلة في هذا الشهر.
                              </p>
                            ) : (
                              <div className="space-y-2.5">
                                {selectedMonthRemaining.map((acc) => (
                                  <div
                                    key={acc.id}
                                    className="p-3 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1.5"
                                  >
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                      <span className="font-bold text-[#0F1E2E]">{acc.title}</span>
                                      <span className="font-mono font-bold text-[#8A641E] tabular-nums">
                                        {acc.progressPercent}%
                                      </span>
                                    </div>
                                    {acc.description && (
                                      <p className="text-xs text-[#4A5568] leading-relaxed">
                                        {acc.description}
                                      </p>
                                    )}
                                    <div className="h-1.5 bg-[#E5E0D5] rounded-full overflow-hidden">
                                      <div
                                        className="h-full rounded-full"
                                        style={{
                                          backgroundColor: accent,
                                          width: `${Math.min(100, Math.max(0, acc.progressPercent))}%`,
                                        }}
                                      />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* C. Monthly Files & Summaries */}
                      {selectedMonthSummaries.length > 0 && (
                        <div className="space-y-2.5">
                          <h5 className="text-xs font-bold" style={{ color: primary }}>
                            ملفات وملخصات {selectedMonth === 'عام' ? 'عامة' : `شهر ${selectedMonth}`} ({selectedMonthSummaries.length})
                          </h5>
                          {selectedMonthSummaries.map((sum) => {
                            const isOpen = openTabSummaryId === sum.id;
                            return (
                              <div
                                key={sum.id}
                                className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden"
                              >
                                <button
                                  type="button"
                                  onClick={() => setOpenTabSummaryId(isOpen ? null : sum.id)}
                                  className="w-full p-3.5 text-right flex items-center justify-between gap-3 cursor-pointer hover:bg-[#FAF8F5] transition-colors"
                                >
                                  <div>
                                    <p className="text-[11px] font-medium text-[#64748B]">
                                      {sum.gradeLevel || 'جميع الصفوف'}
                                      {sum.dateLabel ? ` · ${sum.dateLabel}` : ''}
                                    </p>
                                    <h6 className="font-display text-sm font-bold mt-0.5" style={{ color: primary }}>
                                      {sum.title}
                                    </h6>
                                  </div>
                                  <span
                                    className="text-xs font-semibold flex items-center gap-1 shrink-0"
                                    style={{ color: accent }}
                                  >
                                    <span>{isOpen ? 'إخفاء' : 'فتح الملخص'}</span>
                                    {isOpen ? (
                                      <ChevronUp className="w-4 h-4" />
                                    ) : (
                                      <ChevronDown className="w-4 h-4" />
                                    )}
                                  </span>
                                </button>
                                {isOpen && (
                                  <div className="px-4 pb-4 pt-2 border-t border-[#E5E0D5] space-y-3">
                                    <p className="text-xs sm:text-sm text-[#1E293B] leading-relaxed whitespace-pre-line">
                                      {sum.summaryText}
                                    </p>
                                    {sum.keyPoints && sum.keyPoints.length > 0 && (
                                      <div className="p-3 rounded-lg bg-[#ECFDF5] text-xs text-[#0D6E52] space-y-1">
                                        <span className="font-bold block">أهم النقاط والقوانين:</span>
                                        <ul className="list-disc list-inside space-y-0.5">
                                          {sum.keyPoints.map((kp: any, i: any) => (
                                            <li key={i}>{kp}</li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}
                                    {sum.resourceUrl && (
                                      <a
                                        href={sum.resourceUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 text-xs font-bold underline"
                                        style={{ color: primary }}
                                      >
                                        <span>تحميل / فتح الملف المرفق</span>
                                      </a>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* D. Monthly Exam Alerts */}
                      {selectedMonthExams.length > 0 && (
                        <div className="space-y-2.5">
                          {selectedMonthExams.map((ann) => (
                            <div
                              key={ann.id}
                              className="p-4 rounded-xl bg-[#FDF9EE] border border-[#E5C97B] space-y-1"
                            >
                              <p className="text-xs font-semibold text-[#8A641E]">
                                امتحان شهر {selectedMonth} · {ann.gradeLevel || 'عام'}
                              </p>
                              <h5 className="font-display text-sm font-bold" style={{ color: primary }}>
                                {ann.title}
                              </h5>
                              <p className="text-xs text-[#4A5568] whitespace-pre-line">
                                {ann.body}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {hasRealSubjectTab && effectiveTab.studyPlanText && (
                  <div className="pt-2 space-y-2">
                    <p className="text-xs font-bold" style={{ color: primary }}>
                      الخطوط العريضة للمنهج عند المعلم:
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {effectiveTab.studyPlanText
                        .split('\n')
                        .map((line) => line.trim())
                        .filter(Boolean)
                        .map((line, i) => (
                          <div
                            key={i}
                            className="flex items-start gap-2.5 bg-[#FAF8F5] p-3 rounded-lg border border-[#E5E0D5] text-xs text-[#1E293B]"
                          >
                            <span
                              className="font-mono text-xs font-bold tabular-nums shrink-0"
                              style={{ color: accent }}
                            >
                              {String(i + 1).padStart(2, '0')}
                            </span>
                            <span className="leading-relaxed">{line}</span>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: ALL FILES & SUMMARIES LIBRARY */}
            {activeWorkspaceTabId === 'summaries' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className={iconBox.className} style={iconBox.style}>
                      <BookOpen className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-display text-base font-bold" style={{ color: primary }}>
                        كل الملفات والملازم والملخصات
                      </h3>
                      <p className="text-xs text-[#64748B]">
                        مكتبة سريعة لكل مذكرات وملخصات {selectedTeacher.name}
                      </p>
                    </div>
                  </div>

                  {sortedMonths.length > 0 && (
                    <select
                      value={summaryMonthFilter}
                      onChange={(e) => setSummaryMonthFilter(e.target.value)}
                      className="px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-semibold"
                    >
                      <option value="الكل">جميع الشهور ({gradeSummaries.length})</option>
                      {sortedMonths.map((m) => (
                        <option key={m} value={m}>
                          {m === 'عام' ? 'عام' : `شهر ${m}`}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {filteredLibrarySummaries.length === 0 ? (
                  <p className="text-xs text-[#64748B] bg-[#FAF8F5] p-6 rounded-xl border border-[#E5E0D5] text-center">
                    لم تُضف ملخصات أو ملفات لهذا الاختيار بعد.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {filteredLibrarySummaries.map((sum) => {
                      const isOpen = openTabSummaryId === sum.id;
                      const sumMonthName = resolveArabicMonthLabel(sum.monthLabel, sum.dateLabel);
                      return (
                        <div
                          key={sum.id}
                          className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() => setOpenTabSummaryId(isOpen ? null : sum.id)}
                            className="w-full p-4 text-right flex items-center justify-between gap-3 cursor-pointer hover:bg-[#F3F0EA]/70 transition-colors"
                          >
                            <div>
                              <p className="text-[11px] font-medium text-[#64748B]">
                                {sum.gradeLevel || 'جميع الصفوف'}
                                {sumMonthName !== 'عام' ? ` · شهر ${sumMonthName}` : ''}
                                {sum.dateLabel ? ` · ${sum.dateLabel}` : ''}
                              </p>
                              <h4
                                className="font-display text-sm font-bold mt-0.5"
                                style={{ color: primary }}
                              >
                                {sum.title}
                              </h4>
                            </div>
                            <span
                              className="text-xs font-semibold flex items-center gap-1 shrink-0"
                              style={{ color: accent }}
                            >
                              <span>{isOpen ? 'إخفاء' : 'فتح الملخص'}</span>
                              {isOpen ? (
                                <ChevronUp className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </span>
                          </button>
                          {isOpen && (
                            <div className="px-4 pb-4 pt-2 border-t border-[#E5E0D5] bg-white space-y-3">
                              <p className="text-xs sm:text-sm text-[#1E293B] leading-relaxed whitespace-pre-line">
                                {sum.summaryText}
                              </p>
                              {sum.keyPoints && sum.keyPoints.length > 0 && (
                                <div className="p-3 rounded-lg bg-[#ECFDF5] text-xs text-[#0D6E52] space-y-1">
                                  <span className="font-bold block">أهم النقاط والقوانين:</span>
                                  <ul className="list-disc list-inside space-y-0.5">
                                    {sum.keyPoints.map((kp: any, i: any) => (
                                      <li key={i}>{kp}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {sum.resourceUrl && (
                                <a
                                  href={sum.resourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 text-xs font-bold underline"
                                  style={{ color: primary }}
                                >
                                  <span>تحميل / فتح الملف المرفق</span>
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: COMPREHENSIVE EXAMS & HONORS */}
            {activeWorkspaceTabId === 'exams_honors' && (
              <div className="space-y-6">
                {/* Comprehensive Exams Section */}
                {v.subjectTabsExams && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <ClipboardCheck className="w-4 h-4 text-[#8A641E]" />
                      <h3 className="font-display text-base font-bold" style={{ color: primary }}>
                        الامتحانات الشاملة
                      </h3>
                    </div>

                    {hasRealSubjectTab &&
                      effectiveTab.showExamNotice &&
                      (effectiveTab.examNoticeTitle || effectiveTab.examNoticeText) && (
                        <div className="p-4 sm:p-5 rounded-xl bg-[#FDF9EE] border border-[#E5C97B] flex items-start gap-3">
                          <div className="w-10 h-10 rounded-lg bg-[#9E7221]/15 text-[#8A641E] flex items-center justify-center shrink-0">
                            <ClipboardCheck className="w-5 h-5" />
                          </div>
                          <div>
                            <p className="text-xs font-semibold text-[#8A641E]">
                              الامتحان الشامل · {subjectLabel}
                            </p>
                            <h4
                              className="font-display text-base font-bold mt-0.5"
                              style={{ color: primary }}
                            >
                              {effectiveTab.examNoticeTitle || `امتحان شامل — ${subjectLabel}`}
                            </h4>
                            {effectiveTab.examNoticeText && (
                              <p className="text-xs sm:text-sm text-[#4A5568] mt-1 leading-relaxed whitespace-pre-line">
                                {effectiveTab.examNoticeText}
                              </p>
                            )}
                          </div>
                        </div>
                      )}

                    {gradeExams.map((ann) => (
                      <div
                        key={ann.id}
                        className="p-4 rounded-xl bg-[#FDF9EE] border border-[#E5C97B] space-y-1"
                      >
                        <p className="text-xs font-semibold text-[#8A641E]">
                          {ann.gradeLevel || 'عام'} ·{' '}
                          <span className="font-mono tabular-nums">{ann.dateLabel}</span>
                        </p>
                        <h4 className="font-display text-base font-bold" style={{ color: primary }}>
                          {ann.title}
                        </h4>
                        <p className="text-xs sm:text-sm text-[#4A5568] whitespace-pre-line">
                          {ann.body}
                        </p>
                      </div>
                    ))}

                    {!(hasRealSubjectTab && effectiveTab.showExamNotice) &&
                      gradeExams.length === 0 && (
                        <p className="text-xs text-[#64748B] bg-[#FAF8F5] p-4 rounded-xl border border-[#E5E0D5]">
                          لا توجد امتحانات شاملة معلنة لهذه السنة الدراسية حالياً.
                        </p>
                      )}
                  </div>
                )}

                {/* Honors Roll Inside Grade */}
                {v.subjectTabsHonors && (
                  <div className="border-t border-[#E5E0D5] pt-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Crown className="w-4 h-4 text-[#B8860B]" />
                        <h3 className="font-display text-base font-bold" style={{ color: primary }}>
                          أوائل {selectedTeacher.name} في{' '}
                          {resolvedGrade === 'الكل' ? subjectLabel : resolvedGrade}
                        </h3>
                      </div>
                      <span className="font-mono text-xs font-bold text-[#0D6E52] tabular-nums">
                        {gradeHonors.length} متفوق
                      </span>
                    </div>

                    {gradeHonors.length === 0 ? (
                      <p className="text-xs text-[#64748B] bg-[#FAF8F5] p-4 rounded-xl border border-[#E5E0D5]">
                        لم تُضف أسماء أوائل لهذه السنة بعد.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {gradeHonors.map((h) => (
                          <div
                            key={h.id}
                            className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {renderHonorTierEmblem(h.tier)}
                              <div className="min-w-0">
                                <p
                                  className="font-display text-sm font-bold truncate"
                                  style={{ color: primary }}
                                >
                                  {h.honoreeName}
                                </p>
                                <p className="text-[11px] text-[#64748B] truncate">
                                  {h.gradeLevel} · {h.title}
                                </p>
                              </div>
                            </div>
                            {typeof h.scorePercent === 'number' && (
                              <span className="font-mono text-sm font-bold text-[#0D6E52] tabular-nums shrink-0">
                                {h.scorePercent}%
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB 5+: CUSTOM TEACHER TABS */}
            {activeCustomTabObj && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold" style={{ color: accent }}>
                      تبويب مخصص · {activeCustomTabObj.gradeLevel}
                      {activeCustomTabObj.monthLabel ? ` · شهر ${activeCustomTabObj.monthLabel}` : ''}
                    </p>
                    <h3 className="font-display text-xl font-bold mt-0.5" style={{ color: primary }}>
                      {activeCustomTabObj.title}
                    </h3>
                  </div>
                  {activeCustomTabObj.resourceUrl && (
                    <a
                      href={activeCustomTabObj.resourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white rounded-lg shrink-0"
                      style={{ backgroundColor: primary }}
                    >
                      <span>{activeCustomTabObj.resourceLabel || 'فتح الملف / الرابط'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>

                {activeCustomTabObj.description && (
                  <p className="text-sm text-[#334155] leading-relaxed whitespace-pre-line bg-[#FAF8F5] p-4 rounded-xl border border-[#E5E0D5]">
                    {activeCustomTabObj.description}
                  </p>
                )}

                {(activeCustomTabObj.completedTopics.length > 0 ||
                  activeCustomTabObj.upcomingTopics.length > 0) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 bg-[#ECFDF5]/60 border border-[#A7F3D0] rounded-xl space-y-2.5">
                      <p className="text-xs font-bold text-[#0D6E52]">
                        ما تم إنجازه (خلصنا إيه)
                      </p>
                      {activeCustomTabObj.completedTopics.length === 0 ? (
                        <p className="text-xs text-[#64748B]">لم تُضف بنود مكتملة هنا بعد.</p>
                      ) : (
                        <ul className="space-y-2 text-xs text-[#1E293B]">
                          {activeCustomTabObj.completedTopics.map((topic: any, idx: any) => (
                            <li key={idx} className="flex items-start gap-2">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#0D6E52] shrink-0 mt-0.5" />
                              <span>{topic}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="p-4 bg-[#FDF9EE] border border-[#E5C97B] rounded-xl space-y-2.5">
                      <p className="text-xs font-bold text-[#8A641E]">
                        القادم والمطلوب (فاضل إيه)
                      </p>
                      {activeCustomTabObj.upcomingTopics.length === 0 ? (
                        <p className="text-xs text-[#64748B]">لا توجد بنود قادمة مسجلة هنا.</p>
                      ) : (
                        <ul className="space-y-2 text-xs text-[#1E293B]">
                          {activeCustomTabObj.upcomingTopics.map((topic: any, idx: any) => (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="font-mono font-bold text-[#8A641E] shrink-0">
                                {idx + 1}.
                              </span>
                              <span>{topic}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}

                {activeCustomTabObj.monthLabel && (
                  <div className="space-y-2.5 pt-2 border-t border-[#E5E0D5]">
                    <h4 className="text-xs font-bold" style={{ color: primary }}>
                      ملخصات مرتبطة بشهر {activeCustomTabObj.monthLabel}
                    </h4>
                    {gradeSummaries.filter(
                      (s) =>
                        resolveArabicMonthLabel(s.monthLabel, s.dateLabel) ===
                        activeCustomTabObj.monthLabel
                    ).length === 0 ? (
                      <p className="text-xs text-[#64748B]">
                        لا توجد ملخصات مضافة لهذا الشهر حتى الآن.
                      </p>
                    ) : (
                      gradeSummaries
                        .filter(
                          (s) =>
                            resolveArabicMonthLabel(s.monthLabel, s.dateLabel) ===
                            activeCustomTabObj.monthLabel
                        )
                        .map((sum) => (
                          <div
                            key={sum.id}
                            className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl flex items-center justify-between gap-3"
                          >
                            <div>
                              <p className="font-display text-sm font-bold text-[#0F1E2E]">
                                {sum.title}
                              </p>
                              <p className="text-xs text-[#64748B] line-clamp-1 mt-0.5">
                                {sum.summaryText}
                              </p>
                            </div>
                            {sum.resourceUrl && (
                              <a
                                href={sum.resourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs font-bold underline shrink-0"
                                style={{ color: primary }}
                              >
                                فتح الملف
                              </a>
                            )}
                          </div>
                        ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    );
                      }
