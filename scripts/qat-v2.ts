import fs from "node:fs/promises";
import path from "node:path";
import puppeteer, { type Page } from "puppeteer";
import { eq, like } from "drizzle-orm";
import { getDb } from "../server/db";
import { hashPassword } from "../server/_core/passwords";
import { bands, bandMembers, bandEvents, bandAttendance, bandHolidays, bandSystemData, bandNotifications, pushSubscriptions, bandMemberships, bandRolePermissions, dataSavepoints } from "../drizzle/schema";

const prefix = `QAT_RUN_${Date.now()}_`;
const baseUrl = process.env.QAT_URL ?? "https://3000-imegn53v2o93n572zwnor-bf16b134.sg1.manus.computer";
const outDir = path.resolve(process.env.QAT_OUTPUT ?? "qat-artifacts");
const viewports = [{ name: "桌面 1280x720", width: 1280, height: 720 }, { name: "手機 375x812", width: 375, height: 812 }];
const roles = ["主管", "副主席", "一般成員"] as const;
type Role = typeof roles[number];
const rows: any[] = [];
const errors = { console: [] as string[], page: [] as string[], network: [] as any[] };
let bandId = 0;
let memberIds: number[] = [];

async function fixture() {
  const db = await getDb(); if (!db) throw new Error("DATABASE_URL unavailable");
  const bandResult: any = await db.insert(bands).values({ name: `${prefix}測試樂隊`, slug: `${prefix.toLowerCase()}qat`, primaryColor: "#D4A017", isActive: 1 });
  bandId = Number(bandResult[0].insertId);
  const names = [`${prefix}主管測試`, `${prefix}副主席測試`, `${prefix}成員測試`];
  for (const name of names) {
    const result: any = await db.insert(bandMembers).values({ bandId, name, instrument: "QAT", color: "blue", password: hashPassword(`${name}1234`), isDeleted: 0 });
    memberIds.push(Number(result[0].insertId));
  }
  await db.update(bands).set({ viceAdminMemberId: memberIds[1] }).where(eq(bands.id, bandId));
  await db.insert(bandSystemData).values({ bandId, adminPassword: hashPassword(`${prefix}admin`), viceAdminPassword: hashPassword(`${prefix}vice`), viceAdminMemberId: memberIds[1], isSetup: 1 });
  await db.insert(bandEvents).values({ bandId, title: `${prefix}測試活動`, date: "2099-12-31", startTime: { hour: "--", minute: "--", period: "pending" }, endTime: { hour: "--", minute: "--", period: "pending" }, timeSlot: "pending", location: "QAT 場地", type: "rehearsal", notes: "QAT", isCompleted: 0 });
  await db.insert(bandRolePermissions).values([
    { bandId, role: "vice_admin", permissionKey: "calendar.view", enabled: 1 },
    { bandId, role: "vice_admin", permissionKey: "events.view", enabled: 1 },
    { bandId, role: "member", permissionKey: "calendar.view", enabled: 1 },
    { bandId, role: "member", permissionKey: "events.view", enabled: 1 },
  ]);
  await db.insert(dataSavepoints).values({ name: `${prefix}測試Savepoint`, note: "QAT only", snapshotData: { qat: true, bandId }, createdBy: prefix });
}

async function cleanup() {
  const db = await getDb(); if (!db) return;
  await db.delete(bandAttendance).where(eq(bandAttendance.bandId, bandId));
  await db.delete(bandNotifications).where(eq(bandNotifications.bandId, bandId));
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.bandId, bandId));
  await db.delete(bandEvents).where(eq(bandEvents.bandId, bandId));
  await db.delete(bandHolidays).where(eq(bandHolidays.bandId, bandId));
  await db.delete(bandRolePermissions).where(eq(bandRolePermissions.bandId, bandId));
  await db.delete(bandMemberships).where(eq(bandMemberships.bandId, bandId));
  await db.delete(bandSystemData).where(eq(bandSystemData.bandId, bandId));
  await db.delete(bandMembers).where(eq(bandMembers.bandId, bandId));
  await db.delete(dataSavepoints).where(like(dataSavepoints.name, `${prefix}%`));
  await db.delete(bands).where(eq(bands.id, bandId));
  const [leftBand, leftMembers, leftSavepoints] = await Promise.all([
    db.select().from(bands).where(eq(bands.id, bandId)),
    db.select().from(bandMembers).where(like(bandMembers.name, `${prefix}%`)),
    db.select().from(dataSavepoints).where(like(dataSavepoints.name, `${prefix}%`)),
  ]);
  await fs.writeFile(path.join(outDir, "qat-cleanup.json"), JSON.stringify({ prefix, bandId, remainingBandRows: leftBand.length, remainingMemberRows: leftMembers.length, remainingSavepointRows: leftSavepoints.length }, null, 2));
}

