import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

interface ApiResponse {
  status(code: number): ApiResponse;
  json(data: unknown): void;
  setHeader(name: string, value: string): void;
}

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

const PRIMARY_ADMIN_EMAILS = ['mohammedsobhy0111@gmail.com'];
const MAX_VERIFY_ATTEMPTS = 5;
const LOCK_DURATION_MS = 5 * 60 * 1000;
const attemptMap = new Map<string, { failCount: number; lockUntil: number }>();

function loadConfig(): FirebaseAppletConfig {
  const envProject = (process.env.FIREBASE_PROJECT_ID || '').trim();
  const envDb = (process.env.FIREBASE_DATABASE_ID || '').trim();
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
    return {
      projectId: parsed.projectId || envProject,
      firestoreDatabaseId: parsed.firestoreDatabaseId || envDb || undefined,
    };
  }
  return {
    projectId: envProject,
    firestoreDatabaseId: envDb || undefined,
  };
}

function emailToTeacherDocId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/@/g, '_at_')
    .replace(/\./g, '_dot_')
    .replace(/\+/g, '_plus_');
}

async function isCallerTopAdminViaRest(
  email: string,
  bearerToken: string,
  cfg: FirebaseAppletConfig
): Promise<boolean> {
  const dbId = encodeURIComponent(cfg.firestoreDatabaseId || '(default)');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${dbId}/documents/center_settings/top_admin`;
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${bearerToken}` },
    });
    if (resp.ok) {
      const data = (await resp.json()) as {
        fields?: { topAdminEmail?: { stringValue?: string } };
      };
      const configured = (data?.fields?.topAdminEmail?.stringValue || '').trim().toLowerCase();
      if (configured.length > 0) return configured === email;
      return PRIMARY_ADMIN_EMAILS.includes(email);
    }
    if (resp.status === 404) {
      return PRIMARY_ADMIN_EMAILS.includes(email);
    }
    return false;
  } catch {
    return false;
  }
}

async function getAuthorizedTeacherMetaViaRest(
  email: string,
  bearerToken: string,
  cfg: FirebaseAppletConfig
): Promise<{ accessRole: 'center_admin' | 'teacher'; teacherProfileId: string } | null> {
  const dbId = encodeURIComponent(cfg.firestoreDatabaseId || '(default)');
  const docId = encodeURIComponent(emailToTeacherDocId(email));
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${dbId}/documents/authorized_teachers/${docId}`;
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${bearerToken}` },
  });
  if (!resp.ok) return null;
  const docData = (await resp.json()) as {
    fields?: {
      isActive?: { booleanValue?: boolean };
      accessRole?: { stringValue?: string };
      teacherProfileId?: { stringValue?: string };
    };
  };
  const fields = docData?.fields;
  if (!fields || fields.isActive?.booleanValue !== true) return null;
  const profileId = fields.teacherProfileId?.stringValue || '';
  const rawRole = fields.accessRole?.stringValue;
  const accessRole: 'center_admin' | 'teacher' =
    rawRole === 'center_admin' || (!rawRole && !profileId) ? 'center_admin' : 'teacher';
  return { accessRole, teacherProfileId: profileId };
}

async function getPasscodeViaRest(
  email: string,
  bearerToken: string,
  cfg: FirebaseAppletConfig
): Promise<
  | { status: 'ok'; salt: string; passwordHash: string }
  | { status: 'missing' }
  | { status: 'error' }
