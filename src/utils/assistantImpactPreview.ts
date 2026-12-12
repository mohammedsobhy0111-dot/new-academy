import {
  CENTER_ALERT_RULE_LABELS,
  type CenterAlertRuleType,
  type ClassGroup,
  type ClassSession,
  type EnrollmentCard,
  type ParentAlert,
  type PortalRegistration,
  type ResolvedCenterAssistantConfig,
  type Student,
  type StudentRecord,
  type StudentRiskStatus,
  type TeacherProfile,
} from '../types';
import { evaluateAllCenterAssistantRuleAlerts } from './centerAssistantEngine';
import { buildStudentAnalysisEvaluation } from './studentAnalysisEngine';

export interface ImpactPreviewStudentRow {
  studentId: string;
  studentName: string;
  gradeLevel: string;
  groupName: string;
  prevStatus: StudentRiskStatus;
  nextStatus: StudentRiskStatus;
  statusChanged: boolean;
  addedRules: CenterAlertRuleType[];
  removedRules: CenterAlertRuleType[];
  prevRuleCount: number;
  nextRuleCount: number;
}

export interface AssistantConfigImpactPreviewResult {
  affectedStudentsCount: number;
  affectedStudents: ImpactPreviewStudentRow[];
  statusChangesCount: number;
  addedAlertsCount: number;
  removedAlertsCount: number;
  prevActiveAlertStudentsCount: number;
  nextActiveAlertStudentsCount: number;
  addedByRule: Record<CenterAlertRuleType, number>;
  removedByRule: Record<CenterAlertRuleType, number>;
}

const EMPTY_RULE_COUNTS = (): Record<CenterAlertRuleType, number> => ({
  attendance: 0,
  exam: 0,
  recitation: 0,
  homework: 0,
  activity: 0,
  fees: 0,
});

export function computeAssistantConfigImpactPreview(params: {
  currentConfig: ResolvedCenterAssistantConfig;
  draftConfig: ResolvedCenterAssistantConfig;
  students: Student[];
  classSessions: ClassSession[];
  records: StudentRecord[];
  groups: ClassGroup[];
  parentAlerts: ParentAlert[];
  teacherProfiles: TeacherProfile[];
  enrollmentCards: EnrollmentCard[];
  registrations: PortalRegistration[];
  scopedTeacherId?: string | null;
}): AssistantConfigImpactPreviewResult {
  const {
    currentConfig,
    draftConfig,
    students,
    classSessions,
    records,
    groups,
    parentAlerts,
    teacherProfiles,
    enrollmentCards,
    registrations,
    scopedTeacherId,
  } = params;

  const currentEval = evaluateAllCenterAssistantRuleAlerts({
    students,
    classSessions,
    records,
    groups,
    parentAlerts,
    teacherProfiles,
    scopedTeacherId,
    assistantConfig: currentConfig,
  });

  const nextEval = evaluateAllCenterAssistantRuleAlerts({
    students,
    classSessions,
    records,
    groups,
    parentAlerts,
    teacherProfiles,
    scopedTeacherId,
    assistantConfig: draftConfig,
  });

  const prevRulesByStudent = new Map<string, Set<CenterAlertRuleType>>();
  for (const cand of currentEval.candidates) {
    const set = prevRulesByStudent.get(cand.studentId) || new Set<CenterAlertRuleType>();
    set.add(cand.ruleType);
    prevRulesByStudent.set(cand.studentId, set);
  }

  const nextRulesByStudent = new Map<string, Set<CenterAlertRuleType>>();
  for (const cand of nextEval.candidates) {
    const set = nextRulesByStudent.get(cand.studentId) || new Set<CenterAlertRuleType>();
    set.add(cand.ruleType);
    nextRulesByStudent.set(cand.studentId, set);
  }

  const targetStudents = scopedTeacherId
    ? students.filter(
        (s) =>
          s.teacherId === scopedTeacherId ||
          (Array.isArray(s.assignedTeacherIds) && s.assignedTeacherIds.includes(scopedTeacherId))
      )
    : students;

  const affectedStudents: ImpactPreviewStudentRow[] = [];
  const addedByRule = EMPTY_RULE_COUNTS();
  const removedByRule = EMPTY_RULE_COUNTS();
  let statusChangesCount = 0;
  let addedAlertsCount = 0;
  let removedAlertsCount = 0;

  for (const student of targetStudents) {
    const prevRules = prevRulesByStudent.get(student.id) || new Set<CenterAlertRuleType>();
    const nextRules = nextRulesByStudent.get(student.id) || new Set<CenterAlertRuleType>();

    const addedRules: CenterAlertRuleType[] = [];
    const removedRules: CenterAlertRuleType[] = [];

    (Object.keys(CENTER_ALERT_RULE_LABELS) as CenterAlertRuleType[]).forEach((rule) => {
      const inPrev = prevRules.has(rule);
      const inNext = nextRules.has(rule);
      if (!inPrev && inNext) {
        addedRules.push(rule);
        addedByRule[rule] += 1;
        addedAlertsCount += 1;
      } else if (inPrev && !inNext) {
        removedRules.push(rule);
        removedByRule[rule] += 1;
        removedAlertsCount += 1;
      }
    });

    const prevStatusEval = buildStudentAnalysisEvaluation({
      student,
      enrollmentCards,
      registrations,
      sessions: classSessions,
      records,
      parentAlerts,
      assistantConfig: currentConfig,
    });
    const nextStatusEval = buildStudentAnalysisEvaluation({
      student,
      enrollmentCards,
      registrations,
      sessions: classSessions,
      records,
      parentAlerts,
      assistantConfig: draftConfig,
    });

    const statusChanged = prevStatusEval.status !== nextStatusEval.status;
    if (statusChanged) {
      statusChangesCount += 1;
    }

    if (statusChanged || addedRules.length > 0 || removedRules.length > 0) {
      affectedStudents.push({
        studentId: student.id,
        studentName: student.fullName,
        gradeLevel: student.gradeLevel,
        groupName: student.groupName,
        prevStatus: prevStatusEval.status,
        nextStatus: nextStatusEval.status,
        statusChanged,
        addedRules,
        removedRules,
        prevRuleCount: prevRules.size,
        nextRuleCount: nextRules.size,
      });
    }
  }

  affectedStudents.sort((a, b) => {
    const aScore = (a.statusChanged ? 10 : 0) + a.addedRules.length + a.removedRules.length;
    const bScore = (b.statusChanged ? 10 : 0) + b.addedRules.length + b.removedRules.length;
    return bScore - aScore || a.studentName.localeCompare(b.studentName, 'ar');
  });

  return {
    affectedStudentsCount: affectedStudents.length,
    affectedStudents,
    statusChangesCount,
    addedAlertsCount,
    removedAlertsCount,
    prevActiveAlertStudentsCount: prevRulesByStudent.size,
    nextActiveAlertStudentsCount: nextRulesByStudent.size,
    addedByRule,
    removedByRule,
  };
}
