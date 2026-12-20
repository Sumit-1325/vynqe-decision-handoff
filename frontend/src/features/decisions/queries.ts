import { useQuery } from '@tanstack/react-query';
import type { User } from '@/api/auth.api';
import { getDecision, listDecisions, type Decision } from '@/api/decisions.api';

export const workspaceKey = (user: User) => ['workspace', user.organization_id, user.id] as const;
export const detailKey = (user: User, id: string) =>
  [...workspaceKey(user), 'decision', id] as const;

export function unfinished(row: Decision) {
  return (
    !!row.handoff_status &&
    !['UNKNOWN', 'HANDOFF_ACCEPTED', 'HANDOFF_FAILED'].includes(row.handoff_status)
  );
}

export function useDecision(user: User, id: string) {
  return useQuery({
    queryKey: detailKey(user, id),
    queryFn: ({ signal }) => getDecision(id, signal),
    staleTime: 0,
    refetchInterval: (query) => (query.state.data && unfinished(query.state.data) ? 4000 : false),
  });
}

export function useDecisions(user: User, search: string) {
  return useQuery({
    queryKey: [...workspaceKey(user), 'list', search],
    queryFn: ({ signal }) => listDecisions(search, signal),
    staleTime: 0,
    refetchInterval: (query) => {
      if (query.state.data?.items.some(unfinished)) return 5000;
      return search.includes('review_status=PENDING_APPROVAL') ? 30000 : false;
    },
  });
}
