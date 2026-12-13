import React from 'react';
import { Mic } from 'lucide-react';

interface ParentVoiceNotePlayerProps {
  base64?: string | null;
  mime?: string | null;
  seconds?: number | null;
  teacherName?: string | null;
}

/**
 * Plays a short voice note the teacher recorded for this guardian.
 * The audio lives inside the same enrollment card the report page already reads,
 * so it needs no extra permission and works on the signed-out report link.
 */
export const ParentVoiceNotePlayer: React.FC<ParentVoiceNotePlayerProps> = ({
  base64,
  mime,
  seconds,
  teacherName,
}) => {
  if (!base64) return null;

  const src = `data:${mime || 'audio/webm'};base64,${base64}`;

  return (
    <section className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2.5 print:hidden">
      <div className="flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center shrink-0">
          <Mic className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <p className="text-[11px] font-bold text-[#8A641E]">رسالة صوتية من المعلم</p>
          <p className="text-sm font-bold text-[#0F1E2E]">
            {teacherName ? `من ${teacherName}` : 'من معلم المادة'}
            {typeof seconds === 'number' && seconds > 0 ? ` · ${seconds} ثانية` : ''}
          </p>
        </div>
      </div>
      <audio controls preload="none" src={src} className="w-full h-10" />
    </section>
  );
};
