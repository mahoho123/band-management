import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { issueLocalAdminSession } from "../_core/localMemberSession";
import { getIO } from "../_core/socket";
import { storagePut } from "../storage";
import { CACHE_KEYS, deleteFromCache, deleteFromSharedCache, clearCacheByPrefix, clearSharedCacheByPrefix } from "../cache";
import {
  addBandMembership,
  createBandWorkspace,
  getBandMembership,
  listBandMemberships,
  listManagedMemberDirectory,
  listManagedBands,
  listActiveBands,
  listAccessibleBands,
  deleteBandWorkspace,
  getBand,
  getBandBySlug,
  moveBandMember,
  setBandMembership,
  updateBandWorkspace,
} from "../workspaceDb";
import { setBandViceAdminMember } from "../db";
import { createDataSavepoint, getDataSavepoint, listDataSavepoints, restoreDataSavepoint } from "../db";
import { getMyBandPermissionMap, isPermissionKey, listBandRolePermissions, requireGlobalChairman, setBandRolePermission, type PermissionKey, type PermissionRole } from "../permissions";

function currentUserId(user: { id: number | string }) {
  const id = Number(user.id);
  if (!Number.isInteger(id) || id < 1) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "登入身份無效" });
  }
  return id;
}

async function requireBandManager(ctx: any, bandId: number) {
  const identity = ctx.localAdmin?.userId ?? ctx.user?.id;
  if (!identity) throw new TRPCError({ code: "UNAUTHORIZED", message: "請先登入主管帳戶" });
  const userId = currentUserId({ id: identity });
  // A verified local主管 session is the global Band manager.  Do not require
  // a separate membership row for every historical or newly created Band.
  if (ctx.localAdmin) {
    return { userId, membership: { bandId, role: "owner" as const, status: "active" as const } };
  }
  const membership = await getBandMembership(userId, bandId);
  if (!membership || (membership.role !== "owner" && membership.role !== "admin")) {
    throw new TRPCError({ code: "FORBIDDEN", message: "只有主管或獲授權的副主席可以管理此 Band" });
  }
  return { userId, membership };
}

function csvEscape(value: unknown) {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  return `"${String(text).replace(/"/g, '""')}"`;
}

function snapshotToCsv(snapshot: Record<string, unknown[]>) {
  const lines = ["table,row"];
  for (const [table, rows] of Object.entries(snapshot)) {
    for (const row of rows) lines.push(`${csvEscape(table)},${csvEscape(row)}`);
  }
  return lines.join("\n");
}

