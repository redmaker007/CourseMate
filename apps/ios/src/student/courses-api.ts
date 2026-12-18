import { array, boolean, invalid, oneOf, optionalString, page, pathId, query, record, string, type StudentRequest } from './api.ts';

const subjectMatches = ['subject_exact', 'subject_alias', 'subject_prefix', 'subject_suggestion'] as const;
const courseMatches = ['exact_code', 'subject_alias', 'code_prefix', 'code_suggestion'] as const;

function suggestedSubject(value: unknown) {
  const row = record(value);
  return { code: string(row.code), matchKind: oneOf(row.matchKind, subjectMatches) };
}

function suggestedCourse(value: unknown) {
  const row = record(value);
  const id = string(row.id);
  if (!id) return invalid();
  return { id, code: string(row.code), title: string(row.title), matchKind: oneOf(row.matchKind, courseMatches) };
}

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
  return { ...courseSummary(row), joined: boolean(row.joined), codeSuggestion: row.matchKind === 'code_suggestion' };
}

function info(value: unknown) {
  if (value === null || value === undefined) return null;
  const row = record(value);
  return { credits: optionalString(row.credits), requisites: optionalString(row.requisites),
    typicallyOffered: optionalString(row.typicallyOffered), description: optionalString(row.description) };
}

const relationships = ['self', 'unavailable', 'none', 'outgoing_request', 'incoming_request', 'friend'] as const;

function classmate(value: unknown) {
  const row = record(value);
  const restriction = row.restriction === null ? null : oneOf(row.restriction, ['none', 'blocked'] as const);
  return { memberId: string(row.memberId), displayName: string(row.displayName), avatarUrl: optionalString(row.avatarUrl),
    relationship: oneOf(row.relationship, relationships), restriction, conversationId: optionalString(row.conversationId) };
}

function detail(value: unknown) {
  const row = record(value);
  return {
    ...courseSummary(row), archived: boolean(row.archived), joined: boolean(row.joined),
    conversationId: optionalString(row.conversationId), canJoin: boolean(row.canJoin), canLeave: boolean(row.canLeave),
    // 旧服务端没有这个字段时按“没有简介”处理。
    info: info(row.info),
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
    async suggest(phrase: string) {
      const result = await request('/courses/suggestions' + query({ q: phrase.trim() }), 'ok');
      const scope = { schoolId: string(result.schoolId), currentTerm: optionalString(result.currentTerm) };
      const stage = oneOf(result.stage, ['subject', 'course'] as const);
      return stage === 'subject'
        ? { ...scope, stage, suggestions: array(result.suggestions, suggestedSubject) }
        : { ...scope, stage, suggestions: array(result.suggestions, suggestedCourse) };
    },
    async detail(id: string, scope?: 'current') {
      const course = detail((await request('/courses/' + pathId(id) + query({ scope }), 'ok')).course);
      if (course.id !== id) return invalid();
      return course;
    },
    async members(id: string) {
      return array((await request('/courses/' + pathId(id) + '/members', 'ok')).members, classmate);
    },
    async membership(id: string, change: 'join' | 'leave') {
      await request('/courses/' + pathId(id) + '/' + change, change === 'join' ? 'joined' : 'left', {});
    },
  };
}

export type CoursesApi = ReturnType<typeof createCourses>;
export type CourseDetail = Awaited<ReturnType<CoursesApi['detail']>>;
export type Classmate = Awaited<ReturnType<CoursesApi['members']>>[number];
export type CourseSuggestions = Awaited<ReturnType<CoursesApi['suggest']>>;
