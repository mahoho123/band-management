import { useEffect, useState } from "react";

export function NetworkStatusBanner() {
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  if (online) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-0 z-[1100] border-b border-amber-300 bg-amber-50/95 px-3 py-2 text-center text-xs font-medium leading-5 text-amber-950 shadow-sm backdrop-blur"
    >
      目前網絡不穩或暫時離線；已載入的資料仍可使用，更新會在恢復連線後自動同步。
    </div>
  );
}