export const workspaceRouter = router({
  loginList: publicProcedure.query(() => listActiveBands()),

  list: publicProcedure.query(({ ctx }) => {
    const userId = ctx.localAdmin?.userId ?? ctx.user?.id;
    return userId
      ? ctx.localAdmin
        // 工作區切換器只列出啟用中的 Band；已停用 Band 仍由 manageList
        // 提供給 Band 管理頁處理，避免畫面顯示一個必然被 switch 拒絕的選項。
        ? listManagedBands(currentUserId({ id: userId }), true, true)
        : listAccessibleBands(currentUserId({ id: userId }))
      : [];
  }),

  manageList: publicProcedure.query(async ({ ctx }) => {
    const identity = ctx.localAdmin?.userId ?? ctx.user?.id;
    if (!identity) throw new TRPCError({ code: "UNAUTHORIZED", message: "請先登入主管帳戶" });
    return listManagedBands(currentUserId({ id: identity }), Boolean(ctx.localAdmin));
  }),

  switch: publicProcedure
    .input(z.object({ bandId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.localAdmin?.userId ?? ctx.user?.id;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "請先登入主管帳戶" });
      }
      const membership = await getBandMembership(currentUserId({ id: userId }), input.bandId);
      const globalBand = ctx.localAdmin ? await getBand(input.bandId) : null;
      if (!membership && (!globalBand || globalBand.isActive !== 1)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "你沒有權限切換到此 Band" });
      }
      if (ctx.localAdmin) {
        const sessionToken = await issueLocalAdminSession(ctx.res, ctx.req, ctx.localAdmin.name, currentUserId({ id: userId }), input.bandId);
        return { success: true, bandId: input.bandId, sessionToken } as const;
      }
      return { success: true, bandId: input.bandId } as const;
    }),

  create: publicProcedure
    .input(z.object({
      name: z.string().trim().min(1).max(255),
      slug: z.string().trim().regex(/^[a-z0-9-]+$/).max(120).optional(),
      logoUrl: z.string().url().optional().nullable(),
      primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#D4A017"),
    }))
    .mutation(({ ctx, input }) => {
      const userId = ctx.localAdmin?.userId ?? ctx.user?.id;
      if (!userId) throw new TRPCError({ code: "UNAUTHORIZED", message: "請先登入" });
      return createBandWorkspace(input, currentUserId({ id: userId }));
    }),

  rename: publicProcedure
    .input(z.object({
      bandId: z.number().int().positive(),
      name: z.string().trim().min(1).max(255),
      slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120),
      logoDataUrl: z.string().max(12_000_000).optional().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      await requireBandManager(ctx, input.bandId);
      const existing = await getBandBySlug(input.slug);
      if (existing && existing.id !== input.bandId) {
        throw new TRPCError({ code: "CONFLICT", message: "網址代號已被另一個 Band 使用" });
      }
      let logoUrl: string | null | undefined;
      if (input.logoDataUrl !== undefined) {
        if (input.logoDataUrl === null) {
          logoUrl = null;
        } else {
          const match = input.logoDataUrl.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
          if (!match) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "Logo 只接受 PNG、JPG、WEBP 或 GIF 圖片" });
          }
          const mimeType = match[1];
          const bytes = Buffer.from(match[2], "base64");
          if (bytes.length > 5 * 1024 * 1024) {
            throw new TRPCError({ code: "PAYLOAD_TOO_LARGE", message: "Logo 圖片不可大於 5MB" });
          }
          const extension = mimeType === "image/jpeg" ? "jpg" : mimeType.slice("image/".length);
          const uploaded = await storagePut(
            `bands/${input.bandId}/logo-${Date.now()}.${extension}`,
            bytes,
            mimeType,
          );
          logoUrl = uploaded.url;
        }
      }
      return updateBandWorkspace(input.bandId, {
        name: input.name,
        slug: input.slug,
        ...(input.logoDataUrl !== undefined ? { logoUrl } : {}),
      });
    }),

  setActive: publicProcedure
    .input(z.object({ bandId: z.number().int().positive(), isActive: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      await requireBandManager(ctx, input.bandId);
      return updateBandWorkspace(input.bandId, { isActive: input.isActive ? 1 : 0 });
    }),

  delete: publicProcedure
    .input(z.object({ bandId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await requireBandManager(ctx, input.bandId);
      if (input.bandId === 1) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "不能刪除預設 Band" });
      }
      return deleteBandWorkspace(input.bandId);
    }),

  memberships: publicProcedure
    .input(z.object({ bandId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      await requireBandManager(ctx, input.bandId);
      return listBandMemberships(input.bandId);
    }),

  permissions: publicProcedure
    .input(z.object({ bandId: z.number().int().positive() }))
    .query(async ({ ctx, input }) => {
      await requireGlobalChairman(ctx);
      await requireBandManager(ctx, input.bandId);
      return listBandRolePermissions(input.bandId);
    }),

  myPermissions: publicProcedure
    .input(z.object({ bandId: z.number().int().positive() }))
    .query(({ ctx, input }) => getMyBandPermissionMap(ctx, input.bandId)),

  setPermission: publicProcedure
    .input(z.object({
      bandId: z.number().int().positive(),
      role: z.enum(["vice_admin", "member"]),
      permissionKey: z.string().refine(isPermissionKey, "權限代號無效"),
      enabled: z.boolean(),
    }))
    .mutation(async ({ ctx, input }) => {
      await requireGlobalChairman(ctx);
      await requireBandManager(ctx, input.bandId);
      const permissionKey = input.permissionKey as PermissionKey;
      const result = await setBandRolePermission(input.bandId, input.role as PermissionRole, permissionKey, input.enabled);
      getIO()?.sockets.emit("permission:updated", {
        bandId: input.bandId,
        role: input.role,
        permissionKey,
        enabled: input.enabled,
      });
      return result;
    }),

  savepoints: publicProcedure.query(async ({ ctx }) => {
    await requireGlobalChairman(ctx);
    return listDataSavepoints();
  }),

  createSavepoint: publicProcedure
    .input(z.object({ name: z.string().trim().min(1).max(255), note: z.string().trim().max(2000).optional().nullable() }))
    .mutation(async ({ ctx, input }) => {
      await requireGlobalChairman(ctx);
      return createDataSavepoint(input.name, input.note ?? null, String(ctx.localAdmin?.userId ?? ctx.user?.id ?? "主管"));
    }),

  restoreSavepoint: publicProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await requireGlobalChairman(ctx);
      const createdBy = String(ctx.localAdmin?.userId ?? ctx.user?.id ?? "主管");
      const emergency = await createDataSavepoint(
        `emergency-before-restore-${new Date().toISOString()}`,
        `還原 Savepoint #${input.id} 前自動建立的緊急備份`,
        createdBy,
      );
      const result = await restoreDataSavepoint(input.id);
      if (!result) throw new TRPCError({ code: "NOT_FOUND", message: "找不到此 Savepoint" });
      clearCacheByPrefix("");
      await clearSharedCacheByPrefix("");
      getIO()?.sockets.emit("system:updated", { reason: "savepoint-restored" });
      return { ...result, emergencySavepointId: emergency?.id ?? null };
    }),

  exportData: publicProcedure
    .input(z.object({ format: z.enum(["json", "csv"]) }))
    .mutation(async ({ ctx, input }) => {
      await requireGlobalChairman(ctx);
      const snapshot = await createDataSavepoint(
        `export-${new Date().toISOString()}`,
        "匯出前自動建立的資料快照",
        String(ctx.localAdmin?.userId ?? ctx.user?.id ?? "主管"),
      );
      if (!snapshot) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "無法建立匯出快照" });
      const saved = await getDataSavepoint(snapshot.id);
      if (!saved) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "無法讀取匯出資料" });
      const data = saved.snapshotData as Record<string, unknown[]>;
      const content = input.format === "json" ? JSON.stringify(data, null, 2) : snapshotToCsv(data);
      return {
        filename: `band-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.${input.format}`,
        mimeType: input.format === "json" ? "application/json" : "text/csv",
        content,
      };
    }),

  setMembership: publicProcedure
    .input(z.object({
      bandId: z.number().int().positive(),
      userId: z.number().int().positive(),
      role: z.enum(["owner", "admin", "member"]),
      status: z.enum(["active", "invited", "suspended"]),
    }))
    .mutation(async ({ ctx, input }) => {
      await requireBandManager(ctx, input.bandId);
      if (input.role === "owner") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "不能由此介面新增另一位主管；每隊副主席請選擇副主席角色" });
      }
      return setBandMembership(input);
    }),

  setLocalViceChair: publicProcedure
    .input(z.object({
      bandId: z.number().int().positive(),
      memberId: z.number().int().positive().nullable(),
    }))
    .mutation(async ({ ctx, input }) => {
      await requireBandManager(ctx, input.bandId);
      const result = await setBandViceAdminMember(input.bandId, input.memberId);
      if (!result) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "所選會員不存在或不屬於此 Band" });
      }
      getIO()?.sockets.emit("system:updated", { bandId: input.bandId });
      return result;
    }),

  memberDirectory: publicProcedure.query(async ({ ctx }) => {
    const identity = ctx.localAdmin?.userId ?? ctx.user?.id;
    if (!identity) throw new TRPCError({ code: "UNAUTHORIZED", message: "請先登入主管帳戶" });
    return listManagedMemberDirectory(currentUserId({ id: identity }), Boolean(ctx.localAdmin));
  }),

  moveMember: publicProcedure
    .input(z.object({ memberId: z.number().int().positive(), targetBandId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const identity = ctx.localAdmin?.userId ?? ctx.user?.id;
      if (!identity) throw new TRPCError({ code: "UNAUTHORIZED", message: "請先登入主管帳戶" });
      const result = await moveBandMember(
        input.memberId,
        input.targetBandId,
        currentUserId({ id: identity }),
        Boolean(ctx.localAdmin),
      );
      if (!result) throw new TRPCError({ code: "FORBIDDEN", message: "你沒有來源或目標 Band 的管理權限" });
      // 轉隊會同時改變來源及目標 Band 的會員清單；先清除兩邊的
      // process-local／Redis cache，避免即時 refetch 仍讀到舊資料。
      await Promise.all([
        deleteFromCache(CACHE_KEYS.BAND_MEMBERS(result.sourceBandId)),
        deleteFromCache(CACHE_KEYS.BAND_MEMBERS(result.targetBandId)),
        deleteFromSharedCache(CACHE_KEYS.BAND_MEMBERS(result.sourceBandId)),
        deleteFromSharedCache(CACHE_KEYS.BAND_MEMBERS(result.targetBandId)),
      ]);
      getIO()?.emit("member:transferred", {
        ...result,
        bandId: result.targetBandId,
      });
      return result;
    }),

  join: publicProcedure
    .input(z.object({ bandId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const identity = ctx.localAdmin?.userId ?? ctx.user?.id;
      if (!identity) throw new TRPCError({ code: "UNAUTHORIZED", message: "請先登入" });
      const userId = currentUserId({ id: identity });
      const existing = await getBandMembership(userId, input.bandId);
      if (existing) return existing;
      await addBandMembership(input.bandId, userId, "member");
      return getBandMembership(userId, input.bandId);
    }),
});
