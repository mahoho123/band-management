import { trpc } from "@/lib/trpc";
import { persistOfflineQuery, restoreOfflineQueryCache } from "@/lib/offlineCache";
import { UNAUTHED_ERR_MSG } from '@shared/const';
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink, TRPCClientError } from "@trpc/client";
import { createRoot } from "react-dom/client";
import superjson from "superjson";
import App from "./App";
import { getLoginUrl } from "./const";
import { getLocalSessionToken } from "./lib/localSessionToken";
import "./index.css";

// ============================================
// 消除 iOS/Android 300ms 點擊延遲
// ============================================
if (typeof document !== 'undefined') {
  // 設置 viewport meta 確保 touch-action 生效
  const viewportMeta = document.querySelector('meta[name="viewport"]');
  if (viewportMeta) {
    const content = viewportMeta.getAttribute('content') || '';
    if (!content.includes('touch-action')) {
      // viewport 已設置，touch-action: manipulation 在 CSS 中處理
    }
  }

  // 為所有 touchstart 事件添加 passive 監聽，提升滾動性能
  document.addEventListener('touchstart', () => {}, { passive: true });

  // 全站即時按壓回饋：只改 DOM attribute，不觸發 React state、重繪或網絡請求。
  // 因此即使寫入按鈕隨後進入 disabled/loading，使用者仍會即刻看到已收到點擊。
  const feedbackTimers = new WeakMap<Element, number>();
  const clearFeedback = (element: Element) => {
    element.removeAttribute('data-pressing');
    const timer = feedbackTimers.get(element);
    if (timer) window.clearTimeout(timer);
    feedbackTimers.delete(element);
  };
  const handlePointerDown = (event: PointerEvent) => {
    const element = (event.target as Element | null)?.closest<HTMLElement>(
      'button, a[href], [role="button"], input[type="button"], input[type="submit"], input[type="reset"]',
    );
    if (!element || element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true') return;
    element.setAttribute('data-pressing', 'true');
    const timer = window.setTimeout(() => clearFeedback(element), 180);
    feedbackTimers.set(element, timer);
  };
  const handlePointerEnd = (event: PointerEvent) => {
    const element = (event.target as Element | null)?.closest<HTMLElement>(
      'button, a[href], [role="button"], input[type="button"], input[type="submit"], input[type="reset"]',
    );
    if (element) clearFeedback(element);
  };
  document.addEventListener('pointerdown', handlePointerDown, { capture: true, passive: true });
  document.addEventListener('pointerup', handlePointerEnd, { capture: true, passive: true });
  document.addEventListener('pointercancel', handlePointerEnd, { capture: true, passive: true });

}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Serve warm cache immediately, then revalidate in the background.
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      networkMode: "offlineFirst",
      // 網絡短暫不穩時背景重試，不阻塞其他畫面操作。
      retry: (failureCount, error) => {
        if (error instanceof TRPCClientError) {
          // HTML 回應（服務器重啟期間）則重試
          if (error.message.includes('<!doctype') || error.message.includes('is not valid JSON')) {
            return failureCount < 3;
          }
          // 未授權錯誤不重試
          if (error.message === UNAUTHED_ERR_MSG) return false;
        }
        return failureCount < 3;
      },
      retryDelay: (failureCount) => Math.min(500 * 2 ** failureCount, 5000),
    },
    mutations: {
      // 離線時暫停寫入，網絡恢復後自動繼續；各 mutation 已有 rollback。
      networkMode: "online",
      retry: 4,
      retryDelay: (failureCount) => Math.min(750 * 2 ** failureCount, 8000),
    },
  },
});

// 先還原曾成功讀取的 Band/workspace 資料，再由 query 背景 revalidate。
restoreOfflineQueryCache(queryClient);

