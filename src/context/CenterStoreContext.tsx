import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createInitialCenterSeed, type CenterSeedState } from '../data/seedCenterData';
import {
  DEFAULT_CENTER_AUTOMATION_RULES,
  buildDayOneWelcomeWhatsAppText,
  buildScorecardShareUrl,
  getMonthPeriodKey,
  getNextTeacherStudentCode,
  type CenterAlert,
  type CenterAutomationRules,
  type CenterSession,
  type CenterStudent,
  type CenterTeacher,
  type FirstSessionDiagnostic,
  type TermName,
} from '../types/center';
import {
  computeTeacherLiveAnalytics,
  evaluateSessionEntriesWithRules,
  type TeacherLiveAnalytics,
} from '../utils/centerAnalyticsEngine';

const STORAGE_KEY = 'na_center_interactive_state_v3';

interface NewStudentInput {
  teacherId: string;
  fullName: string;
  parentName: string;
  groupName: string;
  studentPhone: string;
  parentPhone: string;
  fatherJob: string;
  gradeLevel: string;
  term: TermName;
  monthLabel: string;
  monthlyFeeAmount: number;
  initialPaidAmount?: number;
  notes?: string;
  firstSessionDiagnostic?: FirstSessionDiagnostic;
}

interface NewTeacherInput {
  name: string;
  subject: string;
  phone: string;
  bio: string;
  centerCommissionPercent: number;
  baseFixedSalary: number;
  monthlyFeeDefault: number;
  grades: string[];
}

interface CenterStoreContextValue {
  state: CenterSeedState;
  analyticsByTeacherId: Map<string, TeacherLiveAnalytics>;
  totalCenterRevenue: number;
  totalTeachersRevenue: number;
  totalTeachersPayout: number;
  totalCenterStudents: number;
  setActivePeriod: (term: TermName, monthLabel: string) => void;
  addStudent: (input: NewStudentInput) => CenterStudent;
  updateStudent: (studentId: string, patch: Partial<CenterStudent>) => void;
  deleteStudent: (studentId: string) => void;
  recordStudentMonthlyPayment: (
    studentId: string,
    term: TermName,
    monthLabel: string,
    amountPaid: number
  ) => void;
  addTeacher: (input: NewTeacherInput) => CenterTeacher;
  addTeacherGrade: (teacherId: string, gradeLevel: string) => void;
  addTeacherGroup: (teacherId: string, gradeLevel: string, groupName: string) => void;
  saveSessionWithAutomation: (
    session: Omit<CenterSession, 'id'> & { id?: string }
  ) => {
    savedSession: CenterSession;
    absenceAlertsCount: number;
    lowExamAlertsCount: number;
    thankYouAlertsCount: number;
  };
  deleteSession: (sessionId: string) => void;
  updateTeacherRules: (teacherId: string, rules: CenterAutomationRules) => void;
  markAlertSent: (alertId: string) => void;
  deleteAlert: (alertId: string) => void;
  addManualAlert: (alert: Omit<CenterAlert, 'id' | 'createdAt'>) => void;
  resetDemoData: () => void;
  activeScorecardTarget: {
    studentId: string;
    term: TermName;
    monthLabel: string;
    openedFromLink?: boolean;
  } | null;
  openScorecard: (studentId: string, term?: TermName, monthLabel?: string) => void;
  closeScorecard: () => void;
}

const CenterStoreContext = createContext<CenterStoreContextValue | null>(null);

function loadInitialState(): CenterSeedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CenterSeedState;
      if (
        parsed &&
        Array.isArray(parsed.teachers) &&
        parsed.teachers.length > 0 &&
        Array.isArray(parsed.students) &&
        Array.isArray(parsed.sessions)
      ) {
        return parsed;
      }
    }
  } catch {
    // Fallback to clean seed
  }
  return createInitialCenterSeed();
}

function getInitialScorecardFromUrl(
  defaultTerm: TermName,
  defaultMonth: string
): {
  studentId: string;
  term: TermName;
  monthLabel: string;
  openedFromLink?: boolean;
} | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const studentId = params.get('scorecard');
    if (!studentId) return null;
    const rawTerm = params.get('term');
    const term: TermName =
      rawTerm === 'الترم الأول' || rawTerm === 'الترم الثاني'
        ? rawTerm
        : defaultTerm;
    const monthLabel = params.get('month') || defaultMonth;
    return { studentId, term, monthLabel, openedFromLink: true };
  } catch {
    return null;
  }
}

