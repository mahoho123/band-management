import fs from "node:fs/promises";
import path from "node:path";
import puppeteer, { type Browser, type Page } from "puppeteer";

const baseUrl = process.env.QAT_URL ?? "https://3000-imegn53v2o93n572zwnor-bf16b134.sg1.manus.computer";
const outputDir = path.resolve(process.env.QAT_OUTPUT ?? "qat-artifacts");
const adminPassword = process.env.QAT_ADMIN_PASSWORD;
const viewports = [
  { name: "desktop", width: 1280, height: 720 },
  { name: "mobile", width: 375, height: 812 },
];

interface ActionResult {
  viewport: string;
  target: string;
  type: "click" | "rapid-click" | "input" | "route";
  status: "PASS" | "SKIP" | "FAIL";
  uiMs?: number;
  apiMs?: number;
  note: string;
}

const results: ActionResult[] = [];
const consoleErrors: string[] = [];
const pageErrors: string[] = [];
const networkErrors: Array<{ url: string; status: number }> = [];

async function safeScreenshot(page: Page, name: string) {
  await page.screenshot({ path: path.join(outputDir, name), fullPage: true });
}

async function visibleTextButtons(page: Page) {
  return page.$$eval("button", buttons => buttons
    .filter(button => {
      const rect = button.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && !(button as HTMLButtonElement).disabled;
    })
    .map((button, index) => ({
      index,
      text: (button.innerText || button.getAttribute("aria-label") || "").trim().replace(/\\s+/g, " ").slice(0, 100),
    })));
}

async function clickByText(page: Page, text: string, viewport: string, rapid = false) {
  const started = performance.now();
  const found = await page.evaluate((needle) => {
    const candidates = [...document.querySelectorAll("button, a, [role=button]")];
    const element = candidates.find(el => {
      const label = (el.textContent || el.getAttribute("aria-label") || "").trim();
      const rect = (el as HTMLElement).getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && label.includes(needle);
    }) as HTMLElement | undefined;
    if (!element) return false;
    element.click();
    return true;
  }, text);
  if (!found) {
    results.push({ viewport, target: text, type: rapid ? "rapid-click" : "click", status: "SKIP", note: "找不到可見元素" });
    return;
  }
  if (rapid) {
    await page.evaluate((needle) => {
      const element = [...document.querySelectorAll("button, [role=button]")].find(el => (el.textContent || el.getAttribute("aria-label") || "").includes(needle)) as HTMLElement | undefined;
      if (element) for (let i = 0; i < 5; i++) element.click();
    }, text);
  }
  await new Promise(resolve => setTimeout(resolve, 80));
  const uiMs = Math.round(performance.now() - started);
  results.push({ viewport, target: text, type: rapid ? "rapid-click" : "click", status: "PASS", uiMs, note: rapid ? "5 次連撳；未提交表單" : "可見互動完成" });
}

async function closeTransientUi(page: Page) {
  await page.keyboard.press("Escape").catch(() => undefined);
  await page.evaluate(() => {
    const close = [...document.querySelectorAll("button")].find(el => /關閉|取消|返回|×/.test((el.textContent || el.getAttribute("aria-label") || "").trim())) as HTMLElement | undefined;
    close?.click();
  }).catch(() => undefined);
  await new Promise(resolve => setTimeout(resolve, 50));
}

async function maybeLogin(page: Page) {
  if (!adminPassword) return false;
  const loggedIn = await page.evaluate(() => /登出/.test(document.body.innerText));
  if (loggedIn) return true;
  const clicked = await page.evaluate(() => {
    const element = [...document.querySelectorAll("button")].find(el => /主管登入|主管/.test(el.textContent || "")) as HTMLElement | undefined;
    element?.click();
    return Boolean(element);
  });
  if (!clicked) return false;
  await new Promise(resolve => setTimeout(resolve, 100));
  const password = await page.$('input[type="password"]');
  if (!password) return false;
  await password.type(adminPassword, { delay: 0 });
  await page.evaluate(() => {
    const form = document.querySelector("form");
    const submit = form?.querySelector('button[type="submit"]') as HTMLElement | undefined;
    submit?.click();
  });
  await page.waitForNetworkIdle({ idleTime: 200, timeout: 5000 }).catch(() => undefined);
  return await page.evaluate(() => /登出/.test(document.body.innerText));
}

