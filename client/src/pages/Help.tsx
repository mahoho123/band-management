import { Link } from "wouter";
import {
  ArrowLeft,
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Guitar,
  LayoutDashboard,
  ListChecks,
  Settings2,
  ShieldCheck,
  Users,
  Wrench,
} from "lucide-react";

const roles = [
  {
    icon: ShieldCheck,
    title: "主管",
    text: "管理 Band、會員、活動、通知及權限。切換工作區後，只會操作目前選中的 Band。",
    steps: ["登入主管帳戶", "揀選目前 Band", "用月曆、活動清單或成員管理處理工作"],
  },
  {
    icon: Users,
    title: "副主席",
    text: "按獲授權的 Band 管理活動、查看成員及更新出席狀態。",
    steps: ["登入副主席", "確認頁首顯示正確 Band", "在活動詳情內更新資料"],
  },
  {
    icon: Guitar,
    title: "一般成員",
    text: "查看自己 Band 的活動，並在活動詳情內選擇出席或不出席。",
    steps: ["登入自己名字", "開啟活動詳情", "按出席狀態；再按同一狀態可取消"],
  },
];

const uiGuide = [
  ["Band 工作區", "頁首下拉選單", "切換主管目前管理的 Band，切換後資料會按 Band 隔離"],
  ["月曆", "月曆／年份／月份／今天", "查看活動、假期及完成狀態；按活動可開啟詳情"],
  ["活動清單", "活動清單 Tab", "按日期及狀態查看活動；編輯及出席操作在活動詳情內進行"],
  ["成員管理", "成員管理 Tab", "查看目前 Band 成員及人數；主管可管理會員資料"],
  ["Band 管理", "Band 管理按鈕", "主管可處理 Band 名稱、短代號、啟用狀態及 membership"],
  ["器材借用", "器材借用連結", "在新分頁開啟器材借用平台，不會離開 Band 管理系統"],
  ["通知設定", "通知設定按鈕", "查看及管理目前 Band 的通知設定；拒絕權限時會顯示處理提示"],
  ["幫助", "幫助按鈕", "開啟本頁，快速查閱流程、按鈕用途及常見問題"],
];

const faqs = [
  ["點錯了 Band，會唔會睇到另一隊資料？", "不會。切換工作區後，活動、成員、出席及通知都按目前 Band 載入。操作前先確認頁首的 Band 名稱。"],
  ["出席狀態可以改幾多次？", "可以。按另一個狀態會即時切換；再按目前已選狀態會取消選擇，恢復未確認。"],
  ["手機睇月曆會唔會走位？", "頁面會按螢幕寬度調整。若某日有多個活動，可按該日的活動內容進入詳情，或轉到活動清單查看。"],
  ["活動時間未定可以點做？", "新增或編輯活動時可以留空具體時間，再選擇待定、上午、下午或晚上等時段。開始時段不可遲過結束時段。"],
  ["測試會員會唔會出現在正式網站？", "正式環境會按環境規則隱藏 Test Member；預覽環境保留顯示，方便測試。"],
];

function SectionTitle({ icon: Icon, eyebrow, title }: { icon: typeof CalendarDays; eyebrow: string; title: string }) {
  return (
    <div className="mb-5 flex min-w-0 items-start gap-3">
      <div className="rounded-2xl bg-amber-100 p-3 text-amber-700"><Icon size={22} /></div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-700">{eyebrow}</p>
        <h2 className="mt-1 break-words text-2xl font-bold leading-8 text-slate-900">{title}</h2>
      </div>
    </div>
  );
}

