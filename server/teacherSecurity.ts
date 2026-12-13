import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

export interface AuthorizedTeacherMeta {
  isActive: boolean;
  accessRole: 'center_admin' | 'teacher';
  teacherProfileId: string;
}

export interface ResolvedTeacherIdentity {
  uid: string;
  email: string;
  isPrimaryOwner: boolean;
  isCenterAdmin: boolean;
  boundTeacherProfileId: string;
}

// Sole initial bootstrap Top Admin until center_settings/top_admin is explicitly set/transferred
export const PRIMARY_ADMIN_EMAILS = [
  'mohammedsobhy0111@gmail.com',
  // The owner's second sign-in address. Both are his, so both get the top-admin identity.
  'mohammedsobhy752@gmail.com',
];

const MAX_VERIFY_ATTEMPTS = 5;
const LOCK_DURATION_MS = 5 * 60 * 1000;
const attemptMap = new Map<string, { failCount: number; lockUntil: number }>();

export function loadFirebaseConfig(): FirebaseAppletConfig {
  const envProjectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  const envDatabaseId = (process.env.FIREBASE_DATABASE_ID || '').trim();
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
    return {
      projectId: parsed.projectId || envProjectId,
      firestoreDatabaseId: parsed.firestoreDatabaseId || envDatabaseId || undefined,
    };
  }
  return {
    projectId: envProjectId,
    firestoreDatabaseId: envDatabaseId || undefined,
  };
}

export function getFirebaseAdminAuth() {
  const cfg = loadFirebaseConfig();
  const adminApp = getApps().length
    ? getApp()
    : initializeApp({ projectId: cfg.projectId });
  return { adminAuth: getAuth(adminApp), firebaseConfig: cfg };
}

export function emailToTeacherDocId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/@/g, '_at_')
    .replace(/\./g, '_dot_')
    .replace(/\+/g, '_plus_');
}

export async function isCallerTopAdminViaRest(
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
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    });
    if (resp.ok) {
      const docData = (await resp.json()) as {
        fields?: {
          topAdminEmail?: { stringValue?: string };
        };
      };
      const configured = (docData?.fields?.topAdminEmail?.stringValue || '').trim().toLowerCase();
      if (configured.length > 0) {
        return configured === email;
      }
      return PRIMARY_ADMIN_EMAILS.includes(email);
    }
    if (resp.status === 404) {
      return PRIMARY_ADMIN_EMAILS.includes(email);
    }
    if (resp.status !== 403) {
      console.warn(`Firestore REST top_admin check returned ${resp.status}`);
    }
    return false;
  } catch (err) {
    console.warn('Firestore REST top_admin check network error:', err);
    return false;
  }
}

export async function getAuthorizedTeacherMetaViaRest(
  email: string,
  bearerToken: string,
  cfg: FirebaseAppletConfig
): Promise<AuthorizedTeacherMeta | null> {
  const dbId = encodeURIComponent(cfg.firestoreDatabaseId || '(default)');
  const docId = encodeURIComponent(emailToTeacherDocId(email));
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${dbId}/documents/authorized_teachers/${docId}`;

  const resp = await fetch(url, {
    headers: {
      Authorization: `Bearer ${bearerToken}`,
    },
  });

  if (!resp.ok) {
    if (resp.status !== 404 && resp.status !== 403) {
      console.warn(`Firestore REST authorized_teachers check returned ${resp.status}`);
    }
    return null;
  }
  const docData = (await resp.json()) as {
    fields?: {
      isActive?: { booleanValue?: boolean };
      accessRole?: { stringValue?: string };
      teacherProfileId?: { stringValue?: string };
    };
  };
  const fields = docData?.fields;
  if (!fields || fields.isActive?.booleanValue !== true) {
    return null;
  }

  const profileId = fields.teacherProfileId?.stringValue || '';
  const rawRole = fields.accessRole?.stringValue;
  const accessRole: 'center_admin' | 'teacher' =
    rawRole === 'center_admin' || (!rawRole && !profileId) ? 'center_admin' : 'teacher';

  return {
    isActive: true,
    accessRole,
    teacherProfileId: profileId,
  };
}

export interface PasscodeRecordViaRest {
  isEnabled: boolean;
  salt: string;
  passwordHash: string;
}

export async function getTeacherPasscodeViaRest(
  email: string,
  bearerToken: string,
  cfg: FirebaseAppletConfig
): Promise<{ status: 'ok'; record: PasscodeRecordViaRest } | { status: 'missing' } | { status: 'error'; httpStatus: number }> {
  const dbId = encodeURIComponent(cfg.firestoreDatabaseId || '(default)');
  const docId = encodeURIComponent(emailToTeacherDocId(email));
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${dbId}/documents/teacher_passcodes/${docId}`;

  const resp = await fetch(url, {
    headers: {
      Authorization: `Bearer ${bearerToken}`,
    },
  });

  if (resp.status === 404) {
    return { status: 'missing' };
  }
  if (!resp.ok) {
    return { status: 'error', httpStatus: resp.status };
  }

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

  if (!isEnabled || !salt || !passwordHash) {
    return { status: 'missing' };
  }
  return { status: 'ok', record: { isEnabled, salt, passwordHash } };
}

