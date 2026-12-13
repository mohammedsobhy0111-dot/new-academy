import React, { useCallback, useEffect, useRef, useState } from 'react';
import { deleteField, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { AlertCircle, Check, Loader2, Mic, Square, Trash2 } from 'lucide-react';
import { db } from '../../firebase';

const MAX_SECONDS = 60;
const MAX_BASE64_CHARS = 700000;

interface ParentVoiceNoteRecorderProps {
  /** Firestore document id of the student's enrollment card (same doc the parent report reads). */
  cardId: string | null;
  teacherName?: string;
}

interface SavedNote {
  base64: string;
  mime: string;
  seconds: number;
}

interface DraftNote {
  dataUrl: string;
  base64: string;
  mime: string;
  seconds: number;
}

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c)) return c;
    } catch {
      // ignore
    }
  }
  return '';
}

/**
 * Lets the teacher record a short voice note for the guardian and stores it inside the
 * student's enrollment card, so the parent report page can play it without a sign-in.
 */
export const ParentVoiceNoteRecorder: React.FC<ParentVoiceNoteRecorderProps> = ({
  cardId,
  teacherName,
}) => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedNote | null>(null);
  const [draft, setDraft] = useState<DraftNote | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const stopTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (stopTimerRef.current !== null) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
  }, []);

  const releaseStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!cardId) {
      setSaved(null);
      return () => {
        cancelled = true;
      };
    }
    setLoading(true);
    getDoc(doc(db, 'enrollment_cards', cardId))
      .then((snap) => {
        if (cancelled) return;
        const data = (snap.exists() ? snap.data() : {}) as Record<string, unknown>;
        const b64 = typeof data.voiceNoteBase64 === 'string' ? data.voiceNoteBase64 : '';
        setSaved(
          b64
            ? {
                base64: b64,
                mime: typeof data.voiceNoteMime === 'string' ? data.voiceNoteMime : 'audio/webm',
                seconds: typeof data.voiceNoteSeconds === 'number' ? data.voiceNoteSeconds : 0,
              }
            : null
        );
      })
      .catch(() => {
        if (!cancelled) setSaved(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cardId]);

  useEffect(
    () => () => {
      clearTimers();
      releaseStream();
    },
    [clearTimers, releaseStream]
  );

  const finishRecording = useCallback(() => {
    clearTimers();
    setRecording(false);
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') rec.stop();
  }, [clearTimers]);

  const startRecording = useCallback(async () => {
    setError(null);
    setStatus(null);
    setDraft(null);
    if (!cardId) {
      setError('لا يوجد رابط ولي أمر لهذا الطالب بعد.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = pickMimeType();
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 24000 }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorderRef.current = rec;

      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const type = rec.mimeType || mime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type });
        const seconds = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
        releaseStream();
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
          if (!base64) {
            setError('تعذر تجهيز التسجيل، جرّب مرة أخرى.');
            return;
          }
          if (base64.length > MAX_BASE64_CHARS) {
            setError('التسجيل كبير جداً، سجّل رسالة أقصر (٤٠ ثانية أو أقل).');
            return;
          }
          setDraft({ dataUrl, base64, mime: type, seconds });
        };
        reader.readAsDataURL(blob);
      };

      startedAtRef.current = Date.now();
      setElapsed(0);
      rec.start();
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setElapsed(Math.min(MAX_SECONDS, Math.round((Date.now() - startedAtRef.current) / 1000)));
      }, 250);
      stopTimerRef.current = window.setTimeout(() => finishRecording(), MAX_SECONDS * 1000);
    } catch {
      releaseStream();
      setError('المتصفح لم يسمح بالوصول للميكروفون. اسمح بالميكروفون من إعدادات المتصفح وجرّب مرة أخرى.');
    }
  }, [cardId, finishRecording, releaseStream]);

  const saveDraft = useCallback(async () => {
    if (!cardId || !draft) return;
    setSaving(true);
    setError(null);
    try {
      await setDoc(
        doc(db, 'enrollment_cards', cardId),
        {
          voiceNoteBase64: draft.base64,
          voiceNoteMime: draft.mime,
          voiceNoteSeconds: draft.seconds,
          voiceNoteTeacherName: teacherName || '',
          voiceNoteUpdatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setSaved({ base64: draft.base64, mime: draft.mime, seconds: draft.seconds });
      setDraft(null);
      setStatus('تم حفظ الرسالة الصوتية، وستظهر لولي الأمر في التقرير فوراً.');
    } catch {
      setError('تعذر حفظ الرسالة الصوتية، جرّب مرة أخرى.');
    } finally {
      setSaving(false);
    }
  }, [cardId, draft, teacherName]);

  const removeSaved = useCallback(async () => {
    if (!cardId) return;
    setSaving(true);
    setError(null);
    try {
      await setDoc(
        doc(db, 'enrollment_cards', cardId),
        {
          voiceNoteBase64: deleteField(),
          voiceNoteMime: deleteField(),
          voiceNoteSeconds: deleteField(),
          voiceNoteTeacherName: deleteField(),
          voiceNoteUpdatedAt: deleteField(),
        },
        { merge: true }
      );
      setSaved(null);
      setStatus('تم حذف الرسالة الصوتية.');
    } catch {
      setError('تعذر حذف الرسالة الصوتية، جرّب مرة أخرى.');
    } finally {
      setSaving(false);
    }
  }, [cardId]);

  const currentSrc = draft?.dataUrl || (saved ? `data:${saved.mime};base64,${saved.base64}` : null);
  const currentSeconds = draft?.seconds ?? saved?.seconds ?? 0;

  return (
    <div className="inline-flex flex-col gap-1.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-bold rounded-xl hover:border-[#0B3B32] cursor-pointer"
      >
        <Mic className="w-3.5 h-3.5 text-[#9E7221]" />
        <span>{saved ? 'الرسالة الصوتية ✓' : 'رسالة صوتية لولي الأمر'}</span>
      </button>

      {open && (
        <div className="w-full max-w-md bg-white border border-[#E5E0D5] rounded-xl p-3 space-y-2">
          <p className="text-[11px] text-[#64748B] leading-relaxed">
            سجّل رسالة قصيرة (حتى ٦٠ ثانية) يسمعها ولي الأمر داخل تقرير الطالب. لا تحتاج أي إعداد إضافي.
          </p>

          {loading ? (
            <div className="flex items-center gap-2 text-xs text-[#64748B]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>جاري التحقق من الرسالة الحالية...</span>
            </div>
          ) : (
            <>
              {currentSrc && (
                <div className="space-y-1.5">
                  <audio controls src={currentSrc} className="w-full h-9" />
                  <p className="text-[11px] text-[#8A641E] font-semibold">
                    {draft ? 'تسجيل جديد لم يُحفظ بعد' : 'الرسالة المحفوظة حالياً'} · {currentSeconds} ثانية
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {!recording && !draft && (
                  <button
                    type="button"
                    onClick={() => void startRecording()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B3B32] text-white text-xs font-bold rounded-lg cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5 text-[#F5D08A]" />
                    <span>{saved ? 'تسجيل رسالة جديدة' : 'بدء التسجيل'}</span>
                  </button>
                )}

                {recording && (
                  <button
                    type="button"
                    onClick={finishRecording}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#B91C1C] text-white text-xs font-bold rounded-lg cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>إيقاف · {elapsed} ث / {MAX_SECONDS} ث</span>
                  </button>
                )}

                {draft && (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void saveDraft()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0D6E52] text-white text-xs font-bold rounded-lg disabled:opacity-50 cursor-pointer"
                    >
                      {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                      <span>حفظ الرسالة</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setDraft(null)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-bold rounded-lg disabled:opacity-50 cursor-pointer"
                    >
                      <span>إلغاء</span>
                    </button>
                  </>
                )}

                {saved && !draft && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void removeSaved()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs font-bold rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف الرسالة</span>
                  </button>
                )}
              </div>
            </>
          )}

          {error && (
            <p className="text-[11px] font-semibold text-[#B91C1C] flex items-start gap-1">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </p>
          )}
          {status && !error && (
            <p className="text-[11px] font-semibold text-[#0D6E52] flex items-start gap-1">
              <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{status}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
};
