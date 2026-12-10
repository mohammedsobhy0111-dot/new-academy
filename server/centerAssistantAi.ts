import { GoogleGenAI, Type } from '@google/genai';

export class GeminiCenterAssistantError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.statusCode = statusCode;
  }
}

export interface CenterAssistantAbsenceBody {
  studentName: string;
  groupName?: string;
  teacherName?: string;
  absenceCount: number;
  dates: string[];
  absenceReasons: string[];
}

export function validateCenterAssistantAbsenceBody(
  raw: unknown
): CenterAssistantAbsenceBody | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const studentName =
    typeof obj.studentName === 'string' ? obj.studentName.trim().slice(0, 120) : '';
  const countRaw = Number(obj.absenceCount);
  const absenceCount = Number.isFinite(countRaw) ? Math.round(countRaw) : 0;

  const dates = Array.isArray(obj.dates)
    ? obj.dates
        .map((d) => String(d || '').trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 30)
    : [];

  if (!studentName || absenceCount < 1 || absenceCount > 500 || dates.length === 0) {
    return null;
  }

  const groupName =
    typeof obj.groupName === 'string' && obj.groupName.trim()
      ? obj.groupName.trim().slice(0, 100)
      : undefined;
  const teacherName =
    typeof obj.teacherName === 'string' && obj.teacherName.trim()
      ? obj.teacherName.trim().slice(0, 120)
      : undefined;

  const absenceReasons = Array.isArray(obj.absenceReasons)
    ? Array.from(
        new Set(
          obj.absenceReasons
            .map((r) => String(r || '').trim().slice(0, 120))
            .filter(Boolean)
        )
      ).slice(0, 15)
    : [];

  return {
    studentName,
    ...(groupName ? { groupName } : {}),
    ...(teacherName ? { teacherName } : {}),
    absenceCount,
    dates,
    absenceReasons,
  };
}

