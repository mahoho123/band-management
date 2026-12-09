import { and, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { bandRolePermissions, type BandRolePermission } from "../drizzle/schema";
import { getDb } from "./db";
import { getBandMembership } from "./workspaceDb";

export const PERMISSION_KEYS = [
  "calendar.view",
  "calendar.edit",
  "events.view",
  "events.create",
  "events.edit",
  "events.delete",
  "attendance.view",
  "attendance.edit",
  "members.view",
  "members.create",
  "members.edit",
  "members.delete",
  "workspace.switch",
  "workspace.manage",
  "equipment.view",
  "equipment.manage",
  "notifications.view",
  "notifications.send",
  "push.manage",
  "help.view",
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type PermissionRole = "vice_admin" | "member";

/**
 * All permission rows use these canonical keys. Local login sessions use
 * `vice-admin`, workspace memberships use `admin`, and older integrations may
 * send Chinese or `vice_captain`; normalize them before comparing or saving.
 */
export function normalizePermissionRole(value: unknown): "owner" | PermissionRole | null {
  const normalized = String(value ?? "").trim().toLowerCase().replace(/[-\s]+/g, "_");
  if (["owner", "chairman", "admin", "主管"].includes(normalized)) return "owner";
  if (["vice_admin", "vice_captain", "vice_chairman", "vicepresident", "副主席", "副會長"].includes(normalized)) return "vice_admin";
  if (["member", "user", "成員", "會員"].includes(normalized)) return "member";
  return null;
}

export const PERMISSION_DEFINITIONS: ReadonlyArray<{
  key: PermissionKey;
  label: string;
  category: string;
}> = [
  { key: "calendar.view", label: "查看月曆", category: "月曆" },
  { key: "calendar.edit", label: "編輯假期及日期資料", category: "月曆" },
  { key: "events.view", label: "查看活動", category: "活動" },
  { key: "events.create", label: "新增活動", category: "活動" },
  { key: "events.edit", label: "編輯活動", category: "活動" },
  { key: "events.delete", label: "刪除活動", category: "活動" },
  { key: "attendance.view", label: "查看出席狀態", category: "出席" },
  { key: "attendance.edit", label: "更新出席狀態", category: "出席" },
  { key: "members.view", label: "查看成員", category: "成員" },
  { key: "members.create", label: "新增成員", category: "成員" },
  { key: "members.edit", label: "編輯成員", category: "成員" },
  { key: "members.delete", label: "刪除成員", category: "成員" },
  { key: "workspace.switch", label: "切換 Band", category: "Band 工作區" },
  { key: "workspace.manage", label: "管理 Band 工作區", category: "Band 工作區" },
  { key: "equipment.view", label: "查看器材借用平台", category: "器材借用" },
  { key: "equipment.manage", label: "管理器材借用", category: "器材借用" },
  { key: "notifications.view", label: "查看通知", category: "通知" },
  { key: "notifications.send", label: "發送通知", category: "通知" },
  { key: "push.manage", label: "管理推播設定", category: "推播" },
  { key: "help.view", label: "查看幫助及指南", category: "幫助" },
];

const DEFAULT_VICE_ADMIN_PERMISSIONS = new Set<PermissionKey>([
  "calendar.view",
  "calendar.edit",
  "events.view",
  "events.create",
  "events.edit",
  "attendance.view",
  "members.view",
  "members.edit",
  "equipment.view",
  "notifications.view",
  "push.manage",
  "help.view",
]);

const DEFAULT_MEMBER_PERMISSIONS = new Set<PermissionKey>([
  "calendar.view",
  "events.view",
  "attendance.view",
  "attendance.edit",
  "members.view",
  "equipment.view",
  "help.view",
]);

export function defaultPermissionEnabled(role: PermissionRole, key: PermissionKey) {
  return role === "vice_admin"
    ? DEFAULT_VICE_ADMIN_PERMISSIONS.has(key)
    : DEFAULT_MEMBER_PERMISSIONS.has(key);
}

export type PermissionRow = {
  key: PermissionKey;
  label: string;
  category: string;
  viceAdmin: boolean;
  member: boolean;
};

export async function listBandRolePermissions(bandId: number): Promise<PermissionRow[]> {
  const db = await getDb();
  const saved = db
    ? await db.select().from(bandRolePermissions).where(eq(bandRolePermissions.bandId, bandId))
    : [];
  const savedMap = new Map(
    saved.flatMap(row => {
      const role = normalizePermissionRole(row.role);
      return role && role !== "owner" ? [[`${role}:${row.permissionKey}`, row.enabled === 1] as const] : [];
    }),
  );

  return PERMISSION_DEFINITIONS.map(definition => ({
    ...definition,
    viceAdmin: savedMap.get(`vice_admin:${definition.key}`) ?? defaultPermissionEnabled("vice_admin", definition.key),
    member: savedMap.get(`member:${definition.key}`) ?? defaultPermissionEnabled("member", definition.key),
  }));
}

export async function setBandRolePermission(
  bandId: number,
  role: PermissionRole,
  permissionKey: PermissionKey,
  enabled: boolean,
) {
  const db = await getDb();
  if (!db) throw new Error("資料庫未連線，無法儲存權限設定");
  const canonicalRole = normalizePermissionRole(role);
  if (canonicalRole !== "vice_admin" && canonicalRole !== "member") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "角色代號無效" });
  }
  await db.insert(bandRolePermissions).values({
    bandId,
    role: canonicalRole,
    permissionKey,
    enabled: enabled ? 1 : 0,
  }).onDuplicateKeyUpdate({
    set: { enabled: enabled ? 1 : 0, updatedAt: new Date() },
  });
  return { bandId, role, permissionKey, enabled } as const;
}