> {
  const dbId = encodeURIComponent(cfg.firestoreDatabaseId || '(default)');
  const docId = encodeURIComponent(emailToTeacherDocId(email));
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${dbId}/documents/teacher_passcodes/${docId}`;
  const resp = await fetch(url, {
    headers: { Authorization: `Bearer ${bearerToken}` },
  });
  if (resp.status === 404) return { status: 'missing' };
  if (!resp.ok) return { status: 'error' };
  const docData = (await resp.json()) as {
    fields?: {
      isEnabled?: { booleanValue?: boolean };
      salt?: { stringValue?: string };
      passwordHash?: { stringValue?: string };
    };
  };
  const fields = docData?.fields;
  const isEnabled = Boolean(fields?.isEnabled?.booleanValue === true);
  const salt = fields?.salt?.stringValue || '';
  const passwordHash = fields?.passwordHash?.stringValue || '';
  if (!isEnabled || !salt || !passwordHash) return { status: 'missing' };
  return { status: 'ok', salt, passwordHash };
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  const rawAction = req.query?.action;
  const action = Array.isArray(rawAction) ? rawAction[0] : rawAction || '';
  const rawAuth = req.headers.authorization;
  const authHeader = Array.isArray(rawAuth) ? rawAuth[0] || '' : rawAuth || '';

  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'مطلوب تسجيل دخول المعلم أولاً.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'رمز التحقق غير موجود.' });
    return;
  }

  const cfg = loadConfig();
  const adminApp = getApps().length ? getApp() : initializeApp({ projectId: cfg.projectId });
  const adminAuth = getAuth(adminApp);

  let email = '';
  let isPrimaryOwner = false;
  let isCenterAdmin = false;
  let boundTeacherProfileId = '';

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    if (!decoded.email_verified || !email) {
      res.status(403).json({ error: 'يرجى التحقق من البريد الإلكتروني لحساب المعلم.' });
      return;
    }

    isPrimaryOwner = await isCallerTopAdminViaRest(email, token, cfg);
    if (isPrimaryOwner) {
      isCenterAdmin = true;
    } else {
      const meta = await getAuthorizedTeacherMetaViaRest(email, token, cfg);
      if (!meta) {
        res.status(403).json({ error: 'هذا الحساب غير مصرح له بإدارة بوابة المعلمين.' });
        return;
      }
      isCenterAdmin = meta.accessRole === 'center_admin';
      boundTeacherProfileId = meta.teacherProfileId;
    }
  } catch {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى إعادة المحاولة.' });
    return;
  }

  if (action === 'me' && req.method === 'GET') {
    res.status(200).json({
      email,
      isPrimaryOwner,
      isCenterAdmin,
      boundTeacherProfileId: boundTeacherProfileId || null,
    });
    return;
  }

  if (action === 'password-status' && req.method === 'GET') {
    const passcodeRes = await getPasscodeViaRest(email, token, cfg);
    if (passcodeRes.status === 'error') {
      res.status(503).json({ error: 'تعذر التحقق من حالة كلمة مرور الأمان، أعد المحاولة.' });
      return;
    }
    res.status(200).json({ required: passcodeRes.status === 'ok' });
    return;
  }

  if (action === 'hash-password' && req.method === 'POST') {
    if (!isPrimaryOwner) {
      res.status(403).json({ error: 'هذا الإجراء متاح فقط لصاحب الإدارة العليا.' });
      return;
    }
    const body = (req.body || {}) as { password?: unknown };
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'يجب أن تتكون كلمة المرور من 6 أحرف أو أرقام على الأقل.' });
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
    res.status(200).json({ salt, passwordHash });
    return;
  }

  if (action === 'verify-password' && req.method === 'POST') {
    const now = Date.now();
    const rateEntry = attemptMap.get(email);
    if (rateEntry && rateEntry.lockUntil > now) {
      const waitSec = Math.max(1, Math.ceil((rateEntry.lockUntil - now) / 1000));
      res.status(429).json({
        error: `تم تجاوز عدد المحاولات المسموح به. يرجى الانتظار ${waitSec} ثانية ثم المحاولة مجدداً.`,
      });
      return;
    }

    const body = (req.body || {}) as { password?: unknown };
    const password = typeof body.password === 'string' ? body.password : '';
    if (!password || password.length > 128) {
      res.status(400).json({ error: 'يرجى إدخال كلمة مرور الأمان.' });
      return;
    }

    const passcodeRes = await getPasscodeViaRest(email, token, cfg);
    if (passcodeRes.status === 'error') {
      res.status(503).json({ error: 'تعذر قراءة سجل كلمة المرور، أعد المحاولة.' });
      return;
    }
    if (passcodeRes.status === 'missing') {
      res.status(200).json({ ok: true, required: false });
      return;
    }

    const derived = crypto.scryptSync(password, passcodeRes.salt, 64);
    const expected = Buffer.from(passcodeRes.passwordHash, 'hex');
    const valid = derived.length === expected.length && crypto.timingSafeEqual(derived, expected);

    if (!valid) {
      const prevCount = rateEntry && rateEntry.lockUntil <= now ? rateEntry.failCount : 0;
      const nextCount = prevCount + 1;
      if (nextCount >= MAX_VERIFY_ATTEMPTS) {
        attemptMap.set(email, { failCount: nextCount, lockUntil: now + LOCK_DURATION_MS });
        res.status(403).json({
          error: 'تم قفل التحقق مؤقتاً لمدة 5 دقائق بسبب تكرار كلمة المرور الخاطئة.',
        });
      } else {
        attemptMap.set(email, { failCount: nextCount, lockUntil: 0 });
        res.status(403).json({
          error: `كلمة مرور الأمان غير صحيحة (متبقي ${MAX_VERIFY_ATTEMPTS - nextCount} محاولات).`,
        });
      }
      return;
    }

    attemptMap.delete(email);
    res.status(200).json({ ok: true, required: true });
    return;
  }

  res.status(404).json({ error: 'Unknown action or method' });
}