export default function Help() {
  return (
    <main className="min-h-screen overflow-x-hidden bg-gradient-to-b from-amber-50 via-white to-slate-50 text-slate-800">
      <div
        className="mx-auto min-w-0 w-full max-w-6xl px-4 py-5 sm:px-6 lg:px-8"
        style={{ width: "100%", maxWidth: "72rem", marginInline: "auto", paddingInline: "var(--fluid-gutter)", boxSizing: "border-box" }}
      >
        <header className="sticky top-0 z-10 mb-8 flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-100 bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
          <div className="flex min-w-0 items-center gap-3">
            <div className="rounded-xl bg-amber-400 p-2 text-amber-950"><CircleHelp size={20} /></div>
            <div className="min-w-0"><p className="text-xs font-medium text-amber-700">新手指南</p><h1 className="break-words font-bold text-slate-900">一睇就明點用</h1></div>
          </div>
          <Link href="/" className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold leading-5 text-slate-700 hover:bg-slate-50"><ArrowLeft size={16} />返回系統</Link>
        </header>

        <section className="mb-10 grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)]">
          <div className="min-w-0 rounded-3xl bg-slate-900 p-7 text-white shadow-xl sm:p-10">
            <p className="mb-3 text-sm font-semibold tracking-wide text-amber-300">30 秒核心用途</p>
            <h2 className="max-w-2xl break-words text-3xl font-black leading-tight sm:text-5xl">一個地方管理 Band 的活動、成員、出席同通知。</h2>
            <p className="mt-5 max-w-2xl break-words text-base leading-7 text-slate-300">先確認目前 Band，再由月曆開始。主管及副主席負責管理，一般成員只需開啟活動詳情更新自己的出席狀態。</p>
            <div className="mt-7 flex flex-wrap gap-3 text-sm font-semibold"><span className="rounded-full bg-white/10 px-4 py-2">1. 登入</span><span className="rounded-full bg-white/10 px-4 py-2">2. 確認 Band</span><span className="rounded-full bg-amber-400 px-4 py-2 text-amber-950">3. 開始操作</span></div>
          </div>
          <div className="min-w-0 rounded-3xl border border-amber-100 bg-white p-6 shadow-sm"><LayoutDashboard className="mb-4 text-amber-600" size={28} /><h2 className="break-words text-xl font-bold text-slate-900">由邊度撳起？</h2><p className="mt-2 break-words leading-7 text-slate-600">日常排練：月曆 → 活動 → 活動詳情。要改會員或 Band 設定：成員管理／Band 管理。要借器材：器材借用。</p><div className="mt-5 rounded-2xl bg-amber-50 p-4 text-sm leading-6 text-amber-900"><strong>小貼士：</strong>頁首顯示目前 Band 名稱，任何寫入前先望一望。</div></div>
        </section>

        <section className="mb-10"><SectionTitle icon={Users} eyebrow="角色導覽" title="三種角色，做嘢位置一樣清楚" /><div className="grid min-w-0 gap-4 md:grid-cols-3">{roles.map(({ icon: Icon, title, text, steps }) => <article key={title} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><Icon className="text-amber-600" size={24} /><h3 className="mt-4 text-lg font-bold text-slate-900">{title}</h3><p className="mt-2 min-h-14 break-words text-sm leading-6 text-slate-600">{text}</p><ol className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm leading-6 text-slate-700">{steps.map((step, i) => <li key={step} className="flex min-w-0 gap-2"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-100 text-xs font-bold text-amber-700">{i + 1}</span><span className="min-w-0 break-words">{step}</span></li>)}</ol></article>)}</div></section>

        <section className="mb-10"><SectionTitle icon={Wrench} eyebrow="畫面導覽" title="每個按鈕撳完會發生咩事" /><div className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="hidden grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)] bg-slate-900 px-4 py-3 text-sm font-bold text-white md:grid"><span>功能</span><span>位置</span><span>效果及注意事項</span></div>{uiGuide.map(([feature, location, effect]) => <div key={feature} className="grid min-w-0 grid-cols-1 gap-1 border-t border-slate-100 px-4 py-4 text-sm leading-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)] md:gap-3"><strong className="min-w-0 break-words text-slate-900">{feature}</strong><span className="min-w-0 break-words text-slate-600">{location}</span><span className="min-w-0 break-words leading-6 text-slate-600">{effect}</span></div>)}</div></section>

        <section className="mb-10 grid gap-6 lg:grid-cols-2"><div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-6"><SectionTitle icon={CheckCircle2} eyebrow="有冇改變地方" title="今次測試及優化對比" /><div className="space-y-3 text-sm leading-6"><p><strong className="text-emerald-800">已改善：</strong>按鈕按壓即時回饋、出席狀態支援重複點擊取消、Band 工作區資料隔離、活動按日期範圍載入、跨裝置快取失效及 Push endpoint 去重。</p><p><strong className="text-slate-700">無改動：</strong>原有 Band、會員、活動、通知及器材借用資料；器材借用仍以新分頁開啟。</p><p><strong className="text-slate-700">測試環境：</strong>預覽環境保留 Test Member，方便測試；正式環境按隔離規則隱藏。</p></div></div><div className="rounded-2xl border border-blue-100 bg-blue-50 p-6"><SectionTitle icon={Settings2} eyebrow="操作小貼士" title="減少誤操作" /><ul className="space-y-3 text-sm leading-6 text-slate-700"><li>• 切換 Band 後先確認頁首名稱，再新增或修改資料。</li><li>• 活動清單只用來查看；出席狀態請在活動詳情內修改。</li><li>• 連續撳同一個出席狀態會取消選擇，唔會重複建立紀錄。</li><li>• 手機畫面較窄時，優先用活動清單查看完整內容。</li></ul></div></section>

        <section className="mb-8"><SectionTitle icon={CircleHelp} eyebrow="FAQ" title="常見問題" /><div className="grid gap-3">{faqs.map(([question, answer]) => <details key={question} className="group rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-slate-900"><span>{question}</span><ChevronDown className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" size={18} /></summary><p className="mt-3 border-t border-slate-100 pt-3 text-sm leading-7 text-slate-600">{answer}</p></details>)}</div></section>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 py-6 text-sm text-slate-500"><span>Band 管理系統使用說明</span><Link href="/" className="font-semibold text-amber-700 hover:text-amber-800">返回月曆</Link></footer>
      </div>
    </main>
  );
}
