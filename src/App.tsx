import React, { useEffect, useMemo, useState } from 'react';
import { getRedirectResult, onAuthStateChanged, type User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { GraduationCap, LogIn } from 'lucide-react';
import { auth, db } from './firebase';
import {
  DEFAULT_SITE_APPEARANCE,
  DEFAULT_SUBJECT_TABS,
  DEFAULT_TEACHER_PROFILES,
  resolvePortalAppearance,
  type Accomplishment,
  type Announcement,
  type ClassSession,
  type EnrollmentCard,
  type Honor,
  type LessonSummary,
  type ScheduleItem,
  type SiteAppearance,
  type Student,
  type StudentRecord,
  type SubjectTab,
  type SurveyForm,
  type TeacherPageTab,
  type TeacherProfile,
} from './types';
import { CenterStoreProvider, useCenterStore } from './context/CenterStoreContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StudentPortal } from './components/StudentPortal';
import { DeleteGuardHost } from './components/ConfirmDeleteDialog';
import { TeacherDashboard } from './components/TeacherDashboard';
import { PublicSurveyView } from './components/PublicSurveyView';
import { PublicReferralView } from './components/ReferralsFeature';
import { ParentLiveReportView } from './components/center/ParentLiveReportView';
import { FamilyReportView } from './components/center/FamilyReportView';
import { StudentDigitalScorecard } from './components/center/StudentDigitalScorecard';
import {
  adaptEnrollmentCardToScorecard,
  adaptFirestoreStudentToScorecard,
} from './utils/firestoreScorecardAdapter';
import { buildPortalUrl, readPortalQueryParams } from './utils/portalUrls';
import {
  findMonthlyReportStateRecord,
  getActiveMonthYearForStudent,
  parseCardMonthlyReportPayload,
  parseMonthlyReportTeacherState,
} from './utils/monthlyParentReport';
import { resolveMonthNumberFromLabel } from './utils/monthlyReportAutomation';

type AppRoute = 'home' | 'teacher_portal';

const UnifiedNewAcademyApp: React.FC = () => {
  const { state, activeScorecardTarget, closeScorecard } = useCenterStore();

  const initialQuery = useMemo(() => readPortalQueryParams(), []);

  const [route, setRoute] = useState<AppRoute>(initialQuery.page);
  const [portalHomeSignal, setPortalHomeSignal] = useState(0);
  const [activeSurveyFormId, setActiveSurveyFormId] = useState<string | null>(initialQuery.form);
  const [referralCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const code = new URLSearchParams(window.location.search).get('ref');
    return code && code.trim() ? code.trim() : null;
  });

  // Firebase Auth state for TeacherDashboard & Firestore scorecard new-tab mode
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [redirectAuthError, setRedirectAuthError] = useState<unknown>(null);

  // Public Firestore Portal State (with authentic New Academy defaults)
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [accomplishments, setAccomplishments] = useState<Accomplishment[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [summaries, setSummaries] = useState<LessonSummary[]>([]);
  const [honors, setHonors] = useState<Honor[]>([]);
  const [teacherProfiles, setTeacherProfiles] = useState<TeacherProfile[]>(DEFAULT_TEACHER_PROFILES);
  const [subjectTabs, setSubjectTabs] = useState<SubjectTab[]>(DEFAULT_SUBJECT_TABS);
  const [teacherPageTabs, setTeacherPageTabs] = useState<TeacherPageTab[]>([]);
  const [portalForms, setPortalForms] = useState<SurveyForm[]>([]);
  const [appearance, setAppearance] = useState<SiteAppearance>(DEFAULT_SITE_APPEARANCE);
  const [portalLoading, setPortalLoading] = useState(true);

  // Direct standalone scorecard state when opened in a new tab with ?scorecard=...&source=card|firestore
  const [cardScorecardData, setCardScorecardData] = useState<EnrollmentCard | null>(null);
  const [fsScorecardStudent, setFsScorecardStudent] = useState<Student | null>(null);
  const [fsScorecardSessions, setFsScorecardSessions] = useState<ClassSession[]>([]);
  const [fsScorecardRecords, setFsScorecardRecords] = useState<StudentRecord[]>([]);
  const [fsScorecardLoading, setFsScorecardLoading] = useState(
    Boolean(initialQuery.scorecard && initialQuery.source !== 'center')
  );

  useEffect(() => {
    void getRedirectResult(auth).catch((err) => {
      setRedirectAuthError(err);
    });
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    const handlePopState = () => {
      const next = readPortalQueryParams();
      setRoute(next.page);
      setActiveSurveyFormId(next.form);
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      unsub();
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const navigateRoute = (nextRoute: AppRoute) => {
    setRoute(nextRoute);
    if (typeof window !== 'undefined') {
      const targetUrl =
        nextRoute === 'teacher_portal'
          ? buildPortalUrl({ page: 'teacher_portal' })
          : buildPortalUrl({});
      window.history.pushState({}, '', targetUrl);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    const unsubs: (() => void)[] = [];
    let resolvedCount = 0;
    const markLoaded = () => {
      resolvedCount += 1;
      if (resolvedCount >= 3) setPortalLoading(false);
    };

    try {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'schedules'), where('isActive', '==', true), limit(80)),
          (snap) => {
            setSchedules(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ScheduleItem, 'id'>) }))
            );
            markLoaded();
          },
          () => markLoaded()
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'accomplishments'), where('isPublished', '==', true), limit(60)),
          (snap) => {
            setAccomplishments(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Accomplishment, 'id'>) }))
            );
          },
          () => {}
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'announcements'), where('isPublished', '==', true), limit(60)),
          (snap) => {
            setAnnouncements(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Announcement, 'id'>) }))
            );
            markLoaded();
          },
          () => markLoaded()
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'summaries'), where('isPublished', '==', true), limit(80)),
          (snap) => {
            setSummaries(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LessonSummary, 'id'>) }))
            );
          },
          () => {}
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'honors'), where('isPublished', '==', true), limit(60)),
          (snap) => {
            setHonors(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Honor, 'id'>) }))
            );
            markLoaded();
          },
          () => markLoaded()
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'teacher_profiles'), where('isVisible', '==', true), limit(40)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<TeacherProfile, 'id'>) }))
              .sort((a, b) => (a.displayOrder ?? 99) - (b.displayOrder ?? 99));
            if (list.length > 0) setTeacherProfiles(list);
          },
          () => {}
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'subject_tabs'), limit(40)),
          (snap) => {
            const list = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<SubjectTab, 'id'>) }))
              .sort((a, b) => (a.displayOrder ?? 99) - (b.displayOrder ?? 99));
            if (list.length > 0) setSubjectTabs(list);
          },
          () => {}
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'teacher_page_tabs'), where('isVisible', '==', true), limit(120)),
          (snap) => {
            setTeacherPageTabs(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TeacherPageTab, 'id'>) }))
            );
          },
          () => {}
        )
      );

      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'forms'),
            where('isActive', '==', true),
            where('showInPortal', '==', true),
            limit(30)
          ),
          (snap) => {
            setPortalForms(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SurveyForm, 'id'>) }))
            );
          },
          () => {}
        )
      );

      unsubs.push(
        onSnapshot(
          doc(db, 'site_settings', 'portal_appearance'),
          (snap) => {
            if (snap.exists()) {
              setAppearance(resolvePortalAppearance(snap.data() as Partial<SiteAppearance>));
            }
          },
          () => {}
        )
      );
    } catch {
      setPortalLoading(false);
    }

    const fallbackTimer = setTimeout(() => setPortalLoading(false), 1800);
    return () => {
      clearTimeout(fallbackTimer);
      unsubs.forEach((u) => u());
    };
  }, []);

  // Load Firestore / Enrollment Card standalone scorecard when opened in a new tab
  useEffect(() => {
    const scId = initialQuery.scorecard;
    const scSource = initialQuery.source;
    if (!scId || scSource === 'center') {
      setFsScorecardLoading(false);
      return;
    }

    const unsubs: (() => void)[] = [];

    if (scSource === 'card') {
      setFsScorecardLoading(true);
      unsubs.push(
        onSnapshot(
          doc(db, 'enrollment_cards', scId),
          (snap) => {
            if (snap.exists()) {
              setCardScorecardData({
                id: snap.id,
                ...(snap.data() as Omit<EnrollmentCard, 'id'>),
              });
            }
            setFsScorecardLoading(false);
          },
          () => setFsScorecardLoading(false)
        )
      );
      return () => unsubs.forEach((u) => u());
    }

    if (scSource === 'firestore') {
      if (!authReady) return;
      if (!user) {
        setFsScorecardLoading(false);
        return;
      }
      setFsScorecardLoading(true);
      unsubs.push(
        onSnapshot(
          doc(db, 'students', scId),
          (snap) => {
            if (snap.exists()) {
              setFsScorecardStudent({
                id: snap.id,
                ...(snap.data() as Omit<Student, 'id'>),
              });
            }
            setFsScorecardLoading(false);
          },
          () => setFsScorecardLoading(false)
        )
      );
      unsubs.push(
        onSnapshot(
          initialQuery.teacher
            ? query(
                collection(db, 'class_sessions'),
                where('teacherId', '==', initialQuery.teacher),
                limit(120)
              )
            : query(collection(db, 'class_sessions'), limit(120)),
          (snap) => {
            setFsScorecardSessions(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ClassSession, 'id'>) }))
            );
          },
          () => {}
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'student_records'), where('studentId', '==', scId), limit(80)),
          (snap) => {
            setFsScorecardRecords(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudentRecord, 'id'>) }))
            );
          },
          () => {}
        )
      );
      return () => unsubs.forEach((u) => u());
    }
  }, [initialQuery.scorecard, initialQuery.source, initialQuery.teacher, authReady, user]);

  const handleOpenSurvey = (formId: string) => {
    setActiveSurveyFormId(formId);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('form', formId);
      window.history.pushState({}, '', url.toString());
    }
  };

  const handleCloseSurvey = () => {
    setActiveSurveyFormId(null);
    if (typeof window !== 'undefined') {
      window.location.href = buildPortalUrl({});
    }
  };

  const primary = appearance.primaryColor || DEFAULT_SITE_APPEARANCE.primaryColor;
  const canvasColor = appearance.canvasColor || DEFAULT_SITE_APPEARANCE.canvasColor;

  // Parent report link: render inside the platform as an overlay so the visitor stays on
  // the site and can close it to browse normally (no detached page).
  const parentOverlayToken = initialQuery.parent || null;
  const closeParentOverlay = () => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.delete('parent');
    window.location.href = url.toString();
  };

  if (referralCode) {
    return <PublicReferralView code={referralCode} />;
  }

  if (activeSurveyFormId) {
    const matchedForm = portalForms.find((f) => f.id === activeSurveyFormId) || null;
    return (
      <div dir="rtl" className="min-h-screen" style={{ backgroundColor: canvasColor }}>
        <PublicSurveyView
          formId={activeSurveyFormId}
          initialForm={matchedForm}
          onBackToPortal={handleCloseSurvey}
        />
      </div>
    );
  }

  // Standalone new-tab Digital Scorecard (?scorecard=...&source=card|firestore)
  if (initialQuery.scorecard && initialQuery.source === 'card') {
    if (fsScorecardLoading && !cardScorecardData) {
      return (
        <div
          dir="rtl"
          className="min-h-screen flex items-center justify-center p-6 text-sm text-[#64748B]"
          style={{ backgroundColor: canvasColor }}
        >
          جاري تحميل بطاقة الأداء الرقمية...
        </div>
      );
    }
    if (cardScorecardData) {
      const adapted = adaptEnrollmentCardToScorecard(
        {
          cardId: cardScorecardData.id,
          studentName: cardScorecardData.displayLabel || 'الطالب',
          studentCode: cardScorecardData.studentCode,
          parentName: 'ولي الأمر',
          gradeLevel: cardScorecardData.gradeLevel,
          subjectName: cardScorecardData.subjectName,
          teacherId: cardScorecardData.teacherId,
          teacherName: cardScorecardData.teacherName,
          academicStatus: cardScorecardData.academicStatus,
          overallLevelPercent: cardScorecardData.overallLevelPercent,
          attendancePercent: cardScorecardData.attendancePercent,
          attendedCount: cardScorecardData.attendedCount,
          totalSessions: cardScorecardData.totalSessions,
          homeworkPercent: cardScorecardData.homeworkPercent,
          examAvgPercent: cardScorecardData.examAvgPercent,
          latestExamTitle: cardScorecardData.latestExamTitle,
          latestExamPercent: cardScorecardData.latestExamPercent,
          latestExamDate: cardScorecardData.latestExamDate,
          teacherFeedbackNote: cardScorecardData.teacherFeedbackNote,
          monthlyDue: cardScorecardData.monthlyDue,
          monthlyPaid: cardScorecardData.monthlyPaid,
          tuitionStatus: cardScorecardData.tuitionStatus,
          dayOneAttendance: cardScorecardData.dayOneAttendance,
          dayOneEngagement: cardScorecardData.dayOneEngagement,
          dayOneFocusTopic: cardScorecardData.dayOneFocusTopic,
          dayOneWelcomeNote: cardScorecardData.dayOneWelcomeNote,
          dayOneRecordedDate: cardScorecardData.dayOneRecordedDate,
        },
        teacherProfiles
      );
      const cardPayload = parseCardMonthlyReportPayload(cardScorecardData.monthlyReportJson);
      return (
        <div dir="rtl" className="min-h-screen" style={{ backgroundColor: canvasColor }}>
          <StudentDigitalScorecard
            student={adapted.student}
            teacher={adapted.teacher}
            sessions={adapted.sessions}
            term={adapted.term}
            monthLabel={initialQuery.month || adapted.monthLabel}
            approvedNarrative={
              cardPayload
                ? {
                    approved: cardPayload.narrativeApproved,
                    strengths: cardPayload.strengths,
                    weaknesses: cardPayload.weaknesses,
                    recommendation: cardPayload.recommendation,
                    isLocked: cardPayload.isLocked,
                  }
                : null
            }
            onClose={() => {
              window.location.href = buildPortalUrl({});
            }}
            closeLabel="الانتقال إلى الرئيسية"
          />
        </div>
      );
    }
  }

  if (initialQuery.scorecard && initialQuery.source === 'firestore') {
    if (fsScorecardLoading || !authReady) {
      return (
        <div
          dir="rtl"
          className="min-h-screen flex items-center justify-center p-6 text-sm text-[#64748B]"
          style={{ backgroundColor: canvasColor }}
        >
          جاري تحميل التقرير الرقمي للطالب...
        </div>
      );
    }
    if (!user) {
      return (
        <div
          dir="rtl"
          className="min-h-screen flex items-center justify-center p-6"
          style={{ backgroundColor: canvasColor }}
        >
          <div className="bg-white border border-[#E5E0D5] rounded-2xl max-w-md w-full p-8 text-center space-y-4">
            <h2 className="font-display text-xl font-bold text-[#0F1E2E]">
              يرجى تسجيل الدخول لعرض التقرير الكامل للطالب
            </h2>
            <p className="text-xs text-[#64748B]">
              التقرير التفصيلي من شيت المعلم متاح بعد تسجيل الدخول بحساب المعلم.
            </p>
            <a
              href={buildPortalUrl({ page: 'teacher_portal' })}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-white text-xs font-bold rounded-lg"
              style={{ backgroundColor: primary }}
            >
              <LogIn className="w-4 h-4 text-[#F5D08A]" />
              <span>الدخول إلى بوابة المعلم</span>
            </a>
          </div>
        </div>
      );
    }
    if (fsScorecardStudent) {
      const adapted = adaptFirestoreStudentToScorecard({
        student: fsScorecardStudent,
        teacher:
          teacherProfiles.find(
            (t) => t.id === (initialQuery.teacher || fsScorecardStudent.teacherId)
          ) || null,
        teacherProfiles,
        sessions: fsScorecardSessions,
        records: fsScorecardRecords,
        selectedMonth: initialQuery.month || undefined,
      });
      const activePeriod = getActiveMonthYearForStudent(
        fsScorecardStudent.id,
        fsScorecardSessions,
        fsScorecardRecords
      );
      const targetMonthNumber = initialQuery.month
        ? resolveMonthNumberFromLabel(initialQuery.month)
        : activePeriod.monthNumber;
      const stateRec = findMonthlyReportStateRecord(
        fsScorecardRecords,
        fsScorecardStudent.id,
        activePeriod.year,
        targetMonthNumber
      );
      const teacherState = parseMonthlyReportTeacherState(stateRec);
      return (
        <div dir="rtl" className="min-h-screen" style={{ backgroundColor: canvasColor }}>
          <StudentDigitalScorecard
            student={adapted.student}
            teacher={adapted.teacher}
            sessions={adapted.sessions}
            term={adapted.term}
            monthLabel={adapted.monthLabel}
            approvedNarrative={{
              approved: teacherState.narrativeApproved,
              strengths: teacherState.strengths,
              weaknesses: teacherState.weaknesses,
              recommendation: teacherState.recommendation,
              isLocked: teacherState.isLocked,
            }}
            onClose={() => {
              window.location.href = buildPortalUrl({ page: 'teacher_portal', sec: 'students' });
            }}
            closeLabel="العودة إلى لوحة المعلم"
          />
        </div>
      );
    }
  }

  return (
    <div dir="rtl" className="min-h-screen text-[#0F1E2E]" style={{ backgroundColor: canvasColor }}>
      {/* Clean Public Top Bar: الرئيسية + تسجيل كمعلم (تنقل مباشر داخل التطبيق) */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-[#E5E0D5] print:hidden">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Brand Identity + الرئيسية */}
          <div className="flex items-center gap-4 sm:gap-6">
            <a
              href={buildPortalUrl({})}
              onClick={(e) => {
                e.preventDefault();
                navigateRoute('home');
                setPortalHomeSignal((s) => s + 1);
              }}
              className="flex items-center gap-2.5 shrink-0 cursor-pointer"
            >
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                style={{ backgroundColor: primary, color: '#F5D08A' }}
              >
                <GraduationCap className="w-5 h-5" />
              </div>
              <span
                className="font-display font-extrabold text-lg whitespace-nowrap shrink-0"
                style={{ color: primary }}
              >
                {appearance.brandName || 'نيو أكاديمي'}
              </span>
            </a>

            <nav aria-label="التنقل الرئيسي" className="flex items-center">
              <a
                href={buildPortalUrl({})}
                onClick={(e) => {
                  e.preventDefault();
                  navigateRoute('home');
                  setPortalHomeSignal((s) => s + 1);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  route === 'home'
                    ? 'bg-[#0B3B32]/10 text-[#0B3B32]'
                    : 'text-[#4A5568] hover:bg-[#FAF8F5] hover:text-[#0F1E2E]'
                }`}
              >
                الرئيسية
              </a>
            </nav>
          </div>

          {/* Teacher Login / Workspace Button */}
          <div className="shrink-0">
            {route === 'teacher_portal' ? (
              <a
                href={buildPortalUrl({})}
                onClick={(e) => {
                  e.preventDefault();
                  navigateRoute('home');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-bold transition-opacity hover:opacity-95 whitespace-nowrap shrink-0 cursor-pointer"
                style={{ backgroundColor: primary }}
              >
                <GraduationCap className="w-4 h-4 shrink-0 text-[#F5D08A]" />
                <span>العودة إلى الرئيسية</span>
              </a>
            ) : (
              <a
                href={buildPortalUrl({ page: 'teacher_portal' })}
                onClick={(e) => {
                  e.preventDefault();
                  navigateRoute('teacher_portal');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-bold transition-opacity hover:opacity-95 whitespace-nowrap shrink-0 cursor-pointer"
                style={{ backgroundColor: primary }}
              >
                <LogIn className="w-4 h-4 shrink-0 text-[#F5D08A]" />
                <span>تسجيل كمعلم</span>
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Route Views */}
      {route === 'home' && (
        <div className={activeScorecardTarget ? 'print:hidden' : ''}>
          <StudentPortal
            schedules={schedules}
            accomplishments={accomplishments}
            announcements={announcements}
            summaries={summaries}
            honors={honors}
            teachers={teacherProfiles}
            subjectTabs={subjectTabs}
            teacherPageTabs={teacherPageTabs}
            portalForms={portalForms}
            onOpenForm={handleOpenSurvey}
            appearance={appearance}
            portalHomeSignal={portalHomeSignal}
            initialParams={initialQuery}
            loading={portalLoading}
          />
        </div>
      )}

      {route === 'teacher_portal' && (
        <div className={activeScorecardTarget ? 'print:hidden' : ''}>
          <TeacherDashboard
            user={user}
            authReady={authReady}
            initialSection={initialQuery.sec}
            redirectAuthError={redirectAuthError}
            onClearRedirectError={() => setRedirectAuthError(null)}
            onPreviewForm={handleOpenSurvey}
          />
        </div>
      )}

      {/* Global Interactive Student Digital Performance Scorecard (for shareable ?scorecard= links) */}
      {parentOverlayToken && (
        <div className="fixed inset-0 z-[70] bg-[#0F1E2E]/70 overflow-y-auto p-2 sm:p-6">
          <div className="max-w-5xl mx-auto">
            <div className="flex items-center justify-between gap-3 bg-white rounded-t-2xl px-4 py-3 border-b border-[#E5E0D5]">
              <p className="font-display text-sm font-bold text-[#0F1E2E]">
                تقرير الطالب · {appearance.brandName || 'نيو أكاديمي'}
              </p>
              <button
                type="button"
                onClick={closeParentOverlay}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B3B32] text-white text-xs font-bold rounded-lg cursor-pointer"
              >
                العودة إلى المنصة
              </button>
            </div>
            <div className="bg-white rounded-b-2xl overflow-hidden">
              <FamilyReportView
                token={parentOverlayToken}
                brandName={appearance.brandName || 'نيو أكاديمي'}
              />
            </div>
          </div>
        </div>
      )}

      {(() => {
        if (!activeScorecardTarget) return null;
        const scStudent = state.students.find(
          (s) => s.id === activeScorecardTarget.studentId
        );
        const scTeacher = scStudent
          ? state.teachers.find((t) => t.id === scStudent.teacherId)
          : null;
        if (!scStudent || !scTeacher) return null;
        return (
          <StudentDigitalScorecard
            student={scStudent}
            teacher={scTeacher}
            sessions={state.sessions}
            term={activeScorecardTarget.term}
            monthLabel={activeScorecardTarget.monthLabel}
            onClose={closeScorecard}
            closeLabel={
              activeScorecardTarget.openedFromLink
                ? 'الانتقال إلى منصة السنتر'
                : 'رجوع'
            }
          />
        );
      })()}
    </div>
  );
};

export function App() {
  return (
    <ErrorBoundary>
      <CenterStoreProvider>
        <UnifiedNewAcademyApp />
        <DeleteGuardHost />
      </CenterStoreProvider>
    </ErrorBoundary>
  );
}

export default App;
