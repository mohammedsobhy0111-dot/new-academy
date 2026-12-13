import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface AppProblem {
  id: string;
  /** Which screen the problem happened on, in plain Arabic. */
  screen: string;
  /** What failed, in plain Arabic: the data, not the stack. */
  what: string;
  /** Technical detail for us, hidden behind a toggle. */
  detail?: string;
}

type Listener = (problem: AppProblem) => void;

const listeners = new Set<Listener>();

/**
 * Report a problem once, from anywhere. It shows as a small, non-blocking line
 * that names the screen and the data, and the page keeps working around it.
 */
export function reportProblem(problem: AppProblem): void {
  listeners.forEach((listener) => {
    try {
      listener(problem);
    } catch {
      // reporting a problem must never throw
    }
  });
}

export const ProblemNoticesHost: React.FC = () => {
  const [problems, setProblems] = useState<AppProblem[]>([]);

  useEffect(() => {
    const listener: Listener = (problem) => {
      setProblems((prev) => {
        const withoutSame = prev.filter((p) => p.id !== problem.id);
        return [...withoutSame, problem].slice(-4);
      });
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  if (problems.length === 0) return null;

  return (
    <div dir="rtl" className="space-y-1.5">
      {problems.map((problem) => (
        <div
          key={problem.id}
          className="rounded-lg border border-[#E7D9B8] bg-[#FBF6EA] px-3 py-2 text-[11px] text-[#7A5A16]"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="leading-relaxed">
              <span className="font-bold">{problem.screen}:</span> {problem.what}
            </p>
            <button
              type="button"
              onClick={() => setProblems((prev) => prev.filter((p) => p.id !== problem.id))}
              className="shrink-0 text-[#7A5A16]"
              title="إخفاء"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {problem.detail && (
            <details className="mt-1 text-[10px] text-[#9A8452]">
              <summary className="cursor-pointer select-none inline-flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> التفاصيل التقنية
              </summary>
              <p className="mt-1 break-words">{problem.detail}</p>
            </details>
          )}
        </div>
      ))}
    </div>
  );
};