export async function generateCenterAssistantAbsenceMessage(
  payload: CenterAssistantAbsenceBody
): Promise<{ message: string }> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new GeminiCenterAssistantError(
      'مفتاح GEMINI_API_KEY غير متاح على الخادم.',
      503
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const strictData: Record<string, unknown> = {
    studentName: payload.studentName,
    absenceCount: payload.absenceCount,
    absenceDates: payload.dates,
    periodLabel: 'خلال آخر أسبوعين',
  };
  if (payload.groupName) strictData.groupName = payload.groupName;
  if (payload.teacherName) strictData.teacherName = payload.teacherName;
  if (payload.absenceReasons.length > 0) {
    strictData.absenceReason = payload.absenceReasons;
  }

  const systemInstruction = [
    'أنت مساعد السنتر وتكتب رسالة متابعة قصيرة ومهذبة لولي الأمر.',
    'المطلوب: رسالة عربية من سطرين فقط توضح أن الطالب غاب بالعدد المرسل في الجروب المرسل خلال آخر أسبوعين، وتطلب المتابعة بأسلوب محترم، من غير أي لوم ومن غير أي وعود.',
    'القواعد الصارمة:',
    '1. التزم فقط بالبيانات المرسلة (studentName, groupName, teacherName, absenceCount, absenceDates, absenceReason).',
    '2. إذا وُجد absenceReason فاذكره باختصار ولباقة، وإذا لم يوجد أو كان أي حقل ناقصاً فلا تذكره ولا تخمنه.',
    '3. ممنوع منعاً باتاً اختراع أي رقم أو تاريخ أو سبب غير موجود في المدخلات.',
    '4. ممنوع منعاً باتاً التحدث عن فلوس أو مصاريف أو درجات أو مقارنة الطالب بطلبة تانيين.',
    '5. التزم بسطرين عربيين واضحين فقط.',
  ].join('\n');

  const promptText = `اكتب رسالة ولي الأمر من سطرين بناءً على البيانات التالية حصراً:\n${JSON.stringify(
    strictData,
    null,
    2
  )}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: promptText,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          message: {
            type: Type.STRING,
            description: 'رسالة عربية من سطرين لولي الأمر بأسلوب محترم بدون لوم أو وعود أو ذكر درجات أو ماليات.',
          },
        },
        required: ['message'],
      },
    },
  });

  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new GeminiCenterAssistantError('لم يرجع نموذج الذكاء الاصطناعي رسالة.', 502);
  }

  let parsed: { message?: unknown };
  try {
    parsed = JSON.parse(rawText) as { message?: unknown };
  } catch {
    throw new GeminiCenterAssistantError('استجابة نموذج الذكاء الاصطناعي غير صالحة.', 502);
  }

  const cleanLines =
    typeof parsed.message === 'string'
      ? parsed.message
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 2)
      : [];

  const message = cleanLines.join('\n').trim().slice(0, 1150);
  if (!message) {
    throw new GeminiCenterAssistantError('الرسالة المولدة فارغة.', 502);
  }

  return { message };
}

export interface CenterPulseMetricsPayload {
  attendancePercent: number;
  attendedCount: number;
  totalSessions: number;
  homeworkPercent: number;
  examAvgPercent: number;
  newRegistrationsCount: number;
  droppedLinksCount: number;
  tuitionAmountDue: number;
  tuitionAmountPaid: number;
  collectionPercent: number;
  cardsCount: number;
  sessionsCount: number;
}

export interface CenterPulseTeacherAttendanceItem {
  teacherId: string;
  teacherName: string;
  subject: string;
  attendancePercent: number;
  prevAttendancePercent: number;
  sessionsCount: number;
}

export interface CenterPulseRequestBody {
  periodStart: string;
  periodEnd: string;
  prevPeriodStart: string;
  prevPeriodEnd: string;
  currentMetrics: CenterPulseMetricsPayload;
  previousMetrics: CenterPulseMetricsPayload;
  teacherAttendanceBreakdown: CenterPulseTeacherAttendanceItem[];
}

export interface CenterPulseAiResponse {
  changesSummary: string;
  probableCause: string;
  confidenceLevel: 'عالي' | 'متوسط' | 'ضعيف';
  insufficientData: boolean;
  recommendations: Array<{
    rank: number;
    title: string;
    action: string;
    estimatedCost: string;
    expectedImpact: string;
    supportingMetric: string;
  }>;
  nextMonthMetric: {
    metricKey: string;
    metricLabel: string;
    targetValue: string;
    rationale: string;
  };
}

function clampNum(val: unknown, max = 100000000): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.round(n * 100) / 100);
}

function parsePulseMetrics(raw: unknown): CenterPulseMetricsPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  return {
    attendancePercent: Math.min(100, clampNum(o.attendancePercent, 100)),
    attendedCount: Math.round(clampNum(o.attendedCount, 1000000)),
    totalSessions: Math.round(clampNum(o.totalSessions, 1000000)),
    homeworkPercent: Math.min(100, clampNum(o.homeworkPercent, 100)),
    examAvgPercent: Math.min(100, clampNum(o.examAvgPercent, 100)),
    newRegistrationsCount: Math.round(clampNum(o.newRegistrationsCount, 100000)),
    droppedLinksCount: Math.round(clampNum(o.droppedLinksCount, 100000)),
    tuitionAmountDue: clampNum(o.tuitionAmountDue, 100000000),
    tuitionAmountPaid: clampNum(o.tuitionAmountPaid, 100000000),
    collectionPercent: Math.min(200, clampNum(o.collectionPercent, 200)),
    cardsCount: Math.round(clampNum(o.cardsCount, 100000)),
    sessionsCount: Math.round(clampNum(o.sessionsCount, 100000)),
  };
}

export function validateCenterPulseBody(raw: unknown): CenterPulseRequestBody | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const periodStart = typeof obj.periodStart === 'string' ? obj.periodStart.trim().slice(0, 40) : '';
  const periodEnd = typeof obj.periodEnd === 'string' ? obj.periodEnd.trim().slice(0, 40) : '';
  const prevPeriodStart =
    typeof obj.prevPeriodStart === 'string' ? obj.prevPeriodStart.trim().slice(0, 40) : '';
  const prevPeriodEnd =
    typeof obj.prevPeriodEnd === 'string' ? obj.prevPeriodEnd.trim().slice(0, 40) : '';

  if (!periodStart || !periodEnd || !prevPeriodStart || !prevPeriodEnd) return null;

  const currentMetrics = parsePulseMetrics(obj.currentMetrics);
  const previousMetrics = parsePulseMetrics(obj.previousMetrics);
  if (!currentMetrics || !previousMetrics) return null;

  const teacherAttendanceBreakdown: CenterPulseTeacherAttendanceItem[] = Array.isArray(
    obj.teacherAttendanceBreakdown
  )
    ? obj.teacherAttendanceBreakdown
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .slice(0, 40)
        .map((x) => ({
          teacherId: String(x.teacherId || '').trim().slice(0, 128),
          teacherName: String(x.teacherName || '').trim().slice(0, 120),
          subject: String(x.subject || '').trim().slice(0, 100),
          attendancePercent: Math.min(100, clampNum(x.attendancePercent, 100)),
          prevAttendancePercent: Math.min(100, clampNum(x.prevAttendancePercent, 100)),
          sessionsCount: Math.round(clampNum(x.sessionsCount, 10000)),
        }))
        .filter((x) => x.teacherId.length > 0 && x.teacherName.length > 0)
    : [];

  return {
    periodStart,
    periodEnd,
    prevPeriodStart,
    prevPeriodEnd,
    currentMetrics,
    previousMetrics,
    teacherAttendanceBreakdown,
  };
}

export async function generateCenterPulseWithGemini(
  payload: CenterPulseRequestBody
): Promise<CenterPulseAiResponse> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new GeminiCenterAssistantError(
      'مفتاح GEMINI_API_KEY غير متاح على الخادم.',
      503
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const systemInstruction = [
    'أنت المحلل التنفيذي لشاشة «نبض السنتر» لمدير مركز تعليمي.',
    'تحلل فقط الأرقام المجمعة لآخر 30 يوم مقارنة بالـ 30 يوم السابقين.',
    'القواعد الصارمة:',
    '1. ممنوع منعاً باتاً اختراع أي رقم أو نسبة أو تاريخ أو حقيقة غير موجودة في JSON المرسل.',
    '2. ممنوع منعاً باتاً تقديم أي نصيحة أو اقتراح بدون رقم محدد من البيانات يسنده (يُذكر في supportingMetric).',
    '3. ممنوع منعاً باتاً ادّعاء سبب غير ظاهر في البيانات. إذا كانت بيانات آخر 30 يوم أو الـ 30 يوم السابقين قليلة أو صفرية (مثلاً cardsCount == 0 أو sessionsCount == 0 في أي من الفترتين)، اجعل insufficientData = true و confidenceLevel = "ضعيف" وقل ذلك صراحة في probableCause.',
    '4. ممنوع ذكر أي اسم طالب أو بيانات شخصية أو مقارنة طلاب ببعض.',
    'ارجع 4 أجزاء بالترتيب:',
    '1) changesSummary: اللي اتغير بالأرقام مقارنة بالـ 30 يوم السابقين.',
    '2) probableCause + confidenceLevel (عالي / متوسط / ضعيف) + insufficientData.',
    '3) recommendations: 3 اقتراحات مرتبة، كل واحد يتضمن rank, title, action, estimatedCost, expectedImpact, supportingMetric.',
    '4) nextMonthMetric: رقم واحد يتابعه المدير الشهر الجاي.',
  ].join('\n');

  const promptText = `حلل نبض السنتر بناءً على البيانات الإجمالية التالية فقط:\n${JSON.stringify(
    payload,
    null,
    2
  )}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: promptText,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          changesSummary: { type: Type.STRING },
          probableCause: { type: Type.STRING },
          confidenceLevel: {
            type: Type.STRING,
            enum: ['عالي', 'متوسط', 'ضعيف'],
          },
          insufficientData: { type: Type.BOOLEAN },
          recommendations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                rank: { type: Type.NUMBER },
                title: { type: Type.STRING },
                action: { type: Type.STRING },
                estimatedCost: { type: Type.STRING },
                expectedImpact: { type: Type.STRING },
                supportingMetric: { type: Type.STRING },
              },
              required: [
                'rank',
                'title',
                'action',
                'estimatedCost',
                'expectedImpact',
                'supportingMetric',
              ],
            },
          },
          nextMonthMetric: {
            type: Type.OBJECT,
            properties: {
              metricKey: { type: Type.STRING },
              metricLabel: { type: Type.STRING },
              targetValue: { type: Type.STRING },
              rationale: { type: Type.STRING },
            },
            required: ['metricKey', 'metricLabel', 'targetValue', 'rationale'],
          },
        },
        required: [
          'changesSummary',
          'probableCause',
          'confidenceLevel',
          'insufficientData',
          'recommendations',
          'nextMonthMetric',
        ],
      },
    },
  });

  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new GeminiCenterAssistantError('لم يرجع نموذج الذكاء الاصطناعي استجابة.', 502);
  }

  let parsed: Partial<CenterPulseAiResponse>;
  try {
    parsed = JSON.parse(rawText) as Partial<CenterPulseAiResponse>;
  } catch {
    throw new GeminiCenterAssistantError('استجابة نموذج الذكاء الاصطناعي غير صالحة.', 502);
  }

  const confidenceLevel: 'عالي' | 'متوسط' | 'ضعيف' =
    parsed.confidenceLevel === 'عالي' ||
    parsed.confidenceLevel === 'متوسط' ||
    parsed.confidenceLevel === 'ضعيف'
      ? parsed.confidenceLevel
      : 'ضعيف';

  const recs = (Array.isArray(parsed.recommendations) ? parsed.recommendations : [])
    .slice(0, 3)
    .map((r, i) => ({
      rank: i + 1,
      title: String(r?.title || `اقتراح ${i + 1}`).trim().slice(0, 190) || `اقتراح ${i + 1}`,
      action:
        String(r?.action || 'متابعة مؤشرات آخر 30 يوم من لوحة البيانات.').trim().slice(0, 580) ||
        'متابعة الأداء.',
      estimatedCost:
        String(r?.estimatedCost || 'تكلفة إدارية/تشغيلية داخلية فقط').trim().slice(0, 220) ||
        'تكلفة تشغيلية منخفضة',
      expectedImpact:
        String(r?.expectedImpact || 'تحسن تدريجي في المؤشر').trim().slice(0, 280) ||
        'تحسن المؤشر',
      supportingMetric:
        String(
          r?.supportingMetric ||
            `الحضور ${payload.currentMetrics.attendancePercent}% · التحصيل ${payload.currentMetrics.collectionPercent}%`
        )
          .trim()
          .slice(0, 220) || `التحصيل ${payload.currentMetrics.collectionPercent}%`,
    }));

  while (recs.length < 3) {
    const idx = recs.length;
    recs.push({
      rank: idx + 1,
      title: 'استكمال تسجيل حصص وبطاقات الطلاب بانتظام',
      action: 'التأكد من تحديث attendance و enrollment_cards بعد كل حصة لتوفير بيانات مقارنة مكتملة.',
      estimatedCost: 'تكلفة إدارية فقط (بدون تكلفة مالية)',
      expectedImpact: 'رفع اكتمال بيانات المقارنة لـ 100%',
      supportingMetric: `عدد الحصص المسجلة: ${payload.currentMetrics.sessionsCount} · البطاقات: ${payload.currentMetrics.cardsCount}`,
    });
  }

  const nm = parsed.nextMonthMetric;
  return {
    changesSummary:
      String(parsed.changesSummary || 'لا تتوفر بيانات كافية للمقارنة.').trim().slice(0, 2400) ||
      'ملخص التغييرات غير متاح.',
    probableCause:
      String(
        parsed.probableCause ||
          'البيانات المسجلة خلال الفترتين غير كافية لتحديد سبب مؤكد.'
      )
        .trim()
        .slice(0, 1900) || 'البيانات غير كافية.',
    confidenceLevel,
    insufficientData: Boolean(parsed.insufficientData),
    recommendations: recs,
    nextMonthMetric: {
      metricKey: String(nm?.metricKey || 'attendancePercent').trim().slice(0, 55) || 'attendancePercent',
      metricLabel:
        String(nm?.metricLabel || 'نسبة الحضور العامة').trim().slice(0, 130) ||
        'نسبة الحضور العامة',
      targetValue:
        String(nm?.targetValue || `${payload.currentMetrics.attendancePercent}%`)
          .trim()
          .slice(0, 130) || `${payload.currentMetrics.attendancePercent}%`,
      rationale:
        String(
          nm?.rationale ||
            `بناءً على نسبة الحضور الحالية (${payload.currentMetrics.attendancePercent}%) والتحصيل (${payload.currentMetrics.collectionPercent}%).`
        )
          .trim()
          .slice(0, 480) || 'متابعة المؤشر الرئيسي للسنتر.',
    },
  };
}