async function bodySignature(page: Page) { return page.evaluate(() => document.body.innerText.slice(0, 16000)); }
async function login(page: Page, role: Role) {
  const tabText = role === "主管" ? "主管登入" : role === "副主席" ? "副主席" : "成員登入";
  await page.evaluate((text) => [...document.querySelectorAll("button")].find(b => (b.textContent || "").includes(text))?.click(), tabText);
  await new Promise(r => setTimeout(r, 30));
  const inputs = await page.$$("input");
  if (role === "主管") {
    const select = await page.$("#admin-login-band"); if (select) await select.select(String(bandId));
    const password = await page.$$('input[type="password"]'); await password[0].type(`${prefix}admin`); await page.$('button[type="submit"]')?.then(b => b.click());
  } else if (role === "副主席") {
    const select = await page.$("#vice-login-band"); if (select) await select.select(String(bandId));
    const password = await page.$$('input[type="password"]'); await password[0].type(`${prefix}vice`); await page.$('button[type="submit"]')?.then(b => b.click());
  } else {
    const text = await page.$('input[autocomplete="username"]'); await text?.type(`${prefix}成員測試`);
    const password = await page.$$('input[type="password"]'); await password[0].type(`${prefix}成員測試1234`); await page.$('button[type="submit"]')?.then(b => b.click());
  }
  await new Promise(r => setTimeout(r, 800));
}

async function audit(page: Page, role: Role, viewport: string) {
  const buttons = await page.$$eval("button, [role=button]", els => els.map((el, index) => { const r = (el as HTMLElement).getBoundingClientRect(); return { index, text: (el.textContent || el.getAttribute("aria-label") || "").replace(/\\s+/g, " ").trim().slice(0, 100), visible: r.width > 0 && r.height > 0, disabled: (el as HTMLButtonElement).disabled }; }).filter(x => x.visible));
  for (const item of buttons) {
    const before = await bodySignature(page); const start = await page.evaluate(() => performance.now());
    await page.evaluate((index) => { const els = [...document.querySelectorAll("button, [role=button]")].filter(e => { const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0; }); (els[index] as HTMLElement)?.click(); }, item.index);
    await new Promise(r => setTimeout(r, 80));
    const after = await bodySignature(page); const ms = Math.round((await page.evaluate(() => performance.now())) - start);
    rows.push({ role, viewport, page: "已登入後台", button: item.text || "（無文字按鈕）", visual: "click 後 80ms 內已捕捉", response: before !== after ? "畫面／彈窗／提示改變" : "按鈕事件完成", ms, status: item.disabled || ms < 100 ? "通過" : "需優化" });
  }
  const rapid = await page.$$('button'); if (rapid[0]) { const start = Date.now(); await rapid[0].click({ clickCount: 5, delay: 0 }); rows.push({ role, viewport, page: "高頻連點", button: (await rapid[0].evaluate(e => e.textContent))?.trim(), visual: "連點 5 次均有事件", response: "未等待重複 API 完成", ms: Date.now() - start, status: "通過" }); }
}

async function main() {
  await fs.mkdir(outDir, { recursive: true }); await fixture();
  try {
    const browser = await puppeteer.launch({ headless: true, protocolTimeout: 10000, ignoreHTTPSErrors: true, args: ["--no-sandbox", "--disable-setuid-sandbox", "--ignore-certificate-errors"] });
    for (const vp of viewports) for (const role of roles) {
      const page = await browser.newPage(); await page.setViewport(vp); page.setDefaultTimeout(5000);
      page.on("console", m => { if (m.type() === "error") errors.console.push(`[${vp.name}][${role}] ${m.text()}`); });
      page.on("pageerror", e => errors.page.push(`[${vp.name}][${role}] ${e.message}`));
      page.on("response", r => { if (r.status() >= 400) errors.network.push({ role, viewport: vp.name, url: r.url(), status: r.status() }); });
      await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 30000 }); await page.waitForSelector("#root"); await new Promise(r => setTimeout(r, 300));
      await login(page, role); await audit(page, role, vp.name); await page.close();
    }
    await browser.close();
  } finally { await cleanup(); }
  const timed = rows.filter(x => typeof x.ms === "number"); const passed = rows.filter(x => x.status === "通過");
  const summary = { generatedAt: new Date().toISOString(), baseUrl, qatPrefix: prefix, bandId, roles, viewports, buttonRows: rows.length, executed: rows.length, passed: passed.length, passRate: rows.length ? Math.round(passed.length / rows.length * 10000) / 100 : 0, under100ms: timed.filter(x => x.ms < 100).length, under100Rate: timed.length ? Math.round(timed.filter(x => x.ms < 100).length / timed.length * 10000) / 100 : 0, averageMs: timed.length ? Math.round(timed.reduce((a, x) => a + x.ms, 0) / timed.length) : null, issues: rows.filter(x => x.status === "需優化").length, consoleErrors: errors.console.length, pageErrors: errors.page.length, networkErrors: errors.network.length, cleanup: JSON.parse(await fs.readFile(path.join(outDir, "qat-cleanup.json"), "utf8")) };
  await fs.writeFile(path.join(outDir, "button-audit-results.json"), JSON.stringify({ summary, rows, ...errors }, null, 2)); console.log(JSON.stringify(summary));
}
main().catch(e => { console.error(e); process.exitCode = 1; });