const pendingCacheWrites = new Map<string, ReturnType<typeof setTimeout>>();
queryClient.getQueryCache().subscribe(event => {
  if (event.type !== "updated" || event.query.state.status !== "success") return;
  const key = JSON.stringify(event.query.queryKey);
  const existing = pendingCacheWrites.get(key);
  if (existing) clearTimeout(existing);
  pendingCacheWrites.set(key, setTimeout(() => {
    pendingCacheWrites.delete(key);
    persistOfflineQuery(event.query.queryKey, event.query.state.data, event.query.state.dataUpdatedAt);
  }, 200));
});

onlineManager.setEventListener(setOnline => {
  const update = () => setOnline(navigator.onLine);
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  update();
  return () => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
  };
});

const redirectToLoginIfUnauthorized = (error: unknown) => {
  if (!(error instanceof TRPCClientError)) return;
  if (typeof window === "undefined") return;

  const isUnauthorized = error.message === UNAUTHED_ERR_MSG;

  if (!isUnauthorized) return;

  console.warn('[Auth Redirect][client/src/main.tsx] API returned unauthorised; redirecting to login', {
    message: error.message,
    path: window.location.pathname,
  });
  window.location.href = getLoginUrl();
};

queryClient.getQueryCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.query.state.error;
    redirectToLoginIfUnauthorized(error);
    // 過濾服務器重啟期間的瞬間性 HTML 回應錯誤（不需要顯示給用戶）
    if (error instanceof TRPCClientError &&
        (error.message.includes('<!doctype') || error.message.includes('is not valid JSON'))) {
      console.warn('[API] Server restarting, will retry...');
      return;
    }
    console.error("[API Query Error]", error);
  }
});

queryClient.getMutationCache().subscribe(event => {
  if (event.type === "updated" && event.action.type === "error") {
    const error = event.mutation.state.error;
    redirectToLoginIfUnauthorized(error);
    // 過濾服務器重啟期間的瞬間性 HTML 回應錯誤（不需要顯示給用戶）
    if (error instanceof TRPCClientError &&
        (error.message.includes('<!doctype') || error.message.includes('is not valid JSON'))) {
      console.warn('[API] Server restarting, will retry...');
      return;
    }
    console.error("[API Mutation Error]", error);
  }
});

// Register Service Worker for Web Push notifications
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker.js', { scope: '/', updateViaCache: 'none' })
    .then(registration => {
      console.log('[SW] Service Worker registered successfully:', registration);
      // Embedded previews may keep a page open for days; explicitly check for
      // the new app shell so authentication fixes are not stranded in cache.
      void registration.update();

      // Listen for a new SW waiting to activate and immediately activate it
      registration.addEventListener('updatefound', () => {
        const newWorker = registration.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            // New SW installed - tell it to skip waiting so it activates immediately
            newWorker.postMessage({ type: 'SKIP_WAITING' });
          }
        });
      });

      // Do not reload the app when a new SW takes control. A forced reload here
      // can interrupt a just-completed local login before React has restored the
      // local session, producing a calendar flash followed by the login modal.
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        console.info('[SW] Controller updated; keeping current app/session state without reload');
      });
    })
    .catch(error => {
      console.error('[SW] Service Worker registration failed:', error);
    });
}

const trpcClient = trpc.createClient({
  links: [
    httpBatchLink({
      url: "/api/trpc",
      transformer: superjson,
      fetch(input, init) {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 12_000);
        const sessionToken = getLocalSessionToken();
        const headers = new Headers(init?.headers);
        if (sessionToken) headers.set("Authorization", `Bearer ${sessionToken}`);
        else headers.delete("Authorization");
        return globalThis.fetch(input, {
          ...(init ?? {}),
          credentials: "include",
          headers,
          signal: controller.signal,
        }).finally(() => window.clearTimeout(timeout));
      },
    }),
  ],
});

createRoot(document.getElementById("root")!).render(
  <trpc.Provider client={trpcClient} queryClient={queryClient}>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </trpc.Provider>
);
