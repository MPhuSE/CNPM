import { apiClient } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import { PageResponse } from '@/shared/api/types';
import { NotificationItem } from '@/shared/types/notification';

export const notificationApi = {
  getNotifications: async (params?: {
    unread?: boolean;
    page?: number;
    size?: number;
  }): Promise<PageResponse<NotificationItem>> => {
    const query = new URLSearchParams();
    if (params?.unread !== undefined) query.set('unread', String(params.unread));
    if (params?.page !== undefined) query.set('page', params.page.toString());
    if (params?.size !== undefined) query.set('size', params.size.toString());
    const suffix = query.toString();
    return apiClient(`${ENDPOINTS.NOTIFICATIONS}${suffix ? `?${suffix}` : ''}`);
  },

  /**
   * Computes unread count from the unread-filtered notification endpoint.
   * Falls back safely to counting unread items in the page if the server
   * returns mixed read/unread items while ?unread=true filtering is pending.
   */
  getUnreadCount: async (): Promise<number> => {
    const res = await notificationApi.getNotifications({ unread: true, page: 0, size: 100 });
    const hasReadItems = res.items.some((item) => item.readAt != null);
    return hasReadItems ? res.items.filter((item) => !item.readAt).length : res.total;
  },

  markAsRead: async (id: string): Promise<void> => {
    await apiClient(`${ENDPOINTS.NOTIFICATIONS}/${id}/read`, {
      method: 'POST',
    });
  },
};
