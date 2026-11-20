import { X, Download, Share2, MoreVertical } from "lucide-react";
import { useEffect, useState } from "react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_KEY = "band-pwa-install-dismissed-until";

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    ("standalone" in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone))
  );
}

function isIOS() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

export default function PWAInstallPrompt() {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIOSDevice, setIsIOSDevice] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (isStandalone()) return;

    const dismissedUntil = Number(localStorage.getItem(DISMISS_KEY) || 0);
    if (dismissedUntil > Date.now()) return;

    const ios = isIOS();
    setIsIOSDevice(ios);
    setVisible(true);

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
      setVisible(true);
    };
    const handleInstalled = () => setVisible(false);

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, String(Date.now() + 7 * 24 * 60 * 60 * 1000));
    setVisible(false);
  };

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === "accepted") setVisible(false);
    setInstallEvent(null);
  };

  if (!visible) return null;

  return (
    <aside
      aria-label="安裝 Band 隊管理系統 App"
      className="fixed bottom-3 left-3 right-3 z-40 mx-auto max-w-md rounded-2xl border border-amber-200 bg-white/95 p-3 shadow-xl backdrop-blur-sm sm:bottom-5 sm:left-auto sm:right-5"
    >
      <div className="flex items-start gap-3">
        <img src="/pwa/icon-192.png" alt="Band 隊管理系統" className="h-11 w-11 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-sm font-bold text-amber-950">加入主畫面，當 App 使用</h2>
            <button type="button" onClick={dismiss} aria-label="稍後提示" className="rounded-full p-1 text-gray-500 hover:bg-amber-50">
              <X className="h-4 w-4" />
            </button>
          </div>
          {isIOSDevice ? (
            <p className="mt-1 text-xs leading-5 text-gray-600">
              在 Safari 按 <Share2 className="mx-0.5 inline h-3.5 w-3.5" aria-hidden="true" /> 分享，再選「加入主畫面」。
            </p>
          ) : installEvent ? (
            <>
              <p className="mt-1 text-xs leading-5 text-gray-600">安裝後可用獨立 App 形式開啟，並保留通知功能。</p>
              <button type="button" onClick={() => void install()} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white transition-transform active:scale-95">
                <Download className="h-3.5 w-3.5" /> 安裝 App
              </button>
            </>
          ) : (
            <p className="mt-1 text-xs leading-5 text-gray-600">
              按瀏覽器選單 <MoreVertical className="mx-0.5 inline h-3.5 w-3.5" aria-hidden="true" />，再選「安裝 App」或「加入主畫面」。
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}
