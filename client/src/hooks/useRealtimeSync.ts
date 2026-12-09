import { useEffect } from 'react';
import { io, Socket } from 'socket.io-client';
import { useQueryClient } from '@tanstack/react-query';

let socket: Socket | null = null;

/**
 * 全局 Socket.IO 連接管理
 * 確保只有一個連接實例，避免無限重新連接
 */
function getSocket(): Socket {
  if (!socket) {
    socket = io(window.location.origin, {
      path: "/api/socket.io",
      // Try websocket first; fall back to polling only if websocket is unavailable
      transports: ["websocket", "polling"],
      autoConnect: navigator.onLine,
      reconnection: true,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 10000,
      reconnectionAttempts: 5,
    });

    socket.on('connect', () => {
      console.log('[Realtime Sync] Connected:', socket?.id);
    });

    socket.on('disconnect', () => {
      console.log('[Realtime Sync] Disconnected');
    });

    socket.on('connect_error', (error) => {
      // 斷線屬預期狀態；避免弱網時不斷刷 Console，並交由 online
      // 事件在恢復後重新連線。
      if (navigator.onLine) console.warn('[Realtime Sync] Connection retry:', error.message);
    });

    window.addEventListener("online", () => socket?.connect());
    window.addEventListener("offline", () => socket?.disconnect());
  }

  return socket;
}

/**
 * 實時同步 hook
 * 監聽 Socket.IO 事件並自動更新 tRPC 查詢緩存
 */
type BandRealtimePayload = {
  bandId?: number;
  sourceBandId?: number;
  targetBandId?: number;
};

export function useRealtimeSync(activeBandId?: number) {
  const queryClient = useQueryClient();

  useEffect(() => {
    const socket = getSocket();
    const pendingInvalidations = new Set<"events" | "members" | "loginMembers" | "holidays" | "system" | "permissions" | "permissionSettings">();
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    const queryKeys = {
      events: [['band', 'getEvents']],
      members: [['band', 'getMembers']],
      loginMembers: [['band', 'getLoginMembers']],
      holidays: [['band', 'getHolidays']],
      system: [['band', 'getSystemData']],
      permissions: [['workspaces', 'myPermissions']],
      permissionSettings: [['workspaces', 'permissions']],
    } as const;
    const scheduleInvalidation = (key: keyof typeof queryKeys) => {
      pendingInvalidations.add(key);
      if (flushTimer) return;
      flushTimer = setTimeout(() => {
        const keys = Array.from(pendingInvalidations);
        pendingInvalidations.clear();
        flushTimer = null;
        keys.forEach(name => {
          void queryClient.invalidateQueries({ queryKey: queryKeys[name] as any });
        });
      }, 100);
    };
    const isRelevantBandEvent = (data?: BandRealtimePayload) => {
      if (activeBandId === undefined) return true;
      if (data?.sourceBandId !== undefined || data?.targetBandId !== undefined) {
        return data.sourceBandId === activeBandId || data.targetBandId === activeBandId;
      }
      return data?.bandId === activeBandId;
    };

    // 事件監聽器映射
    const eventHandlers = {
      'event:added': (data?: BandRealtimePayload) => {
        if (!isRelevantBandEvent(data)) return;
        console.log('[Realtime Sync] Event added, invalidating events query');
        scheduleInvalidation('events');
      },
      'event:updated': (data?: BandRealtimePayload) => {
        if (!isRelevantBandEvent(data)) return;
        console.log('[Realtime Sync] Event updated, invalidating events query');
        scheduleInvalidation('events');
      },
      'event:deleted': (data?: BandRealtimePayload) => {
        if (!isRelevantBandEvent(data)) return;
        console.log('[Realtime Sync] Event deleted, invalidating events query');
        scheduleInvalidation('events');
      },
      'member:added': (data?: BandRealtimePayload) => {
        if (!isRelevantBandEvent(data)) return;
        console.log('[Realtime Sync] Member added, invalidating members query');
        scheduleInvalidation('members');
      },
      'member:updated': (data?: BandRealtimePayload) => {
        if (!isRelevantBandEvent(data)) return;
        console.log('[Realtime Sync] Member updated, invalidating members query');
        scheduleInvalidation('members');
      },
      'member:transferred': (data?: BandRealtimePayload) => {
        if (!isRelevantBandEvent(data)) return;
        console.log('[Realtime Sync] Member transferred, refreshing login and member queries');
        scheduleInvalidation('loginMembers');
        scheduleInvalidation('members');
      },
      'member:deleted': (data?: BandRealtimePayload) => {
        if (!isRelevantBandEvent(data)) return;
        console.log('[Realtime Sync] Member deleted, invalidating members query');
        scheduleInvalidation('members');
      },
      'attendance:changed': (data?: { eventId: number; memberId: number; status: string } & BandRealtimePayload) => {
        if (!isRelevantBandEvent(data)) return;
        console.log('[Realtime Sync] Attendance changed', data);
        if (data?.eventId && data?.memberId && data?.status) {
          // 直接更新 cache 中的 attendance，避免整個 refetch 造成 UI 閃爍
          // 注意：attendance key 必須是字串（JSON 序列化後 object key 永遠是字串）
          queryClient.setQueryData(
            [['band', 'getEvents'], { type: 'query' }],
            (oldData: any) => {
              if (!Array.isArray(oldData)) return oldData;
              return oldData.map((event: any) => {
                if (event.id !== data.eventId) return event;
                return {
                  ...event,
                  attendance: {
                    ...event.attendance,
                    [String(data.memberId)]: data.status,
                  },
                };
              });
            }
          );
        } else {
          // fallback：完整 refetch（其他設備的更新）
          scheduleInvalidation('events');
        }
      },
      'holiday:added': (data?: BandRealtimePayload) => {
        if (!isRelevantBandEvent(data)) return;
        console.log('[Realtime Sync] Holiday added, invalidating holidays query');
        scheduleInvalidation('holidays');
      },
      'system:updated': (data?: BandRealtimePayload) => {
        if (!isRelevantBandEvent(data)) return;
        console.log('[Realtime Sync] System updated, invalidating system data query');
        scheduleInvalidation('system');
      },
      'permission:updated': (data?: BandRealtimePayload) => {
        if (!isRelevantBandEvent(data)) return;
        console.log('[Realtime Sync] Permission updated, refreshing permission queries');
        scheduleInvalidation('permissions');
        void queryClient.invalidateQueries({ queryKey: queryKeys.permissionSettings as any });
      },
    };

    // 註冊所有事件監聽器
    Object.entries(eventHandlers).forEach(([event, handler]) => {
      socket.on(event, handler as any);
    });

    // 清理函數：移除本次 effect 添加的監聽器，防止記憶體洩漏
    return () => {
      if (flushTimer) clearTimeout(flushTimer);
      Object.entries(eventHandlers).forEach(([event, handler]) => {
        socket.off(event, handler as any);
      });
    };
  }, [activeBandId, queryClient]);
}
