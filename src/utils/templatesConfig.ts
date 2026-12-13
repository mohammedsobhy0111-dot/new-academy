import type {
  CenterTemplateKey,
  CenterTemplatesDoc,
  TeacherTemplatesSet,
} from '../types';

export const CENTER_TEMPLATES_COLLECTION = 'center_settings';
export const CENTER_TEMPLATES_DOC_ID = 'templates';

export const DEFAULT_TEACHER_TEMPLATES: TeacherTemplatesSet = {
  welcomeTemplate:
    'أهلاً بكم في سنتر نيو أكاديمي 🌿\nإحنا بنتابع الطالب {studentName} مع {teacherName} ضمن مجموعة {groupName}، وبنشتغل على ثلاث حاجات: شرح مبسّط للدرس، تقييم مستوى برقم واضح بعد كل حصة، ومتابعة مباشرة معاكم أول بأول.\nمن أول يوم هتوصلكم رسالة بعد كل حصة فيها الحضور والواجب ومستوى الطالب، وتقرير شهري كامل تقدر تفتحه من اللينك.\nأي استفسار تحت أمركم في أي وقت، وأهلاً بيكم معانا.',
  absenceTemplate:
    'تحية طيبة لولي أمر الطالب {studentName}، نحيطكم علماً بتسجيل غياب الطالب عن مجموعة {groupName} مع {teacherName} بتاريخ {date}. نرجو المتابعة والتواصل للاطمئنان.',
  examTemplate:
    'تحية طيبة لولي أمر الطالب {studentName}، نتيجة تقييم مجموعة {groupName} مع {teacherName} بتاريخ {date}: {score}. نوصي بمتابعة المراجعة قبل الحصة القادمة.',
  reportTemplate:
    'تحية طيبة لولي أمر الطالب {studentName}، إليكم ملخص تقرير الطالب في مجموعة {groupName} مع {teacherName} بتاريخ {date}.\nنسبة الحضور: {attendancePercent}% · متوسط الامتحانات: {examAvgPercent}% · الواجب: {homeworkPercent}% · المصروفات: {feesStatus}\nلمتابعة التقرير المباشر والمحدّث باستمرار:\n{portalLink}',
  awardTemplate:
    'تهانينا للطالب المتميز {studentName} من مجموعة {groupName} لحصوله على «{awardTitle}» مع {teacherName} بتاريخ {date}. فخورون باجتهادك وتفوقك المستمر.',
};

export interface TemplateFieldMeta {
  key: CenterTemplateKey;
  label: string;
  description: string;
  suggestedVariables: string[];
}

export const CENTER_TEMPLATE_META: TemplateFieldMeta[] = [
  {
    key: 'welcomeTemplate',
    label: 'قالب الترحيب',
    description: 'يُجهَّز تلقائياً عند تسجيل أول حضور للطالب في أي حصة (دون إرسال تلقائي).',
    suggestedVariables: ['{studentName}', '{groupName}', '{teacherName}', '{date}', '{gradeLevel}'],
  },
  {
    key: 'absenceTemplate',
    label: 'قالب الغياب',
    description: 'يُستخدم لتنبيهات الغياب وتأكيد المتابعة مع ولي الأمر.',
    suggestedVariables: ['{studentName}', '{groupName}', '{teacherName}', '{date}', '{count}'],
  },
  {
    key: 'examTemplate',
    label: 'قالب الامتحان',
    description: 'يُستخدم عند تسجيل درجة امتحان أو تنبيه انخفاض النسبة المئوية.',
    suggestedVariables: ['{studentName}', '{groupName}', '{teacherName}', '{date}', '{score}'],
  },
  {
    key: 'reportTemplate',
    label: 'قالب التقرير',
    description: 'يُستخدم عند تجهيز تقرير الطالب لولي الأمر مع رابط البوابة المباشر.',
    suggestedVariables: [
      '{studentName}',
      '{groupName}',
      '{teacherName}',
      '{date}',
      '{attendancePercent}',
      '{examAvgPercent}',
      '{homeworkPercent}',
      '{feesStatus}',
      '{portalLink}',
    ],
  },
  {
    key: 'awardTemplate',
    label: 'قالب الجائزة',
    description: 'يُستخدم عند منح جائزة أو تكريم للطالب داخل لوحة الترتيب أو الشيت.',
    suggestedVariables: ['{studentName}', '{groupName}', '{teacherName}', '{date}', '{awardTitle}'],
  },
];

