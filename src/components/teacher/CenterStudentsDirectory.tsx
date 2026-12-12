import React, { useMemo, useState } from 'react';
import { GraduationCap, Search, UserRound, Users } from 'lucide-react';
import type { Student, TeacherProfile } from '../../types';

interface CenterStudentsDirectoryProps {
  students: Student[];
  teacherProfiles: TeacherProfile[];
  onOpenTeacherSheet?: (teacherId: string) => void;
}

const NO_TEACHER = '__none__';

export const CenterStudentsDirectory: React.FC<CenterStudentsDirectoryProps> = ({
  students,
  teacherProfiles,
  onOpenTeacherSheet,
}) => {
  const [teacherFilter, setTeacherFilter] = useState<string>('all');
  const [query, setQuery] = useState('');

  const teacherNameById = useMemo(() => {
    const map = new Map<string, string>();
    teacherProfiles.forEach((t) => map.set(t.id, t.name));
    return map;
  }, [teacherProfiles]);

  const teacherIdForStudent = (student: Student): string => {
    if (student.teacherId && teacherNameById.has(student.teacherId)) return student.teacherId;
    const assigned = (student.assignedTeacherIds || []).find((id) => teacherNameById.has(id));
    return assigned || NO_TEACHER;
  };

  const withTeacher = useMemo(
    () =>
      students.map((student) => ({
        student,
        teacherId: teacherIdForStudent(student),
        teacherName:
          teacherIdForStudent(student) === NO_TEACHER
            ? 'بدون معلم'
            : teacherNameById.get(teacherIdForStudent(student)) || 'بدون معلم',
      })),
    [students, teacherNameById]
  );

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    withTeacher.forEach(({ teacherId }) => map.set(teacherId, (map.get(teacherId) || 0) + 1));
    return map;
  }, [withTeacher]);

  const teacherChips = useMemo(() => {
    const ids = new Set<string>();
    withTeacher.forEach(({ teacherId }) => ids.add(teacherId));
    return teacherProfiles
      .filter((t) => ids.has(t.id))
      .map((t) => ({ id: t.id, label: t.name, count: counts.get(t.id) || 0 }));
  }, [teacherProfiles, withTeacher, counts]);

  const noTeacherCount = counts.get(NO_TEACHER) || 0;

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return withTeacher.filter(({ student, teacherId }) => {
      if (teacherFilter !== 'all' && teacherId !== teacherFilter) return false;
      if (!term) return true;
      return [student.fullName, student.studentCode, student.parentName, student.parentPhone, student.gradeLevel]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [withTeacher, teacherFilter, query]);

  const activeChipLabel =
    teacherFilter === 'all'
      ? 'كل المعلمين'
      : teacherFilter === NO_TEACHER
        ? 'بدون معلم'
        : teacherNameById.get(teacherFilter) || 'معلم';

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-display text-lg font-bold text-[#0F1E2E]">طلاب السنتر</h2>
              <p className="text-xs text-[#64748B]">
                كل الطلاب في مكان واحد · فلتر بالمعلّم أو اعرض الكل
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs font-bold text-[#0B3B32]">
            <GraduationCap className="w-4 h-4" />
            <span className="font-mono tabular-nums">{filtered.length}</span>
            <span>طالب/ة</span>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTeacherFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
              teacherFilter === 'all'
                ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                : 'bg-[#FAF8F5] text-[#0F1E2E] border-[#E5E0D5] hover:border-[#0B3B32]'
            }`}
          >
            كل المعلمين
            <span className="font-mono tabular-nums mx-1">({students.length})</span>
          </button>
          {teacherChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setTeacherFilter(chip.id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                teacherFilter === chip.id
                  ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                  : 'bg-[#FAF8F5] text-[#0F1E2E] border-[#E5E0D5] hover:border-[#0B3B32]'
              }`}
            >
              {chip.label}
              <span className="font-mono tabular-nums mx-1">({chip.count})</span>
            </button>
          ))}
          {noTeacherCount > 0 && (
            <button
              type="button"
              onClick={() => setTeacherFilter(NO_TEACHER)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                teacherFilter === NO_TEACHER
                  ? 'bg-[#8A5A12] text-white border-[#8A5A12]'
                  : 'bg-[#FFF7E6] text-[#8A5A12] border-[#F0DDB4] hover:border-[#8A5A12]'
              }`}
            >
              بدون معلم
              <span className="font-mono tabular-nums mx-1">({noTeacherCount})</span>
            </button>
          )}
        </div>

        <div className="mt-3 flex items-center gap-2 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl px-3 py-2">
          <Search className="w-4 h-4 text-[#64748B] shrink-0" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث بالاسم أو الكود أو رقم ولي الأمر..."
            className="w-full bg-transparent text-sm text-[#0F1E2E] outline-none placeholder:text-[#94A3B8]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-[11px] font-bold text-[#64748B] hover:text-[#0B3B32] cursor-pointer"
            >
              مسح
            </button>
          )}
        </div>
      </div>

      <div className="bg-white border border-[#E5E0D5] rounded-2xl overflow-hidden">
        <div className="px-4 py-2.5 bg-[#FAF8F5] border-b border-[#E5E0D5] text-[11px] font-bold text-[#64748B]">
          {activeChipLabel} · {filtered.length} طالب/ة
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#64748B]">
            <UserRound className="w-8 h-8 mx-auto mb-2 text-[#CBD5E1]" />
            لا يوجد طلاب مطابقون لهذا الفلتر.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[11px] text-[#64748B] border-b border-[#E5E0D5]">
                  <th className="text-right font-bold px-4 py-2">الطالب/ة</th>
                  <th className="text-right font-bold px-3 py-2">الكود</th>
                  <th className="text-right font-bold px-3 py-2">الصف</th>
                  <th className="text-right font-bold px-3 py-2">المعلم</th>
                  <th className="text-right font-bold px-3 py-2">المجموعة</th>
                  <th className="text-right font-bold px-3 py-2">ولي الأمر</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(({ student, teacherId, teacherName }) => (
                  <tr key={student.id} className="border-b border-[#F1EDE4] last:border-0 hover:bg-[#FCFBF8]">
                    <td className="px-4 py-2.5 font-bold text-[#0F1E2E] whitespace-nowrap">{student.fullName}</td>
                    <td className="px-3 py-2.5 font-mono text-xs text-[#64748B] tabular-nums whitespace-nowrap">
                      {student.studentCode || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-[#4A5568] whitespace-nowrap">{student.gradeLevel || '—'}</td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                      {teacherId === NO_TEACHER ? (
                        <span className="text-[#8A5A12] font-bold">{teacherName}</span>
                      ) : onOpenTeacherSheet ? (
                        <button
                          type="button"
                          onClick={() => onOpenTeacherSheet(teacherId)}
                          className="font-bold text-[#0B3B32] hover:underline cursor-pointer"
                        >
                          {teacherName}
                        </button>
                      ) : (
                        <span className="font-bold text-[#0B3B32]">{teacherName}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-[#4A5568] whitespace-nowrap">{student.groupName || '—'}</td>
                    <td className="px-3 py-2.5 text-xs text-[#4A5568] whitespace-nowrap" dir="ltr">
                      {student.parentPhone || student.studentPhone || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
