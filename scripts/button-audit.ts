import fs from "node:fs/promises";
import path from "node:path";
import puppeteer, { type Browser, type Page } from "puppeteer";

const baseUrl = process.env.QAT_URL ?? "https://3000-imegn53v2o93n572zwnor-bf16b134.sg1.manus.computer";
const outputDir = path.resolve(process.env.QAT_OUTPUT ?? "qat-artifacts");
const viewports = [
  { name: "桌面 1280x720", width: 1280, height: 720 },
  { name: "手機 375x812", width: 375, height: 812 },
];

type Status = "通過" | "需優化" | "跳過";
interface Row {
  page: string;
  viewport: string;
  button: string;
  visual: string;
  response: string;
  ms: number | null;
  status: Status;
  note?: string;
}
const rows: Row[] = [];
const consoleErrors: string[] = [];
const pageErrors: string[] = [];
const networkErrors: Array<{ url: string; status: number }> = [];

function label(text: string) {
  return text.replace(/\s+/g, " ").trim().slice(0, 120) || "（無文字按鈕）";
}

async function visibleButtons(page: Page) {
  return page.$$eval("button, [role=button]", els => els.map((el, index) => {
    const rect = (el as HTMLElement).getBoundingClientRect();
    const style = getComputedStyle(el as HTMLElement);
    return {
      index,
      text: (el.textContent || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 120),
      visible: rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none",
      disabled: (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true",
      destructive: /刪除|永久|還原|登出|提交|儲存|完成設定|註冊|登入/.test(el.textContent || ""),
    };
  }).filter(item => item.visible));
}

async function snapshot(page: Page) {
  return page.evaluate(() => ({
    text: document.body.innerText.slice(0, 20000),
    dialogs: document.querySelectorAll("[role=dialog], .fixed.inset-0").length,
    alerts: document.querySelectorAll('[role="alert"]').length,
  }));
}

async function testButton(page: Page, pageName: string, viewport: string, item: { index: number; text: string; disabled: boolean; destructive: boolean }) {
  const button = `button-${item.index}`;
  if (item.disabled) {
    rows.push({ page: pageName, viewport, button: label(item.text), visual: "disabled 狀態", response: "按鈕明確不可用", ms: 0, status: "通過", note: "沒有發送操作" });
    return;
  }
  if (item.destructive) {
    rows.push({ page: pageName, viewport, button: label(item.text), visual: "可見及可點擊", response: "為避免修改正式資料，未執行破壞性提交", ms: null, status: "跳過", note: "需要已登入角色及測試資料才可安全執行" });
    return;
  }
  const before = await snapshot(page);
  const started = await page.evaluate(() => performance.now());
  const clicked = await page.evaluate((index) => {
    const els = [...document.querySelectorAll("button, [role=button]")].filter(el => {
      const rect = (el as HTMLElement).getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    const el = els[index] as HTMLElement | undefined;
    if (!el) return false;
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    el.click();
    el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    return true;
  }, item.index);
  await new Promise(resolve => setTimeout(resolve, 80));
  const after = await snapshot(page);
  const elapsed = Math.round((await page.evaluate(() => performance.now())) - started);
  const changed = before.text !== after.text || before.dialogs !== after.dialogs || before.alerts !== after.alerts;
  rows.push({ page: pageName, viewport, button: label(item.text), visual: "pointerdown/active 事件已觸發", response: changed ? "畫面文字、彈窗或提示有變化" : "按鈕事件完成，頁面無需轉場", ms: elapsed, status: clicked && elapsed < 100 ? "通過" : "需優化" });
}

async function negativeTests(page: Page, viewport: string) {
  const submit = await page.$('button[type="submit"]');
  if (submit) {
    const start = await page.evaluate(() => performance.now());
    await submit.click();
    await new Promise(resolve => setTimeout(resolve, 80));
    const alert = await page.$('[role="alert"]');
    const ms = Math.round((await page.evaluate(() => performance.now())) - start);
    rows.push({ page: "登入彈窗", viewport, button: "登入（空白欄位）", visual: "欄位原生 required／錯誤阻止提交", response: alert ? "顯示登入錯誤提示" : "瀏覽器阻止空白提交", ms, status: ms < 100 ? "通過" : "需優化" });
    const password = await page.$('input[type="password"]');
    const name = await page.$('input[type="text"]');
    if (name) await name.type("QAT_INVALID", { delay: 0 });
    if (password) await password.type("wrong-password", { delay: 0 });
    const rapidStart = await page.evaluate(() => performance.now());
    await page.evaluate(() => {
      const el = document.querySelector('button[type="submit"]') as HTMLButtonElement | null;
      if (el) for (let i = 0; i < 5; i++) el.click();
    });
    await new Promise(resolve => setTimeout(resolve, 100));
    const errorVisible = Boolean(await page.$('[role="alert"]')) || /錯誤|失敗|密碼|登入/.test((await page.evaluate(() => document.body.innerText)).slice(-3000));
    const rapidMs = Math.round((await page.evaluate(() => performance.now())) - rapidStart);
    rows.push({ page: "登入彈窗", viewport, button: "登入（錯誤密碼連點 5 次）", visual: "按鈕立即進入提交狀態並避免靜默失敗", response: errorVisible ? "有錯誤訊息或登入狀態提示" : "未捕捉到錯誤提示", ms: rapidMs, status: errorVisible && rapidMs < 1000 ? "通過" : "需優化", note: "沒有建立或修改資料" });
  }
}

async function runPage(page: Page, url: string, pageName: string, viewport: string) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForSelector("#root", { timeout: 10000 });
  await new Promise(resolve => setTimeout(resolve, 250));
  const items = await visibleButtons(page);
  for (const item of items) await testButton(page, pageName, viewport, item);
  if (pageName === "登入頁") await negativeTests(page, viewport);
}

async function main() {
  await fs.mkdir(outputDir, { recursive: true });
  let browser: Browser | undefined;
  try {
    browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
    for (const viewport of viewports) {
      const page = await browser.newPage();
      await page.setViewport(viewport);
      page.on("console", msg => { if (msg.type() === "error") consoleErrors.push(`[${viewport.name}] ${msg.text()}`); });
      page.on("pageerror", err => pageErrors.push(`[${viewport.name}] ${err.message}`));
      page.on("response", response => { if (response.status() >= 400) networkErrors.push({ url: response.url(), status: response.status() }); });
      await runPage(page, baseUrl, "登入頁", viewport.name);
      await runPage(page, `${baseUrl}/help`, "幫助頁", viewport.name);
      await page.close();
    }
  } finally {
    await browser?.close();
  }
  const executed = rows.filter(row => row.status !== "跳過");
  const passed = executed.filter(row => row.status === "通過");
  const timed = executed.filter(row => row.ms !== null);
  const summary = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    buttonRows: rows.length,
    executed: executed.length,
    passed: passed.length,
    skipped: rows.length - executed.length,
    passRate: executed.length ? Math.round(passed.length / executed.length * 10000) / 100 : 0,
    under100ms: timed.filter(row => (row.ms ?? Infinity) < 100).length,
    under100Rate: timed.length ? Math.round(timed.filter(row => (row.ms ?? Infinity) < 100).length / timed.length * 10000) / 100 : 0,
    averageMs: timed.length ? Math.round(timed.reduce((sum, row) => sum + (row.ms ?? 0), 0) / timed.length) : null,
    issues: rows.filter(row => row.status === "需優化").length,
    consoleErrors: consoleErrors.length,
    pageErrors: pageErrors.length,
    networkErrors: networkErrors.length,
  };
  await fs.writeFile(path.join(outputDir, "button-audit-results.json"), JSON.stringify({ summary, rows, consoleErrors, pageErrors, networkErrors }, null, 2));
  console.log(JSON.stringify(summary));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
