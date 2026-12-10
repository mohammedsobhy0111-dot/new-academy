import { GoogleGenAI, Type } from '@google/genai';

export interface AbsenceMessagePayload {
  studentName: string;
  groupName?: string;
  teacherName?: string;
  absenceCount: number;
  dates: string[];
}

export class GeminiAbsenceConfigError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function validateAbsenceMessageBody(raw: unknown): AbsenceMessagePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const studentName =
    typeof obj.studentName === 'string' ? obj.studentName.trim().slice(0, 120) : '';
  const absenceCountRaw = Number(obj.absenceCount);
  const absenceCount = Number.isFinite(absenceCountRaw) ? Math.round(absenceCountRaw) : 0;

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

  return {
    studentName,
    ...(groupName ? { groupName } : {}),
    ...(teacherName ? { teacherName } : {}),
    absenceCount,
    dates,
  };
}

export async function generateAbsenceMessageWithGemini(
  payload: AbsenceMessagePayload
): Promise<{ message: string }> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new GeminiAbsenceConfigError(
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

  // Build strict input object omitting any missing fields so the model never fills blanks
  const strictData: Record<string, unknown> = {
    studentName: payload.studentName,
    absenceCount: payload.absenceCount,
    absenceDates: payload.dates,
  };
  if (payload.groupName) strictData.groupName = payload.groupName;
  if (payload.teacherName) strictData.teacherName = payload.teacherName;

  const systemInstruction = [
    'أنت كاتب رسائل متابعة مهذبة لأولياء الأمور في سنتر تعليمي.',
    'اكتب رسالة عربية قصيرة لولي الأمر من سطرين فقط حول غياب الطالب، بأسلوب محترم وهادئ ودون أي لوم أو عتاب.',
    'القواعد الإلزامية:',
    '1. اذكر أن الطالب تغيب بالعدد المرسل فقط (absenceCount) وفي التواريخ المرسلة فقط (absenceDates).',
    '2. إذا كان اسم الجروب (groupName) أو اسم المدرس (teacherName) موجوداً في البيانات فاذكره بلطف، وإذا كان ناقصاً أو غير موجود فلا تذكره ولا تخمنه أبداً.',
    '3. اطلب المتابعة والتواصل للاطمئنان على الطالب بأسلوب راقٍ بدون أي لوم.',
    '4. اجعل الرسالة سطرين قصيرين فقط.',
    '5. ممنوع منعاً باتاً اختراع أي رقم أو تاريخ أو معلومة غير موجودة في البيانات المرسلة.',
    '6. ممنوع منعاً باتاً ذكر أي شيء يخص الفلوس أو المصاريف أو الدرجات أو الامتحانات.',
  ].join('\n');

  const promptText = `اكتب رسالة ولي الأمر من سطرين فقط بناءً على البيانات التالية حصراً:\n${JSON.stringify(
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
            description: 'رسالة عربية مهذبة من سطرين لولي الأمر بدون لوم وبلا ذكر درجات أو ماليات.',
          },
        },
        required: ['message'],
      },
    },
  });

  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new GeminiAbsenceConfigError('لم يرجع نموذج الذكاء الاصطناعي رسالة.', 502);
  }

  let parsed: { message?: unknown };
  try {
    parsed = JSON.parse(rawText) as { message?: unknown };
  } catch {
    throw new GeminiAbsenceConfigError('استجابة نموذج الذكاء الاصطناعي غير صالحة.', 502);
  }

  const cleanLines =
    typeof parsed.message === 'string'
      ? parsed.message
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 2)
      : [];

  const message = cleanLines.join('\n').trim().slice(0, 1200);
  if (!message) {
    throw new GeminiAbsenceConfigError('الرسالة المولدة فارغة.', 502);
  }

  return { message };
}
