import { boolean, invalid, optionalString, page, pathId, query, record, string, type StudentRequest } from './api.ts';

function courseSummary(value: unknown) {
  const row = record(value);
  return { id: string(row.id), code: string(row.code), title: string(row.title), term: string(row.term) };
}

function enrolled(value: unknown) {
  const row = record(value);
  const memberCount = row.memberCount;
  if (typeof memberCount !== 'number' || !Number.isSafeInteger(memberCount) || memberCount < 0) return invalid();
  return { ...courseSummary(row), archived: boolean(row.archived), memberCount };
}

function searchResult(value: unknown) {
  const row = record(value);
  return { ...courseSummary(row), joined: boolean(row.joined) };
}

function detail(value: unknown) {
  const row = record(value);
  return {
    ...courseSummary(row), archived: boolean(row.archived), joined: boolean(row.joined),
    conversationId: optionalString(row.conversationId), canJoin: boolean(row.canJoin), canLeave: boolean(row.canLeave),
  };
}

export function createCourses(request: StudentRequest) {
  return {
    async list(scope: 'current' | 'archived', offset: number) {
      const result = await request('/courses' + query({ scope, offset }), 'ok');
      return page(result, 'courses', enrolled, ':' + optionalString(result.currentTerm));
    },
    async search(phrase: string, offset: number) {
      const result = await request('/courses/search' + query({ q: phrase.trim(), offset }), 'ok');
      return page(result, 'courses', searchResult, ':' + optionalString(result.currentTerm));
    },
    async detail(id: string) {
      const course = detail((await request('/courses/' + pathId(id), 'ok')).course);
      if (course.id !== id) return invalid();
      return course;
    },
    async membership(id: string, change: 'join' | 'leave') {
      await request('/courses/' + pathId(id) + '/' + change, change === 'join' ? 'joined' : 'left', {});
    },
  };
}

export type CoursesApi = ReturnType<typeof createCourses>;
export type CourseDetail = Awaited<ReturnType<CoursesApi['detail']>>;