export const TEMPLATE_VARIABLE_LABELS: Record<string, string> = {
  '{studentName}': 'اسم الطالب',
  '{groupName}': 'المجموعة',
  '{teacherName}': 'اسم المعلم',
  '{date}': 'التاريخ',
  '{gradeLevel}': 'الصف الدراسي',
  '{score}': 'الدرجة / النسبة',
  '{awardTitle}': 'اسم الجائزة',
  '{count}': 'العدد',
  '{attendancePercent}': 'نسبة الحضور %',
  '{examAvgPercent}': 'متوسط الامتحان %',
  '{homeworkPercent}': 'نسبة الواجب %',
  '{feesStatus}': 'حالة المصروفات',
  '{portalLink}': 'رابط تقرير ولي الأمر',
};

export function resolveTemplatesForTeacher(
  docData?: Partial<CenterTemplatesDoc> | null,
  teacherId?: string | null
): TeacherTemplatesSet {
  const teacherOverride =
    teacherId && docData?.teacherTemplates && docData.teacherTemplates[teacherId]
      ? docData.teacherTemplates[teacherId]
      : undefined;

  const pick = (key: CenterTemplateKey): string => {
    const tVal = teacherOverride?.[key];
    if (typeof tVal === 'string' && tVal.trim()) return tVal.trim().slice(0, 1200);
    const rootVal = docData?.[key];
    if (typeof rootVal === 'string' && rootVal.trim()) return rootVal.trim().slice(0, 1200);
    return DEFAULT_TEACHER_TEMPLATES[key];
  };

  const pickAttachment = (key: CenterTemplateKey): string => {
    const tVal = teacherOverride?.templateAttachments?.[key];
    if (typeof tVal === 'string' && tVal.trim()) return tVal.trim().slice(0, 300);
    const rootVal = docData?.templateAttachments?.[key];
    if (typeof rootVal === 'string' && rootVal.trim()) return rootVal.trim().slice(0, 300);
    return '';
  };

  return {
    welcomeTemplate: pick('welcomeTemplate'),
    absenceTemplate: pick('absenceTemplate'),
    examTemplate: pick('examTemplate'),
    reportTemplate: pick('reportTemplate'),
    awardTemplate: pick('awardTemplate'),
    templateAttachments: {
      welcomeTemplate: pickAttachment('welcomeTemplate'),
      absenceTemplate: pickAttachment('absenceTemplate'),
      examTemplate: pickAttachment('examTemplate'),
      reportTemplate: pickAttachment('reportTemplate'),
      awardTemplate: pickAttachment('awardTemplate'),
    },
  };
}

export function normalizeAttachmentLink(raw?: string | null): string {
  const value = (raw || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value.slice(0, 300);
  return `https://${value.replace(/^\/+/, '')}`.slice(0, 300);
}

export function renderCenterTemplate(
  template: string | undefined | null,
  vars: {
    studentName: string;
    groupName?: string;
    teacherName?: string;
    date?: string;
    gradeLevel?: string;
    score?: string;
    awardTitle?: string;
    count?: number | string;
    attendancePercent?: number | string | null;
    examAvgPercent?: number | string | null;
    homeworkPercent?: number | string | null;
    feesStatus?: string;
    portalLink?: string;
    attachmentLink?: string;
  }
): string {
  const base = (template || '').trim() || DEFAULT_TEACHER_TEMPLATES.reportTemplate;
  const attStr =
    vars.attendancePercent !== undefined && vars.attendancePercent !== null
      ? String(vars.attendancePercent)
      : '—';
  const examStr =
    vars.examAvgPercent !== undefined && vars.examAvgPercent !== null
      ? String(vars.examAvgPercent)
      : '—';
  const hwStr =
    vars.homeworkPercent !== undefined && vars.homeworkPercent !== null
      ? String(vars.homeworkPercent)
      : '—';

  return base
    .replace(/\{studentName\}/g, vars.studentName || 'الطالب')
    .replace(/\{groupName\}/g, vars.groupName || 'المجموعة')
    .replace(/\{teacherName\}/g, vars.teacherName || 'المعلم')
    .replace(/\{date\}/g, vars.date || new Date().toISOString().slice(0, 10))
    .replace(/\{gradeLevel\}/g, vars.gradeLevel || '')
    .replace(/\{score\}/g, vars.score || '—')
    .replace(/\{awardTitle\}/g, vars.awardTitle || 'جائزة التميز')
    .replace(/\{count\}/g, String(vars.count ?? ''))
    .replace(/\{attendancePercent\}/g, attStr)
    .replace(/\{examAvgPercent\}/g, examStr)
    .replace(/\{homeworkPercent\}/g, hwStr)
    .replace(/\{feesStatus\}/g, vars.feesStatus || 'غير محدد')
    .replace(/\{portalLink\}/g, vars.portalLink || '')
    .trim()
    .slice(0, 1100)
    .concat(
      normalizeAttachmentLink(vars.attachmentLink)
        ? `\n\n📎 مرفق: ${normalizeAttachmentLink(vars.attachmentLink)}`
        : ''
    )
    .slice(0, 1200);
}