async function resolvePermissionRole(
  ctx: {
    localAdmin: { bandId: number } | null;
    localViceAdmin?: { bandId: number } | null;
    localMember: { bandId: number } | null;
    user: { id: number | string } | null;
  },
  bandId: number,
): Promise<"owner" | PermissionRole> {
  if (ctx.localAdmin) {
    if (ctx.localAdmin.bandId !== bandId) {
      throw new TRPCError({ code: "FORBIDDEN", message: "主管目前未切換到此 Band" });
    }
    return "owner";
  }
  if (ctx.localViceAdmin) {
    if (ctx.localViceAdmin.bandId !== bandId) {
      throw new TRPCError({ code: "FORBIDDEN", message: "副主席只可以存取所屬 Band" });
    }
    return "vice_admin";
  }
  if (ctx.localMember) {
    if (ctx.localMember.bandId !== bandId) {
      throw new TRPCError({ code: "FORBIDDEN", message: "成員只可以存取所屬 Band" });
    }
    return "member";
  }
  if (ctx.user) {
    const membership = await getBandMembership(Number(ctx.user.id), bandId);
    if (!membership) throw new TRPCError({ code: "FORBIDDEN", message: "你沒有權限查看此 Band" });
    const normalizedRole = normalizePermissionRole(membership.role);
    if (normalizedRole === "owner") return "owner";
    if (normalizedRole === "vice_admin" || normalizedRole === "member") return normalizedRole;
    throw new TRPCError({ code: "FORBIDDEN", message: "會員角色無效" });
  }
  throw new TRPCError({ code: "UNAUTHORIZED", message: "請先登入" });
}

export async function getMyBandPermissionMap(
  ctx: {
    localAdmin: { bandId: number } | null;
    localViceAdmin?: { bandId: number } | null;
    localMember: { bandId: number } | null;
    user: { id: number | string } | null;
  },
  bandId: number,
) {
  const role = await resolvePermissionRole(ctx, bandId);
  if (role === "owner") {
    return Object.fromEntries(PERMISSION_KEYS.map(key => [key, true])) as Record<PermissionKey, boolean>;
  }
  const rows = await listBandRolePermissions(bandId);
  return Object.fromEntries(rows.map(row => [
    row.key,
    role === "vice_admin" ? row.viceAdmin : row.member,
  ])) as Record<PermissionKey, boolean>;
}

export async function requireBandPermission(
  ctx: {
    localAdmin: { bandId: number } | null;
    localViceAdmin?: { bandId: number } | null;
    localMember: { bandId: number } | null;
    user: { id: number | string } | null;
  },
  bandId: number,
  permissionKey: PermissionKey,
) {
  const role = await resolvePermissionRole(ctx, bandId);
  if (role === "owner") return { role } as const;
  const enabled = (await listBandRolePermissions(bandId)).find(item =>
    item.key === permissionKey && (role === "vice_admin" ? item.viceAdmin : item.member),
  );
  if (!enabled) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "此功能目前未開放給你的角色",
    });
  }
  return { role } as const;
}

export async function requireGlobalChairman(ctx: { localAdmin: unknown }) {
  if (!ctx.localAdmin) {
    throw new TRPCError({ code: "FORBIDDEN", message: "只有主管可以修改角色權限" });
  }
}

export function isPermissionKey(value: string): value is PermissionKey {
  return (PERMISSION_KEYS as readonly string[]).includes(value);
}

export type SavedBandRolePermission = BandRolePermission;
