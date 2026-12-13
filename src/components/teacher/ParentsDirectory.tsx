import React, { useMemo, useState } from 'react';
import { MessageCircle, Phone, Search, Users, UserCheck, UserMinus, Sparkles } from 'lucide-react';
import {
  buildWhatsAppUrl,
  type CenterWhatsAppConfig,
  type ClassSession,
  type Student,
} from '../../types';
import { ProspectsReferralsManager } from '../ReferralsFeature';

type ParentsTab = 'active' | 'former' | 'candidate';

interface ParentsDirectoryProps {
  students: Student[];
  sessions: ClassSession[];
  whatsAppConfig?: CenterWhatsAppConfig;
  ownerId: string;
  teacherId?: string | null;
  isCenterAdmin: boolean;
  onGoToStudents: () => void;
}

interface GuardianGroup {
  key: string;
  parentName: string;
  parentPhone: string;
  students: { student: Student; lastAttendanceDays: number | null }[];
  activeCount: number;
}

const STALE_DAYS = 45;

const normalizePhoneKey = (raw?: string): string => (raw || '').replace(/[^\d]/g, '');

export const ParentsDirectory: React.FC<ParentsDirectoryProps> = ({
  students,
  sessions,
  whatsAppConfig,
  ownerId,
  teacherId,
  isCenterAdmin,
  onGoToStudents,
}) => {
  const [tab, setTab] = useState<ParentsTab>('active');
  const [query, setQuery] = useState('');

  const guardians = useMemo<GuardianGroup[]>(() => {
    const lastSeenByStudent = new Map<string, number>();
    const today = Date.now();
    sessions.forEach((session) => {
      const day = Date.parse(session.sessionDate);
      if (Number.isNaN(day)) return;
      session.entries.forEach((entry) => {
        if (entry.attendance !== 'حضر' && entry.attendance !== 'اعتذر') return;
        const previous = lastSeenByStudent.get(entry.studentId);
        if (previous === undefined || day > previous) lastSeenByStudent.set(entry.studentId, day);
      });
    });

    const groups = new Map<string, GuardianGroup>();
    students.forEach((student) => {
      const phoneKey = normalizePhoneKey(student.parentPhone);
      const nameKey = (student.parentName || '').trim();
      if (!phoneKey && !nameKey) return;
      const key = phoneKey ? `p:${phoneKey}` : `n:${nameKey}`;
      const lastSeen = lastSeenByStudent.get(student.id);
      const lastAttendanceDays =
        lastSeen === undefined ? null : Math.max(0, Math.floor((today - lastSeen) / 86400000));
      const bucket =
        groups.get(key) ||
        ({
          key,
          parentName: (student.parentName || '').trim() || 'ولي أمر',
          parentPhone: (student.parentPhone || '').trim(),
          students: [],
          activeCount: 0,
        } as GuardianGroup);
      bucket.students.push({ student, lastAttendanceDays });
      const isActive =
        lastAttendanceDays !== null && lastAttendanceDays <= STALE_DAYS;
      if (isActive) bucket.activeCount += 1;
      if (!bucket.parentPhone && student.parentPhone) bucket.parentPhone = student.parentPhone.trim();
      if ((!bucket.parentName || bucket.parentName === 'ولي أمر') && nameKey) bucket.parentName = nameKey;
      groups.set(key, bucket);
    });

    return Array.from(groups.values()).sort((a, b) =>
      a.parentName.localeCompare(b.parentName, 'ar')
    );
  }, [students, sessions]);

  const activeGuardians = guardians.filter((g) => g.activeCount > 0);
  const formerGuardians = guardians.filter((g) => g.activeCount === 0);

  const filtered = useMemo(() => {
    const list = tab === 'active' ? activeGuardians : formerGuardians;
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (group) =>
        group.parentName.toLowerCase().includes(q) ||
        group.parentPhone.includes(q) ||
        group.students.some(
          (item) =>
            item.student.fullName.toLowerCase().includes(q) ||
            (item.student.studentCode || '').toLowerCase().includes(q)
        )
    );
  }, [tab, activeGuardians, formerGuardians, query]);

  const tabs: { id: ParentsTab; label: string; count?: number; icon: React.ReactNode }[] = [
    { id: 'active', label: 'ولي أمر فعلي', count: activeGuardians.length, icon: <UserCheck className="w-4 h-4" /> },
    { id: 'former', label: 'ولي أمر سابق', count: formerGuardians.length, icon: <UserMinus className="w-4 h-4" /> },
    { id: 'candidate', label: 'ولي أمر مرشح', icon: <Sparkles className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-white border border-[#E5E0D5] rounded-2xl p-2.5">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`p-3.5 rounded-xl border text-right flex items-center justify-between transition-all cursor-pointer ${
              tab === item.id
                ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
            }`}
          >
            <span className="flex items-center gap-2 text-sm font-bold">
              <span className={tab === item.id ? 'text-[#F5D08A]' : 'text-[#9E7221]'}>{item.icon}</span>
              {item.label}
            </span>
            {item.count !== undefined && (
              <span
                className={`text-xs font-bold tabular-nums px-2 py-0.5 rounded-lg ${
                  tab === item.id ? 'bg-white/15 text-white' : 'bg-white text-[#0F1E2E]'
                }`}
              >
                {item.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === 'candidate' ? (
        <ProspectsReferralsManager
          ownerId={ownerId}
          teacherId={teacherId || null}
          isCenterAdmin={isCenterAdmin}
          onGoToStudents={onGoToStudents}
        />
      ) : (
        <div className="space-y-4">
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[#0F1E2E]">
                <Users className="w-5 h-5 text-[#9E7221]" />
                <h3 className="font-display text-lg font-bold">
                  {tab === 'active' ? 'أولياء أمور الطلاب الحاليين' : 'أولياء أمور طلاب سابقين'}
                </h3>
              </div>
              <div className="relative">
                <Search className="w-4 h-4 text-[#94A3B8] absolute top-2.5 right-3" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="بحث بالاسم أو الموبايل أو كود الطالب"
                  className="pr-9 pl-3 py-2 w-72 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
                />
              </div>
            </div>
            <p className="text-[11px] text-[#64748B] leading-relaxed">
              {tab === 'active'
                ? `ولي الأمر الفعلي = عنده طالب بحضور خلال آخر ${STALE_DAYS} يوماً.`
                : `ولي الأمر السابق = الطالب موجود في السنتر لكن بدون أي حضور خلال آخر ${STALE_DAYS} يوماً.`}
            </p>
          </div>

          {filtered.length === 0 ? (
            <div className="bg-white border border-dashed border-[#D8D1C4] rounded-2xl p-8 text-center text-sm text-[#64748B]">
              {query.trim()
                ? 'لا يوجد ولي أمر مطابق لبحثك.'
                : tab === 'active'
                ? 'لا يوجد أولياء أمور فعليون بعد. يظهرون هنا بمجرد تسجيل حضور الطالب في حصة.'
                : 'لا يوجد أولياء أمور سابقون حالياً.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {filtered.map((group) => (
                <div
                  key={group.key}
                  className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-bold text-[#0F1E2E]">{group.parentName}</p>
                      <p className="text-xs text-[#64748B] flex items-center gap-1.5 mt-0.5" dir="ltr">
                        <Phone className="w-3.5 h-3.5 text-[#9E7221]" />
                        <span className="tabular-nums">{group.parentPhone || 'بدون رقم'}</span>
                      </p>
                    </div>
                    {group.parentPhone && (
                      <a
                        href={buildWhatsAppUrl(
                          group.parentPhone,
                          `أهلاً ${group.parentName}، تواصل من سنتر نيو أكاديمي بخصوص ${group.students
                            .map((item) => item.student.fullName)
                            .join(' و ')}.`,
                          whatsAppConfig
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#ECFDF5] border border-[#A7F3D0] text-[#0D6E52] text-xs font-bold rounded-lg whitespace-nowrap"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        واتساب
                      </a>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    {group.students.map((item) => (
                      <div
                        key={item.student.id}
                        className="flex items-center justify-between gap-2 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl px-3 py-2"
                      >
                        <div className="text-xs">
                          <span className="font-bold text-[#0F1E2E]">{item.student.fullName}</span>
                          <span className="text-[#64748B]"> · #{item.student.studentCode}</span>
                          <span className="block text-[10px] text-[#64748B]">
                            {item.student.gradeLevel} · {item.student.groupName}
                          </span>
                        </div>
                        <span className="text-[10px] text-[#64748B] tabular-nums whitespace-nowrap">
                          {item.lastAttendanceDays === null
                            ? 'لا يوجد حضور'
                            : `آخر حضور ${item.lastAttendanceDays === 0 ? 'اليوم' : `منذ ${item.lastAttendanceDays} يوم`}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
