import React, { useMemo, useState } from 'react';
import { Phone, Search, Users } from 'lucide-react';
import type { Student, StudentTeacherLink } from '../../types';
import { studentBelongsToTeacher } from '../../types';

interface QuickTeacherStudentsProps {
  teacherId: string;
  teacherName: string;
  teacherSubject?: string;
  students: Student[];
  studentLinks: StudentTeacherLink[];
  loading?: boolean;
}

/**
 * Fast door to one teacher's roster: no month, no filters, just a search box
 * that matches the student code, name, phone, guardian phone, grade or group.
 */
export const QuickTeacherStudents: React.FC<QuickTeacherStudentsProps> = ({
  teacherId,
  teacherName,
  teacherSubject,
  students,
  studentLinks,
  loading = false,
}) => {
  const [query, setQuery] = useState('');

  const roster = useMemo(
    () => students.filter((s) => studentBelongsToTeacher(s, teacherId, studentLinks)),
    [students, studentLinks, teacherId]
  );

  const normalized = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    if (!normalized) return roster;
    return roster.filter((s) => {
      const haystack = [
        s.fullName,
        s.studentCode,
        s.studentPhone,
        s.parentPhone,
        s.parentName,
        s.gradeLevel,
        s.groupName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalized);
    });
  }, [roster, normalized]);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0F1E2E]">طلاب {teacherName}</h2>
            <p className="text-xs text-[#4A5568] mt-1">
              {teacherSubject ? `${teacherSubject} · ` : ''}
              {loading
                ? 'جارٍ تحميل الطلاب…'
                : `${roster.length} طالب · ابحث بالكود أو الاسم أو الموبايل أو الفصل`}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs font-bold text-[#0B3B32] bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-3 py-2">
            <Users className="w-4 h-4" />
            {loading ? 'جارٍ التحميل…' : `${filtered.length} ظاهر`}
          </div>
        </div>

        <div className="mt-3 relative">
          <Search className="w-4 h-4 text-[#94A3B8] absolute top-1/2 -translate-y-1/2 right-3" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="اكتب كود الطالب أو اسمه أو رقم الموبايل…"
            className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-[#D8D1C4] text-sm focus:outline-none focus:border-[#0B3B32]"
          />
        </div>
      </div>

      <div className="bg-white border border-[#E5E0D5] rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#64748B]">جارٍ تحميل الطلاب…</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#64748B]">
            {roster.length === 0
              ? 'لا يوجد طلاب مسجّلون على هذا المعلم بعد.'
              : 'مفيش طالب مطابق للبحث.'}
          </div>
        ) : (
          <div className="divide-y divide-[#F1EDE4]">
            {filtered.map((s) => (
              <div key={s.id} className="p-3 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-[#0F1E2E]">{s.fullName}</span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-[#F3F0EA] text-[#8A641E]">
                      #{s.studentCode}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#64748B] mt-1">
                    {[s.gradeLevel, s.groupName].filter(Boolean).join(' · ') || 'بدون صف'}
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-[#4A5568]">
                  {s.studentPhone && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5" />
                      {s.studentPhone}
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-lg font-bold ${
                      s.tuitionStatus === 'مدفوع'
                        ? 'bg-[#ECFDF5] text-[#0D6E52]'
                        : 'bg-[#FEF3C7] text-[#92400E]'
                    }`}
                  >
                    {s.tuitionStatus}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default QuickTeacherStudents;
