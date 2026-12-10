import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/app/providers/AuthProvider';
import { queryKeys } from '@/shared/api/queryKeys';
import { notificationApi } from '../api/notificationApi';

export function useUnreadNotificationCount() {
  const { user, isAuthenticated } = useAuth();
  const principalId = user?.id ?? null;

  return useQuery({
    queryKey: queryKeys.notifications.unreadCount(principalId),
    queryFn: () => notificationApi.getUnreadCount(),
    enabled: isAuthenticated && !!principalId,
    staleTime: 1000 * 30,
  });
}

export function useNotificationList(params: { unread?: boolean; page: number; size: number }) {
  const { user, isAuthenticated } = useAuth();
  const principalId = user?.id ?? null;

  return useQuery({
    queryKey: queryKeys.notifications.list(principalId, params),
    queryFn: () => notificationApi.getNotifications(params),
    enabled: isAuthenticated && !!principalId,
  });
}

export function useMarkNotificationRead() {
  const { user } = useAuth();
  const principalId = user?.id ?? null;
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => notificationApi.markAsRead(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.notifications.all(principalId),
      });
    },
  });
}