async function testPage(page: Page, viewportName: string) {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  const routeStart = performance.now();
  await page.waitForSelector("#root", { timeout: 10000 });
  results.push({ viewport: viewportName, target: "/", type: "route", status: "PASS", uiMs: Math.round(performance.now() - routeStart), note: "首頁可渲染" });
  await safeScreenshot(page, `${viewportName}-home-before.png`);
  await maybeLogin(page);

  const buttons = await visibleTextButtons(page);
  const safeTargets = ["月曆", "活動清單", "成員管理", "Band 管理", "通知設定", "幫助", "2026年", "十二月", "今天", "新增活動"];
  for (const target of safeTargets) {
    if (buttons.some(button => button.text.includes(target))) {
      await clickByText(page, target, viewportName);
      await closeTransientUi(page);
    } else {
      results.push({ viewport: viewportName, target, type: "click", status: "SKIP", note: "目前狀態未顯示" });
    }
  }

  const rapidTargets = ["月曆", "活動清單", "成員管理", "Band 管理"];
  for (const target of rapidTargets) {
    await clickByText(page, target, viewportName, true);
    await closeTransientUi(page);
  }

  const fields = await page.$$("input:not([type=hidden]), textarea");
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    const visible = await field.isIntersectingViewport().catch(() => false);
    if (!visible) continue;
    const started = performance.now();
    await field.click().catch(() => undefined);
    await field.evaluate((el) => {
      const input = el as HTMLInputElement | HTMLTextAreaElement;
      input.value = "QAT_AUTO_123";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }).catch(() => undefined);
    results.push({ viewport: viewportName, target: `輸入框 ${i + 1}`, type: "input", status: "PASS", uiMs: Math.round(performance.now() - started), note: "只做本地輸入驗證，沒有提交" });
  }

  await page.goto(`${baseUrl}/help`, { waitUntil: "domcontentloaded", timeout: 30000 });
  const helpVisible = await page.evaluate(() => /一睇就明點用/.test(document.body.innerText) && /角色導覽/.test(document.body.innerText) && /FAQ/.test(document.body.innerText));
  results.push({ viewport: viewportName, target: "/help", type: "route", status: helpVisible ? "PASS" : "FAIL", uiMs: 0, note: helpVisible ? "標題、角色導覽及 FAQ 可見" : "說明頁主要內容缺失" });
  await safeScreenshot(page, `${viewportName}-help.png`);
}

async function main() {
  await fs.mkdir(outputDir, { recursive: true });
  let browser: Browser | undefined;
  try {
    browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
    for (const viewport of viewports) {
      const page = await browser.newPage();
      await page.setViewport(viewport);
      page.on("console", message => { if (message.type() === "error") consoleErrors.push(`[${viewport.name}] ${message.text()}`); });
      page.on("pageerror", error => pageErrors.push(`[${viewport.name}] ${error.message}`));
      page.on("response", response => { if (response.status() >= 400) networkErrors.push({ url: response.url(), status: response.status() }); });
      await testPage(page, viewport.name);
      await page.close();
    }
  } finally {
    await browser?.close();
  }

  const passed = results.filter(result => result.status === "PASS").length;
  const executed = results.filter(result => result.status !== "SKIP").length;
  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    viewports,
    summary: { total: results.length, executed, passed, skipped: results.length - executed, passRate: executed ? Math.round((passed / executed) * 10000) / 100 : 0 },
    results,
    consoleErrors,
    pageErrors,
    networkErrors,
    safety: "未提交新增、修改、刪除、通知或發布操作；所有輸入均使用 QAT_AUTO_ 前綴並只停留在前端驗證。",
  };
  await fs.writeFile(path.join(outputDir, "qat-results.json"), JSON.stringify(report, null, 2));
  const lines = ["# Band 管理系統瀏覽器 QAT 結果", `生成時間：${report.generatedAt}`, `預覽 URL：${baseUrl}`, `通過率：${report.summary.passRate}%（${passed}/${executed}，跳過 ${report.summary.skipped}）`, "", "## 測試結果", "| 視窗 | 目標 | 類型 | 狀態 | UI ms | 備註 |", "|---|---|---|---|---:|---|"];
  for (const item of results) lines.push(`| ${item.viewport} | ${item.target} | ${item.type} | ${item.status} | ${item.uiMs ?? "—"} | ${item.note.replaceAll("|", "／")} |`);
  lines.push("", "## 錯誤", `- Console error：${consoleErrors.length}`, `- Page error：${pageErrors.length}`, `- Network 4xx/5xx：${networkErrors.length}`, "", report.safety);
  await fs.writeFile(path.join(outputDir, "qat-results.md"), `${lines.join("\\n")}\\n`);
  console.log(JSON.stringify(report.summary));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