export const CenterStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<CenterSeedState>(loadInitialState);
  const [activeScorecardTarget, setActiveScorecardTarget] = useState<{
    studentId: string;
    term: TermName;
    monthLabel: string;
    openedFromLink?: boolean;
  } | null>(() => getInitialScorecardFromUrl(state.activeTerm, state.activeMonth));

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }, [state]);

  const openScorecard = useCallback(
    (studentId: string, term?: TermName, monthLabel?: string) => {
      setActiveScorecardTarget({
        studentId,
        term: term || state.activeTerm,
        monthLabel: monthLabel || state.activeMonth,
        openedFromLink: false,
      });
    },
    [state.activeTerm, state.activeMonth]
  );

  const closeScorecard = useCallback(() => {
    setActiveScorecardTarget(null);
    if (typeof window !== 'undefined' && window.location.search.includes('scorecard=')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('scorecard');
      url.searchParams.delete('term');
      url.searchParams.delete('month');
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const setActivePeriod = useCallback((term: TermName, monthLabel: string) => {
    setState((prev) => ({
      ...prev,
      activeTerm: term,
      activeMonth: monthLabel,
    }));
  }, []);

  const addStudent = useCallback((input: NewStudentInput): CenterStudent => {
    const id = `std_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    let createdStudent!: CenterStudent;

    setState((prev) => {
      const nextCode = getNextTeacherStudentCode(prev.students, input.teacherId);
      const periodKey = getMonthPeriodKey(input.term, input.monthLabel);
      const initialPaid = Math.max(0, Number(input.initialPaidAmount) || 0);
      createdStudent = {
        id,
        teacherId: input.teacherId,
        studentCode: nextCode,
        fullName: input.fullName.trim(),
        parentName: input.parentName.trim(),
        groupName: input.groupName.trim(),
        studentPhone: input.studentPhone.trim(),
        parentPhone: input.parentPhone.trim(),
        fatherJob: input.fatherJob.trim(),
        gradeLevel: input.gradeLevel,
        term: input.term,
        monthLabel: input.monthLabel,
        monthlyFeeAmount: Math.max(0, Number(input.monthlyFeeAmount) || 250),
        paidByMonth: initialPaid > 0 ? { [periodKey]: initialPaid } : {},
        notes: input.notes?.trim() || '',
        firstSessionDiagnostic: input.firstSessionDiagnostic?.enabled
          ? input.firstSessionDiagnostic
          : undefined,
        createdAt: new Date().toISOString().slice(0, 10),
      };

      const nextTeachers = prev.teachers.map((t) => {
        if (t.id !== input.teacherId) return t;
        const grades = t.grades.includes(input.gradeLevel)
          ? t.grades
          : [...t.grades, input.gradeLevel];
        const existingGroups = t.groupsByGrade[input.gradeLevel] || [];
        const groups = existingGroups.includes(input.groupName.trim())
          ? existingGroups
          : [...existingGroups, input.groupName.trim()];
        return {
          ...t,
          grades,
          groupsByGrade: {
            ...t.groupsByGrade,
            [input.gradeLevel]: groups,
          },
        };
      });

      const teacherObj = prev.teachers.find((t) => t.id === input.teacherId);
      const dayOneAlerts: CenterAlert[] = [];
      if (input.firstSessionDiagnostic?.enabled && teacherObj) {
        const shareUrl = buildScorecardShareUrl(id, input.term, input.monthLabel);
        dayOneAlerts.push({
          id: `alt_day1_${id}`,
          teacherId: input.teacherId,
          studentId: id,
          studentCode: nextCode,
          studentName: createdStudent.fullName,
          parentName: createdStudent.parentName,
          parentPhone: createdStudent.parentPhone,
          gradeLevel: createdStudent.gradeLevel,
          term: createdStudent.term,
          monthLabel: createdStudent.monthLabel,
          alertType: 'thank_you',
          title: `بطاقة ترحيب وبصمة الحصة الأولى — ${createdStudent.fullName} (#${nextCode})`,
          message: buildDayOneWelcomeWhatsAppText(createdStudent, teacherObj, shareUrl),
          priority: 'تقدير',
          status: 'جديد',
          createdAt: new Date().toISOString(),
        });
      }

      return {
        ...prev,
        teachers: nextTeachers,
        students: [createdStudent, ...prev.students],
        alerts: [...dayOneAlerts, ...prev.alerts],
      };
    });

    return createdStudent;
  }, []);

  const updateStudent = useCallback((studentId: string, patch: Partial<CenterStudent>) => {
    setState((prev) => ({
      ...prev,
      students: prev.students.map((s) => (s.id === studentId ? { ...s, ...patch } : s)),
    }));
  }, []);

  const deleteStudent = useCallback((studentId: string) => {
    setState((prev) => ({
      ...prev,
      students: prev.students.filter((s) => s.id !== studentId),
      alerts: prev.alerts.filter((a) => a.studentId !== studentId),
    }));
  }, []);

  const recordStudentMonthlyPayment = useCallback(
    (studentId: string, term: TermName, monthLabel: string, amountPaid: number) => {
      const periodKey = getMonthPeriodKey(term, monthLabel);
      setState((prev) => ({
        ...prev,
        students: prev.students.map((s) => {
          if (s.id !== studentId) return s;
          return {
            ...s,
            paidByMonth: {
              ...(s.paidByMonth || {}),
              [periodKey]: Math.max(0, Number(amountPaid) || 0),
            },
          };
        }),
      }));
    },
    []
  );

  const addTeacher = useCallback((input: NewTeacherInput): CenterTeacher => {
    const id = `tch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const defaultGrades =
      input.grades.length > 0 ? input.grades : ['أولى إعدادي', 'ثانية إعدادي', 'ثالثة إعدادي'];
    const groupsByGrade: Record<string, string[]> = {};
    defaultGrades.forEach((g) => {
      groupsByGrade[g] = ['مجموعة أ'];
    });
    const teacher: CenterTeacher = {
      id,
      name: input.name.trim(),
      subject: input.subject.trim(),
      phone: input.phone.trim(),
      bio: input.bio.trim(),
      centerCommissionPercent: Math.min(80, Math.max(0, Number(input.centerCommissionPercent) || 25)),
      baseFixedSalary: Math.max(0, Number(input.baseFixedSalary) || 2000),
      monthlyFeeDefault: Math.max(50, Number(input.monthlyFeeDefault) || 250),
      grades: defaultGrades,
      groupsByGrade,
      historicalSnapshots: [
        {
          monthLabel: 'أكتوبر',
          term: 'الترم الأول',
          studentCount: 0,
          revenue: 0,
          teacherPayout: Math.max(0, Number(input.baseFixedSalary) || 2000),
          sessionsCount: 0,
          avgExamPercent: 0,
          attendancePercent: 100,
        },
        {
          monthLabel: 'نوفمبر',
          term: 'الترم الأول',
          studentCount: 0,
          revenue: 0,
          teacherPayout: Math.max(0, Number(input.baseFixedSalary) || 2000),
          sessionsCount: 0,
          avgExamPercent: 0,
          attendancePercent: 100,
        },
      ],
    };

    setState((prev) => ({
      ...prev,
      teachers: [...prev.teachers, teacher],
      rulesByTeacher: {
        ...prev.rulesByTeacher,
        [id]: { ...DEFAULT_CENTER_AUTOMATION_RULES },
      },
    }));

    return teacher;
  }, []);

  const addTeacherGrade = useCallback((teacherId: string, gradeLevel: string) => {
    const clean = gradeLevel.trim();
    if (!clean) return;
    setState((prev) => ({
      ...prev,
      teachers: prev.teachers.map((t) => {
        if (t.id !== teacherId || t.grades.includes(clean)) return t;
        return {
          ...t,
          grades: [...t.grades, clean],
          groupsByGrade: {
            ...t.groupsByGrade,
            [clean]: t.groupsByGrade[clean] || ['مجموعة أ'],
          },
        };
      }),
    }));
  }, []);

  const addTeacherGroup = useCallback(
    (teacherId: string, gradeLevel: string, groupName: string) => {
      const clean = groupName.trim();
      if (!clean) return;
      setState((prev) => ({
        ...prev,
        teachers: prev.teachers.map((t) => {
          if (t.id !== teacherId) return t;
          const existing = t.groupsByGrade[gradeLevel] || [];
          if (existing.includes(clean)) return t;
          return {
            ...t,
            groupsByGrade: {
              ...t.groupsByGrade,
              [gradeLevel]: [...existing, clean],
            },
          };
        }),
      }));
    },
    []
  );

  const saveSessionWithAutomation = useCallback(
    (sessionInput: Omit<CenterSession, 'id'> & { id?: string }) => {
      const sessionId =
        sessionInput.id ||
        `ses_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      const savedSession: CenterSession = {
        ...sessionInput,
        id: sessionId,
      };

      let absenceAlertsCount = 0;
      let lowExamAlertsCount = 0;
      let thankYouAlertsCount = 0;

      setState((prev) => {
        const periodKey = getMonthPeriodKey(savedSession.term, savedSession.monthLabel);
        const studentsMap = new Map(prev.students.map((s) => [s.id, s]));

        // Update student monthly fee payments if feePaidInSession > 0
        const updatedStudents = prev.students.map((st) => {
          const entry = savedSession.entries.find((e) => e.studentId === st.id);
          if (!entry || !(entry.feePaidInSession > 0)) return st;
          const existingPaid = Number(st.paidByMonth?.[periodKey] ?? 0);
          return {
            ...st,
            paidByMonth: {
              ...(st.paidByMonth || {}),
              [periodKey]: existingPaid + Number(entry.feePaidInSession),
            },
          };
        });

        const updatedStudentsMap = new Map(updatedStudents.map((s) => [s.id, s]));
        const rules =
          prev.rulesByTeacher[savedSession.teacherId] || DEFAULT_CENTER_AUTOMATION_RULES;

        const evalRes = evaluateSessionEntriesWithRules({
          session: savedSession,
          studentsById: updatedStudentsMap.size ? updatedStudentsMap : studentsMap,
          rules,
        });

        absenceAlertsCount = evalRes.absenceAlertsCount;
        lowExamAlertsCount = evalRes.lowExamAlertsCount;
        thankYouAlertsCount = evalRes.thankYouAlertsCount;

        // Replace any previously auto-generated alerts for the exact same sessionId so re-edits stay clean
        const existingAlertsWithoutSession = prev.alerts.filter(
          (a) => a.sessionId !== sessionId
        );

        const hasExistingSession = prev.sessions.some((s) => s.id === sessionId);
        const nextSessions = hasExistingSession
          ? prev.sessions.map((s) => (s.id === sessionId ? savedSession : s))
          : [savedSession, ...prev.sessions];

        return {
          ...prev,
          students: updatedStudents,
          sessions: nextSessions,
          alerts: [...evalRes.generatedAlerts, ...existingAlertsWithoutSession],
        };
      });

      return {
        savedSession,
        absenceAlertsCount,
        lowExamAlertsCount,
        thankYouAlertsCount,
      };
    },
    []
  );

  const deleteSession = useCallback((sessionId: string) => {
    setState((prev) => ({
      ...prev,
      sessions: prev.sessions.filter((s) => s.id !== sessionId),
      alerts: prev.alerts.filter((a) => a.sessionId !== sessionId),
    }));
  }, []);

  const updateTeacherRules = useCallback(
    (teacherId: string, rules: CenterAutomationRules) => {
      setState((prev) => ({
        ...prev,
        rulesByTeacher: {
          ...prev.rulesByTeacher,
          [teacherId]: rules,
        },
      }));
    },
    []
  );

  const markAlertSent = useCallback((alertId: string) => {
    setState((prev) => ({
      ...prev,
      alerts: prev.alerts.map((a) =>
        a.id === alertId ? { ...a, status: 'تم الإرسال' } : a
      ),
    }));
  }, []);

  const deleteAlert = useCallback((alertId: string) => {
    setState((prev) => ({
      ...prev,
      alerts: prev.alerts.filter((a) => a.id !== alertId),
    }));
  }, []);

  const addManualAlert = useCallback(
    (alertInput: Omit<CenterAlert, 'id' | 'createdAt'>) => {
      const alert: CenterAlert = {
        ...alertInput,
        id: `alt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        alerts: [alert, ...prev.alerts],
      }));
    },
    []
  );

  const resetDemoData = useCallback(() => {
    const fresh = createInitialCenterSeed();
    setState(fresh);
  }, []);

  const analyticsByTeacherId = useMemo(() => {
    const map = new Map<string, TeacherLiveAnalytics>();
    state.teachers.forEach((teacher) => {
      map.set(
        teacher.id,
        computeTeacherLiveAnalytics(
          teacher,
          state.students,
          state.sessions,
          state.activeTerm,
          state.activeMonth
        )
      );
    });
    return map;
  }, [state.teachers, state.students, state.sessions, state.activeTerm, state.activeMonth]);

  const totalCenterRevenue = useMemo(() => {
    let sum = 0;
    analyticsByTeacherId.forEach((a) => {
      sum += a.activeMonthRevenue;
    });
    return sum;
  }, [analyticsByTeacherId]);

  const totalTeachersRevenue = totalCenterRevenue;

  const totalTeachersPayout = useMemo(() => {
    let sum = 0;
    analyticsByTeacherId.forEach((a) => {
      sum += a.activeTeacherPayout;
    });
    return sum;
  }, [analyticsByTeacherId]);

  const totalCenterStudents = state.students.length;

  const value: CenterStoreContextValue = {
    state,
    analyticsByTeacherId,
    totalCenterRevenue,
    totalTeachersRevenue,
    totalTeachersPayout,
    totalCenterStudents,
    setActivePeriod,
    addStudent,
    updateStudent,
    deleteStudent,
    recordStudentMonthlyPayment,
    addTeacher,
    addTeacherGrade,
    addTeacherGroup,
    saveSessionWithAutomation,
    deleteSession,
    updateTeacherRules,
    markAlertSent,
    deleteAlert,
    addManualAlert,
    resetDemoData,
    activeScorecardTarget,
    openScorecard,
    closeScorecard,
  };

  return <CenterStoreContext.Provider value={value}>{children}</CenterStoreContext.Provider>;
};

export function useCenterStore(): CenterStoreContextValue {
  const ctx = useContext(CenterStoreContext);
  if (!ctx) {
    throw new Error('useCenterStore must be used inside CenterStoreProvider');
  }
  return ctx;
}
