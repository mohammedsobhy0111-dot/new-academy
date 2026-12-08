import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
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
  type Honor,
  type LessonSummary,
  type ScheduleItem,
  type SiteAppearance,
  type SubjectTab,
  type SurveyForm,
  type TeacherPageTab,
  type TeacherProfile,
} from './types';
import { CenterStoreProvider, useCenterStore } from './context/CenterStoreContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StudentPortal } from './components/StudentPortal';
import { TeacherDashboard } from './components/TeacherDashboard';
import { PublicSurveyView } from './components/PublicSurveyView';
import { StudentDigitalScorecard } from './components/center/StudentDigitalScorecard';

type AppRoute = 'home' | 'teacher_portal';

function readFormIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  return params.get('form');
}

const UnifiedNewAcademyApp: React.FC = () => {
  const { state, activeScorecardTarget, closeScorecard } = useCenterStore();

  const [route, setRoute] = useState<AppRoute>('home');
  const [portalHomeSignal, setPortalHomeSignal] = useState(0);
  const [activeSurveyFormId, setActiveSurveyFormId] = useState<string | null>(readFormIdFromUrl);

  // Firebase Auth state for TeacherDashboard
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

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

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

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
      const url = new URL(window.location.href);
      url.searchParams.delete('form');
      window.history.replaceState({}, '', url.toString());
    }
  };

  const primary = appearance.primaryColor || DEFAULT_SITE_APPEARANCE.primaryColor;
  const canvasColor = appearance.canvasColor || DEFAULT_SITE_APPEARANCE.canvasColor;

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

  return (
    <div dir="rtl" className="min-h-screen text-[#0F1E2E]" style={{ backgroundColor: canvasColor }}>
      {/* Clean Public Top Bar: الرئيسية + تسجيل كمعلم فقط */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-[#E5E0D5] print:hidden">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Brand Identity + الرئيسية */}
          <div className="flex items-center gap-4 sm:gap-6">
            <button
              type="button"
              onClick={() => {
                setRoute('home');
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
            </button>

            <nav aria-label="التنقل الرئيسي" className="flex items-center">
              <button
                type="button"
                onClick={() => {
                  setRoute('home');
                  setPortalHomeSignal((s) => s + 1);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  route === 'home'
                    ? 'bg-[#0B3B32]/10 text-[#0B3B32]'
                    : 'text-[#4A5568] hover:bg-[#FAF8F5] hover:text-[#0F1E2E]'
                }`}
              >
                الرئيسية
              </button>
            </nav>
          </div>

          {/* Teacher Login / Workspace Button */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setRoute(route === 'teacher_portal' ? 'home' : 'teacher_portal')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-bold transition-opacity hover:opacity-95 whitespace-nowrap shrink-0 cursor-pointer"
              style={{ backgroundColor: primary }}
            >
              <LogIn className="w-4 h-4 shrink-0 text-[#F5D08A]" />
              {route === 'teacher_portal' ? 'العودة للرئيسية' : 'تسجيل كمعلم'}
            </button>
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
            loading={portalLoading}
          />
        </div>
      )}

      {route === 'teacher_portal' && (
        <div className={activeScorecardTarget ? 'print:hidden' : ''}>
          <TeacherDashboard
            user={user}
            authReady={authReady}
            onPreviewForm={handleOpenSurvey}
          />
        </div>
      )}

      {/* Global Interactive Student Digital Performance Scorecard (for shareable ?scorecard= links) */}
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
      </CenterStoreProvider>
    </ErrorBoundary>
  );
}

export default App;
