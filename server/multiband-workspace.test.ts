import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_BAND_WORKSPACE,
  canAccessBand,
  canManageBand,
  makeBandScopeKey,
} from "../shared/bandWorkspace";

const root = resolve(import.meta.dirname, "..");
const schema = readFileSync(resolve(root, "drizzle/schema.ts"), "utf8");
const migration = readFileSync(resolve(root, "drizzle/0015_chemical_talisman.sql"), "utf8");
const managementMigration = readFileSync(resolve(root, "drizzle/0017_parallel_omega_flight.sql"), "utf8");
const router = readFileSync(resolve(root, "server/routers/workspaces.ts"), "utf8");
const switcher = readFileSync(resolve(root, "client/src/components/BandWorkspaceSwitcher.tsx"), "utf8");
const home = readFileSync(resolve(root, "client/src/pages/Home.tsx"), "utf8");
const realtimeSync = readFileSync(resolve(root, "client/src/hooks/useRealtimeSync.ts"), "utf8");

describe("local-only multi-band workspace foundation", () => {
  it("keeps the current band as the migration default", () => {
    expect(DEFAULT_BAND_WORKSPACE).toEqual({ id: 1, name: "慢半拍", slug: "man-ban-pai" });
  });

  it("defines workspace and membership tables without changing live data", () => {
    expect(schema).toContain('mysqlTable("bands"');
    expect(schema).toContain('mysqlTable("band_memberships"');
    expect(schema).toContain('uniqueIndex("band_memberships_band_user_idx")');
    expect(migration).toContain("CREATE TABLE `bands`");
    expect(migration).toContain("CREATE TABLE `band_memberships`");
    expect(migration).not.toContain("DROP TABLE");
    expect(migration).not.toContain("ALTER TABLE `band_");
  });

  it("enforces active membership and management roles in shared contracts", () => {
    expect(canAccessBand({ bandId: 1, status: "active" }, 1)).toBe(true);
    expect(canAccessBand({ bandId: 1, status: "suspended" }, 1)).toBe(false);
    expect(canManageBand({ bandId: 1, status: "active", role: "owner" }, 1)).toBe(true);
    expect(canManageBand({ bandId: 1, status: "active", role: "member" }, 1)).toBe(false);
    expect(makeBandScopeKey(1, "events")).toBe("band:1:events");
  });

  it("exposes protected workspace API procedures", () => {
    expect(router).toContain("protectedProcedure");
    expect(router).toContain("list:");
    expect(router).toContain("create:");
    expect(router).toContain("join:");
    expect(router).toContain("currentUserId");
    expect(router).toContain("switch:");
    expect(router).toContain("issueLocalAdminSession");
  });

  it("supports Band lifecycle and membership management without destructive migration", () => {
    expect(schema).toContain('isActive: int("isActive")');
    expect(managementMigration).toContain("ADD `isActive` int DEFAULT 1 NOT NULL");
    expect(router).toContain("manageList:");
    expect(router).toContain("rename:");
    expect(router).toContain("setActive:");
    expect(router).toContain("delete:");
    expect(router).toContain("memberships:");
    expect(router).toContain("setMembership:");
    expect(router).toContain("memberDirectory:");
    expect(router).toContain("moveMember:");
    expect(router).toContain("requireBandManager");
  });

  it("selects a Band-local member as the Band-scoped vice chair", () => {
    expect(router).toContain('role: z.enum(["owner", "admin", "member"])');
    expect(router).toContain("副主席");
    expect(router).toContain("setLocalViceChair:");
    expect(router).toContain("setBandViceAdminMember");
    const workspaceDb = readFileSync(resolve(root, "server/workspaceDb.ts"), "utf8");
    expect(workspaceDb).toContain("viceAdminMemberId: bands.viceAdminMemberId");
    expect(home).toContain("trpc.workspaces.memberDirectory.useQuery");
    expect(home).toContain("trpc.workspaces.setLocalViceChair.useMutation");
    expect(home).toContain("localViceChairCandidates");
    expect(home).not.toContain("managementMembershipsQuery");
    expect(home).toContain("設定為副主席");
    expect(home).toContain("解除副主席");
  });

  it("refreshes the management list before selecting a newly created Band", () => {
    expect(home).toContain("setSelectedManagementBandId(createdBandId);");
    expect(home).toContain("utils.workspaces.manageList.invalidate()");
    expect(home).toContain('type="button"');
  });

  it("connects the real switcher to the Home header and refreshes scoped data", () => {
    expect(home).toContain('trpc.workspaces.list.useQuery');
    expect(home).toContain('trpc.workspaces.switch.useMutation');
    expect(home).toContain('<BandWorkspaceSwitcher');
    expect(home).toContain('utils.band.getEvents.invalidate()');
    expect(home).toContain('sessionStorage.setItem("bandActiveBandId"');
    expect(home).toContain("showBandManagement");
    expect(home).not.toContain("showNotificationCenter");
    expect(home).not.toContain("通知中心");
    expect(home).toContain("showPushNotificationSettings");
    expect(home).toContain("目前 Band");
    expect(home).toContain("selectedBandMemberId");
    expect(home).toContain("memberTargetBandId");
    expect(home).not.toContain("輸入 Manus 使用者 ID");
    expect(home).toContain("setShowBandManagement(false);");
  });

  it("keeps the future workspace switcher responsive and hidden for one Band", () => {
    expect(switcher).toContain("workspaces.length <= 1");
    expect(switcher).toContain("切換樂隊工作區");
    expect(switcher).toContain("min-w-0");
  });

  it("keeps disabled Bands visible until an explicit delete", () => {
    expect(home).toContain("停用此 Band");
    expect(home).toContain("刪除 Band");
    expect(home).toContain("window.confirm");
    expect(home).toContain("不能刪除預設 Band");
  });

  it("supports Band-scoped logo updates for the chairman or vice chair", () => {
    expect(schema).toContain('logoUrl: text("logoUrl")');
    expect(router).toContain("logoDataUrl: z.string().max(12_000_000).optional().nullable()");
    expect(router).toContain("storagePut");
    expect(router).toContain("bands/${input.bandId}/logo-");
    expect(home).toContain("renameBandLogoDataUrl");
    expect(home).toContain("選擇 Logo 圖片");
    expect(home).toContain("移除 Logo");
    expect(home).toContain('activeBandId === 1 ? "/logo.png" : null');
  });

  it("refreshes open login pages immediately after a member is moved", () => {
    expect(router).toContain('emit("member:transferred"');
    expect(router).toContain("CACHE_KEYS.BAND_MEMBERS(result.sourceBandId)");
    expect(router).toContain("CACHE_KEYS.BAND_MEMBERS(result.targetBandId)");
    expect(realtimeSync).toContain("member:transferred");
    expect(realtimeSync).toContain("getLoginMembers");
  });

  it("keeps member login directory-free while vice chair login selects a Band", () => {
    expect(home).toContain('id="member-login-name"');
    expect(home).toContain('id="member-login-password"');
    expect(home).toContain("{ name: memberName, password }");
    expect(home).not.toContain("getLoginMembers.useQuery");
    expect(home).toContain('id="vice-login-band"');
    expect(home).toContain("setLoginBandId(0);");
    expect(home).toContain("setLoginBandSelected(false);");
  });
});
