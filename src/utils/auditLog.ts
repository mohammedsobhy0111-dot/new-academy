import { doc, serverTimestamp, setDoc, type WriteBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { createDocId, type AccessRole, type AuditActionType } from '../types';

export interface AuditActorContext {
  uid: string;
  email: string;
  name: string;
  role: AccessRole;
  teacherId: string;
}

export interface AuditPayloadInput {
  action: AuditActionType;
  targetType: string;
  targetId: string;
  targetName: string;
  teacherId?: string;
  summary: string;
}

function buildAuditDocData(
  actor: AuditActorContext,
  input: AuditPayloadInput
): Record<string, unknown> {
  return {
    action: input.action,
    targetType: input.targetType.slice(0, 60),
    targetId: input.targetId.slice(0, 128),
    targetName: (input.targetName || 'سجل').slice(0, 160),
    teacherId: (input.teacherId ?? actor.teacherId ?? '').slice(0, 128),
    actorUid: actor.uid.slice(0, 128),
    actorEmail: actor.email.slice(0, 80),
    actorName: (actor.name || actor.email).slice(0, 120),
    actorRole: actor.role,
    summary: input.summary.slice(0, 300),
    createdAt: serverTimestamp(),
  };
}

export async function recordAuditLog(
  actor: AuditActorContext | undefined,
  input: AuditPayloadInput
): Promise<void> {
  if (!actor || !actor.uid || actor.uid === 'unknown') return;
  try {
    const id = createDocId('aud');
    await setDoc(doc(db, 'audit_logs', id), buildAuditDocData(actor, input));
  } catch {
    // Non-blocking audit logger
  }
}

export function attachAuditToBatch(
  batch: WriteBatch,
  actor: AuditActorContext | undefined,
  input: AuditPayloadInput
): void {
  if (!actor || !actor.uid || actor.uid === 'unknown') return;
  const id = createDocId('aud');
  batch.set(doc(db, 'audit_logs', id), buildAuditDocData(actor, input));
}
