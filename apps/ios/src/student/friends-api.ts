import { array, boolean, invalid, oneOf, optionalString, page, pathId, query, record, string, type StudentRequest } from './api.ts';

const blockStates = ['none', 'blocked_by_me', 'blocked_by_other', 'mutual'] as const;

function person(value: unknown) {
  const row = record(value);
  const sharedCourses = array(row.sharedCourses, value => {
    const course = record(value);
    return { id: string(course.id), code: string(course.code), title: string(course.title) };
  });
  return { memberId: string(row.memberId), displayName: string(row.displayName),
    major: optionalString(row.major), sharedCourses, blockStatus: oneOf(row.blockStatus, blockStates) };
}

function friend(value: unknown) {
  const row = record(value);
  return { ...person(row), effectiveName: string(row.effectiveName), hidden: boolean(row.hidden),
    conversationId: optionalString(row.conversationId) };
}

function invitation(value: unknown) {
  const row = record(value);
  return { requestId: string(row.requestId), direction: oneOf(row.direction, ['incoming', 'outgoing'] as const),
    displayName: string(row.displayName), message: string(row.message), createdAt: string(row.createdAt),
    status: oneOf(row.status, ['pending', 'accepted', 'rejected', 'expired'] as const) };
}

function blocked(value: unknown) {
  const row = record(value);
  return { memberId: string(row.memberId), displayName: string(row.displayName), conversationId: optionalString(row.conversationId) };
}

export function createFriends(request: StudentRequest) {
  const route = (id: string) => '/friends/' + pathId(id);
  return {
    async list(scope: 'visible' | 'hidden', offset: number) {
      return page(await request('/friends' + query({ scope, offset }), 'loaded'), 'friends', friend);
    },
    async detail(id: string) {
      const result = friend((await request(route(id), 'found')).friend);
      if (result.memberId !== id) return invalid();
      return result;
    },
    async search(email: string) {
      const row = record((await request('/friends/search', 'found', { email: email.trim() })).member);
      return { ...person(row), incomingRequestId: optionalString(row.incomingRequestId),
        relationship: oneOf(row.relationship, ['none', 'outgoing_request', 'incoming_request', 'friend', 'blocked'] as const) };
    },
    async invitations(offset: number) {
      return page(await request('/friend-requests' + query({ offset }), 'loaded'), 'requests', invitation);
    },
    async blocked(offset: number) {
      return page(await request('/friends/blocked' + query({ offset }), 'loaded'), 'members', blocked);
    },
    async invite(memberId: string, message: string) {
      await request('/friend-requests', 'sent', { memberId, message });
    },
    async respond(requestId: string, decision: 'accept' | 'reject') {
      const result = await request('/friend-requests/' + pathId(requestId) + '/respond', ['accepted', 'rejected'], { decision });
      return { accepted: result.status === 'accepted',
        conversationId: result.status === 'accepted' ? string(result.conversationId) : null };
    },
    async note(id: string, note: string) { await request(route(id) + '/note', ['saved', 'cleared'], { note }); },
    async hide(id: string, hidden: boolean) { await request(route(id) + '/hide', 'saved', { hidden }); },
    async block(id: string, blocked: boolean) { await request(route(id) + '/block', ['saved', 'cleared'], { blocked }); },
    async remove(id: string) { await request(route(id) + '/remove', 'removed', {}); },
  };
}

export type FriendsApi = ReturnType<typeof createFriends>;
export type Friend = Awaited<ReturnType<FriendsApi['detail']>>;
export type Found = Awaited<ReturnType<FriendsApi['search']>>;
export type Invitation = Awaited<ReturnType<FriendsApi['invitations']>>['items'][number];
export type Blocked = Awaited<ReturnType<FriendsApi['blocked']>>['items'][number];