export function hashPasswordScrypt(password: string): { salt: string; passwordHash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, passwordHash };
}

export function verifyPasswordScrypt(password: string, salt: string, expectedHashHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function checkVerifyRateLimit(email: string): { blocked: boolean; remainingSeconds: number } {
  const entry = attemptMap.get(email);
  if (!entry) return { blocked: false, remainingSeconds: 0 };
  const now = Date.now();
  if (entry.lockUntil > now) {
    return {
      blocked: true,
      remainingSeconds: Math.max(1, Math.ceil((entry.lockUntil - now) / 1000)),
    };
  }
  if (entry.lockUntil && entry.lockUntil <= now) {
    attemptMap.delete(email);
  }
  return { blocked: false, remainingSeconds: 0 };
}

export function recordVerifyFailure(email: string): { locked: boolean; attemptsRemaining: number } {
  const prev = attemptMap.get(email) || { failCount: 0, lockUntil: 0 };
  const nextCount = prev.failCount + 1;
  if (nextCount >= MAX_VERIFY_ATTEMPTS) {
    attemptMap.set(email, { failCount: nextCount, lockUntil: Date.now() + LOCK_DURATION_MS });
    return { locked: true, attemptsRemaining: 0 };
  }
  attemptMap.set(email, { failCount: nextCount, lockUntil: 0 });
  return { locked: false, attemptsRemaining: MAX_VERIFY_ATTEMPTS - nextCount };
}

export function clearVerifyFailures(email: string): void {
  attemptMap.delete(email);
}

export async function verifyTeacherBearerToken(
  authHeader: string
): Promise<
  | { ok: true; identity: ResolvedTeacherIdentity; bearerToken: string; cfg: FirebaseAppletConfig }
  | { ok: false; status: number; error: string }
> {
  if (!authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'مطلوب تسجيل دخول المعلم أولاً.' };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return { ok: false, status: 401, error: 'رمز التحقق غير موجود.' };
  }

  const { adminAuth, firebaseConfig } = getFirebaseAdminAuth();
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    if (!decoded.email_verified || !email) {
      return { ok: false, status: 403, error: 'يرجى التحقق من البريد الإلكتروني لحساب المعلم.' };
    }

    const isOwner =
      PRIMARY_ADMIN_EMAILS.includes(email) || (await isCallerTopAdminViaRest(email, token, firebaseConfig));
    if (isOwner) {
      return {
        ok: true,
        bearerToken: token,
        cfg: firebaseConfig,
        identity: {
          uid: decoded.uid,
          email,
          isPrimaryOwner: true,
          isCenterAdmin: true,
          boundTeacherProfileId: '',
        },
      };
    }

    const meta = await getAuthorizedTeacherMetaViaRest(email, token, firebaseConfig);
    if (!meta) {
      return { ok: false, status: 403, error: 'هذا الحساب غير مصرح له بإدارة بوابة المعلمين.' };
    }

    return {
      ok: true,
      bearerToken: token,
      cfg: firebaseConfig,
      identity: {
        uid: decoded.uid,
        email,
        isPrimaryOwner: false,
        isCenterAdmin: meta.accessRole === 'center_admin',
        boundTeacherProfileId: meta.teacherProfileId,
      },
    };
  } catch {
    return { ok: false, status: 401, error: 'انتهت صلاحية الجلسة، يرجى إعادة المحاولة.' };
  }
}
