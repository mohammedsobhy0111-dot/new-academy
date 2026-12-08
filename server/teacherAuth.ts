import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

interface TeacherCredentialRecord {
  teacherId: string;
  salt: string;
  hash: string;
  updatedAt: string;
}

const AUTH_STORE_PATH = path.resolve(process.cwd(), '.teacher_auth.json');
const SESSION_KEY = process.env.SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET).digest()
  : crypto.randomBytes(32);

function isValidTeacherId(teacherId: string): boolean {
  return (
    typeof teacherId === 'string' &&
    teacherId.length >= 1 &&
    teacherId.length <= 128 &&
    /^[a-zA-Z0-9_-]+$/.test(teacherId)
  );
}

function readStore(): Record<string, TeacherCredentialRecord> {
  try {
    if (!fs.existsSync(AUTH_STORE_PATH)) {
      return {};
    }
    const raw = fs.readFileSync(AUTH_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, TeacherCredentialRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store: Record<string, TeacherCredentialRecord>): void {
  fs.writeFileSync(AUTH_STORE_PATH, JSON.stringify(store, null, 2), {
    mode: 0o600,
  });
}

export function getConfiguredTeacherPasscodeIds(): string[] {
  const store = readStore();
  return Object.keys(store);
}

export function setTeacherPasscode(teacherId: string, password: string): void {
  if (!isValidTeacherId(teacherId)) {
    throw new Error('معرّف المعلم غير صالح.');
  }
  const trimmed = password.trim();
  if (trimmed.length < 4 || trimmed.length > 64) {
    throw new Error('يجب أن تتراوح كلمة مرور المعلم بين 4 و 64 حرفاً.');
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(trimmed, salt, 64).toString('hex');
  const store = readStore();
  store[teacherId] = {
    teacherId,
    salt,
    hash,
    updatedAt: new Date().toISOString(),
  };
  writeStore(store);
}

export function removeTeacherPasscode(teacherId: string): void {
  if (!isValidTeacherId(teacherId)) {
    throw new Error('معرّف المعلم غير صالح.');
  }
  const store = readStore();
  if (store[teacherId]) {
    delete store[teacherId];
    writeStore(store);
  }
}

export function verifyTeacherPasscode(
  teacherId: string,
  password: string
): { valid: boolean; token?: string; expiresAt?: number; error?: string } {
  if (!isValidTeacherId(teacherId)) {
    return { valid: false, error: 'معرّف المعلم غير صالح.' };
  }
  const store = readStore();
  const record = store[teacherId];
  if (!record) {
    return {
      valid: false,
      error: 'لم يتم تعيين كلمة مرور لهذا المعلم بعد. تواصل مع مشرف السنتر.',
    };
  }

  const trimmed = password.trim();
  if (!trimmed) {
    return { valid: false, error: 'يرجى إدخال كلمة المرور.' };
  }

  const derived = crypto.scryptSync(trimmed, record.salt, 64);
  const expected = Buffer.from(record.hash, 'hex');
  if (derived.length !== expected.length || !crypto.timingSafeEqual(derived, expected)) {
    return { valid: false, error: 'كلمة المرور غير صحيحة.' };
  }

  const expiresAt = Date.now() + 1000 * 60 * 60 * 8;
  const payload = Buffer.from(JSON.stringify({ teacherId, expiresAt })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_KEY).update(payload).digest('base64url');
  return {
    valid: true,
    token: `${payload}.${sig}`,
    expiresAt,
  };
}
