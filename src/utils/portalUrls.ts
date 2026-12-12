export type PortalPageParam = 'home' | 'teacher_portal';
export type ScorecardSourceParam = 'center' | 'firestore' | 'card';

export interface PortalUrlParams {
  page?: PortalPageParam;
  sec?: string | null;
  subject?: string | null;
  teacher?: string | null;
  grade?: string | null;
  form?: string | null;
  scorecard?: string | null;
  parent?: string | null;
  source?: ScorecardSourceParam | null;
  term?: string | null;
  month?: string | null;
}

export interface ParsedPortalUrlParams {
  page: PortalPageParam;
  sec: string | null;
  subject: string | null;
  teacher: string | null;
  grade: string | null;
  form: string | null;
  scorecard: string | null;
  parent: string | null;
  source: ScorecardSourceParam;
  term: string | null;
  month: string | null;
}

/**
 * Builds a clean standalone URL that opens any sub-page, teacher portal,
 * subject, grade, survey, digital scorecard, or public parent report directly.
 */
export function buildPortalUrl(params: PortalUrlParams = {}): string {
  const search = new URLSearchParams();

  if (params.page === 'teacher_portal') {
    search.set('page', 'teacher_portal');
  }
  if (params.sec) {
    search.set('sec', params.sec);
  }
  if (params.subject) {
    search.set('subject', params.subject);
  }
  if (params.teacher) {
    search.set('teacher', params.teacher);
  }
  if (params.grade) {
    search.set('grade', params.grade);
  }
  if (params.form) {
    search.set('form', params.form);
  }
  if (params.parent) {
    search.set('parent', params.parent);
  }
  if (params.scorecard) {
    search.set('scorecard', params.scorecard);
    if (params.source) {
      search.set('source', params.source);
    }
  }
  if (params.term) {
    search.set('term', params.term);
  }
  if (params.month) {
    search.set('month', params.month);
  }

  const qs = search.toString();
  if (typeof window !== 'undefined') {
    const base = `${window.location.origin}${window.location.pathname}`;
    return qs ? `${base}?${qs}` : base;
  }
  return qs ? `/?${qs}` : '/';
}

export function readPortalQueryParams(): ParsedPortalUrlParams {
  if (typeof window === 'undefined') {
    return {
      page: 'home',
      sec: null,
      subject: null,
      teacher: null,
      grade: null,
      form: null,
      scorecard: null,
      parent: null,
      source: 'center',
      term: null,
      month: null,
    };
  }

  const sp = new URLSearchParams(window.location.search);
  const rawPage = sp.get('page');
  const rawSource = sp.get('source');

  return {
    page: rawPage === 'teacher_portal' ? 'teacher_portal' : 'home',
    sec: sp.get('sec') || null,
    subject: sp.get('subject') || null,
    teacher: sp.get('teacher') || null,
    grade: sp.get('grade') || null,
    form: sp.get('form') || null,
    scorecard: sp.get('scorecard') || null,
    parent: sp.get('parent') || null,
    source:
      rawSource === 'firestore' || rawSource === 'card' || rawSource === 'center'
        ? rawSource
        : 'center',
    term: sp.get('term') || null,
    month: sp.get('month') || null,
  };
}
