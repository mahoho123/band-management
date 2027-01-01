import { z } from "zod";
import { publicProcedure, router } from "../_core/trpc";
import { TRPCError } from "@trpc/server";
import { getIO } from "../_core/socket";
import { enqueueBackgroundTask } from "../_core/background";
import { assertPasswordRateLimit, getRequestIdentifier } from "../_core/rateLimit";
import { isHashedPassword, verifyPassword } from "../_core/passwords";
import { getDb } from "../db";
import { issueLocalMemberSession, issueLocalAdminSession, issueLocalViceAdminSession, clearLocalMemberSession } from "../_core/localMemberSession";
import { ENV } from "../_core/env";
import { sendPushNotificationToAdmins } from "../_core/webpush";
import { queueAttendanceNotification, AttendanceChange } from "../attendanceSideEffects";
import { and, eq } from "drizzle-orm";
import { bandMembers, bandEvents, bandSystemData, BandMember, BandEvent, BandHoliday } from "../../drizzle/schema";
import { getFromCache, setInCache, deleteFromCache, clearCacheByPrefix, CACHE_KEYS, withInFlight, getFromSharedCache, setInSharedCache, deleteFromSharedCache, clearSharedCacheByPrefix, isSharedCacheReady } from "../cache";
import {
  getBandMembers,
  getBandMemberById,
  getBandMembersByName,
  addBandMember,
  deleteBandMember,
  bulkDeleteBandMembers,
  getDeletedBandMembers,
  restoreBandMember,
  permanentlyDeleteBandMember,
  updateBandMember,
  getBandEvents,
  addBandEvent,
  updateBandEvent,
  deleteBandEvent,
  getBandAttendance,
  setAttendance,
  clearAttendance,
  getBandHolidays,
  addBandHoliday,
  getBandSystemData,
  setBandViceAdminMember,
  initBandSystemData,
  updateBandSystemData,
  updateViceAdminPassword,
  verifyViceAdminPassword,
  createNotification,
  getUnreadNotifications,
  acknowledgeNotification,
  savePushSubscription,
  getPushSubscriptionsForUser,
  deletePushSubscription,
  updateAdminPushSubscription,
  getAdminPushSubscription,
  getUserByOpenId,
  normalizeMemberName,
} from "../db";
import { getBand, getBandMembership } from "../workspaceDb";
import { requireBandPermission } from "../permissions";
import { storagePut } from "../storage";
import { randomUUID } from "node:crypto";

// ============================================
// HELPER FUNCTIONS
// ============================================

export async function resolveBandId(ctx: { user: any; localMember: { bandId: number } | null; localAdmin: { bandId: number; userId?: number } | null; localViceAdmin?: { bandId: number } | null }, requestedBandId?: number) {
  // 同一瀏覽器可能仍保留舊會員 Cookie；已驗證主管 session 必須優先，
  // 否則主管會被誤判為普通會員，導致跨 Band 查詢被拒絕。
  if (ctx.localAdmin || ctx.user) {
    const bandId = requestedBandId ?? ctx.localAdmin?.bandId ?? 1;
    const membershipUserId = ctx.localAdmin?.userId ?? ctx.user?.id;
    if (!membershipUserId) {
      if (bandId !== 1) throw new TRPCError({ code: "FORBIDDEN", message: "主管尚未連結 Band membership" });
      return bandId;
    }
    const membership = await getBandMembership(membershipUserId, bandId);
    if (!membership) {
      throw new TRPCError({ code: "FORBIDDEN", message: "你沒有權限查看此 Band" });
    }
    return bandId;
  }
  if (ctx.localViceAdmin) {
    if (requestedBandId !== undefined && requestedBandId !== ctx.localViceAdmin.bandId) {
      throw new TRPCError({ code: "FORBIDDEN", message: "副主席只可以查看所屬 Band" });
    }
    return ctx.localViceAdmin.bandId;
  }
  if (ctx.localMember) {
    if (requestedBandId !== undefined && requestedBandId !== ctx.localMember.bandId) {
      throw new TRPCError({ code: "FORBIDDEN", message: "成員只可以查看所屬 Band" });
    }
    return ctx.localMember.bandId;
  }
  if (requestedBandId !== undefined && requestedBandId !== 1) {
    throw new TRPCError({ code: "FORBIDDEN", message: "未登入用戶只可以查看預設 Band" });
  }
  return 1;
}

/**
 * Format time object to 12-hour format string
 */
function formatTimeObjectTo12(
  timeObj: { hour: string; minute: string; period: string } | null | undefined
): string {
  if (!timeObj) return "待定";

  const periodMap: Record<string, string> = {
    AM: "上午",
    PM: "下午",
    pending: "待定",
    morning: "上午",
    afternoon: "下午",
    evening: "晚上",
    上午: "上午",
    下午: "下午",
    晚上: "晚上",
    待定: "待定",
  };

  const chinesePeriod = periodMap[timeObj.period] || timeObj.period;

  // If hour and minute are both --, return the time slot (period) name
  if (timeObj.hour === "--" && timeObj.minute === "--") {
    return chinesePeriod;
  }

  // If only one is --, still show the period
  if (timeObj.hour === "--" || !timeObj.hour) return chinesePeriod;

  return `${chinesePeriod} ${timeObj.hour}:${String(parseInt(timeObj.minute)).padStart(2, "0")}`;
}

function emitBandEvent(io: ReturnType<typeof getIO>, event: string, bandId: number, payload: Record<string, unknown> = {}) {
  io?.sockets.emit(event, { ...payload, bandId });
}

function normalizeEventRange(input?: { month?: string; fromDate?: string; toDate?: string }) {
  if (input?.month) {
    const [year, month] = input.month.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return { fromDate: `${input.month}-01`, toDate: `${input.month}-${String(lastDay).padStart(2, "0")}` };
  }
  return { fromDate: input?.fromDate, toDate: input?.toDate };
}

async function storeAvatarDataUrl(dataUrl: string, bandId: number): Promise<string> {
  const match = dataUrl.match(/^data:image\/(jpeg|webp);base64,(.+)$/);
  if (!match) throw new TRPCError({ code: "BAD_REQUEST", message: "頭像只支援 JPEG 或 WebP 圖片" });
  const extension = match[1] === "webp" ? "webp" : "jpg";
  const contentType = extension === "webp" ? "image/webp" : "image/jpeg";
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length === 0 || bytes.length > 100 * 1024) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "頭像圖片必須為 100KB 以內" });
  }
  const { url } = await storagePut(
    `band-${bandId}/member-avatars/${randomUUID()}.${extension}`,
    bytes,
    contentType,
  );
  return url;
}

export const bandRouter = router({
  // System Data
  logoutLocalSession: publicProcedure.mutation(({ ctx }) => {
    clearLocalMemberSession(ctx.res, ctx.req);
    return { success: true };
  }),

  getSystemData: publicProcedure
    .input(z.object({ bandId: z.number().int().positive() }).optional())
    .query(async ({ input, ctx }) => {
    const bandId = await resolveBandId(ctx, input?.bandId);
    const systemData = await getBandSystemData(bandId);
    if (!systemData) return null;
    const { adminPassword: _adminPassword, viceAdminPassword: _viceAdminPassword, ...publicData } = systemData;
    return publicData;
  }),

  initSystem: publicProcedure
    .input(z.object({ adminPassword: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx);
      await requireBandPermission(ctx, bandId, "workspace.manage");
      const result = await initBandSystemData(input.adminPassword, bandId);
      const io = getIO();
      emitBandEvent(io, "system:updated", bandId);
      return result;
    }),

  updateSystemPassword: publicProcedure
    .input(z.object({ adminPassword: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx);
      await requireBandPermission(ctx, bandId, "workspace.manage");
      const result = await updateBandSystemData(input.adminPassword, bandId);
      const io = getIO();
      emitBandEvent(io, "system:updated", bandId);
      return result;
    }),


  // Password Verification
  verifyAdminPassword: publicProcedure
    .input(z.object({ password: z.string(), bandId: z.number().int().positive().optional() }))
    .mutation(async ({ input, ctx }) => {
      assertPasswordRateLimit(`admin:${getRequestIdentifier(ctx.req)}`);
      const bandId = input.bandId ?? await resolveBandId(ctx);
      const systemData = await getBandSystemData(bandId);
      if (!systemData) {
        return { success: false, message: "系統未初始化" };
      }
      if (verifyPassword(input.password, systemData.adminPassword)) {
        const owner = ENV.ownerOpenId ? await getUserByOpenId(ENV.ownerOpenId) : null;
        // 清除舊會員 session，避免後續請求被舊 Cookie 誤判成普通會員。
        clearLocalMemberSession(ctx.res, ctx.req);
        const sessionToken = await issueLocalAdminSession(ctx.res, ctx.req, "主管", ctx.user?.id ?? owner?.id, bandId);

        return { success: true, message: "主管密碼驗證成功", bandId, sessionToken };
      }
      return { success: false, message: "主管密碼錯誤" };
    }),

  verifyViceAdminPassword: publicProcedure
    .input(z.object({ password: z.string(), bandId: z.number().int().positive().optional() }))
    .mutation(async ({ input, ctx }) => {
      assertPasswordRateLimit(`vice-admin:${getRequestIdentifier(ctx.req)}`);
      // Login must use the Band selected on the login screen, not a stale
      // member/vice-admin cookie from an earlier login in the same browser.
      const bandId = input.bandId ?? 1;
      const result = await verifyViceAdminPassword(input.password, bandId);
      if (result.success) {
        clearLocalMemberSession(ctx.res, ctx.req);
        const sessionToken = await issueLocalViceAdminSession(ctx.res, ctx.req, bandId);
        return { ...result, bandId, sessionToken };
      }
      return result;
    }),

  updateViceAdminPassword: publicProcedure
    .input(z.object({ viceAdminPassword: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx);
      await requireBandPermission(ctx, bandId, "workspace.manage");
      const result = await updateViceAdminPassword(input.viceAdminPassword, bandId);
      const io = getIO();
      emitBandEvent(io, "system:updated", bandId);
      return { success: true, message: "副主席密碼已更新" };
    }),

  verifyMemberPassword: publicProcedure
    .input(z.object({ memberId: z.number().optional(), name: z.string().trim().min(1).optional(), password: z.string(), bandId: z.number().int().positive().optional() }))
    .mutation(async ({ input, ctx }) => {
      if (input.memberId === undefined && input.name === undefined) {
        return { success: false, message: "請輸入姓名及密碼" };
      }
      const normalizedName = input.name === undefined ? undefined : normalizeMemberName(input.name);
      const lookupKey = normalizedName ?? String(input.memberId);
      assertPasswordRateLimit(`member:${lookupKey}:${getRequestIdentifier(ctx.req)}`);
      // Resolve by exact name for member login without returning a directory.
      // The legacy memberId path remains available for existing callers.
      let member;
      if (normalizedName !== undefined) {
        const candidates = await getBandMembersByName(normalizedName);
        if (candidates.length > 1) {
          return { success: false, message: "此姓名有多位會員，請聯絡主管處理" };
        }
        if (candidates.length === 0) {
          return { success: false, message: "找不到此會員姓名" };
        }
        member = candidates[0];
      } else {
        member = await getBandMemberById(input.memberId!);
      }
      if (!member) {
        return { success: false, message: "找不到此會員" };
      }
      if (input.bandId !== undefined && member.bandId !== input.bandId) {
        return { success: false, message: "所選 Band 與成員不符，請重新選擇" };
      }
      if (!member.password) {
        return { success: false, message: "成員未設定密碼" };
      }
      if (verifyPassword(input.password, member.password)) {
        if (!isHashedPassword(member.password)) {
          await updateBandMember(member.id, { password: input.password }, member.bandId);
        }
        const band = await getBand(member.bandId);
        const isViceAdmin = band?.viceAdminMemberId === member.id;
        await clearLocalMemberSession(ctx.res, ctx.req);
        const sessionToken = isViceAdmin
          ? await issueLocalViceAdminSession(ctx.res, ctx.req, member.bandId, member.id, member.name)
          : await issueLocalMemberSession(ctx.res, ctx.req, {
              memberId: member.id,
              bandId: member.bandId,
              role: "member",
              name: member.name,
            });
        // Notify admin after the successful response path, without blocking login.
        enqueueBackgroundTask("member-login notification", async () => {
          const now = new Date();
          const timeStr = now.toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong', hour12: true, hour: 'numeric', minute: '2-digit' });
          const dateStr = now.toLocaleDateString('zh-HK', { timeZone: 'Asia/Hong_Kong', month: 'long', day: 'numeric', weekday: 'short' });
          const notifTitle = `👤 ${member.name} 已登入`;
          const notifMessage = `${member.name}（${member.instrument || '成員'}）於 ${dateStr} ${timeStr} 登入系統`;
          await createNotification({
            memberId: member.id,
            title: notifTitle,
            message: notifMessage,
            type: 'member-added',
          });
          await sendPushNotificationToAdmins({
            title: notifTitle,
            body: notifMessage,
            url: '/',
            icon: '/logo.png',
            badge: '/logo.png',
          }, member.bandId);
        });
        return {
          success: true,
          message: isViceAdmin ? "副主席登入成功" : "成員密碼驗證成功",
          bandId: member.bandId,
          memberId: member.id,
          role: isViceAdmin ? "vice-admin" as const : "member" as const,
          sessionToken,
        };
      }
      return { success: false, message: "密碼錯誤，請重新輸入" };
    }),

  setMemberPassword: publicProcedure
    .input(z.object({ memberId: z.number(), password: z.string().min(4), bandId: z.number().int().positive().optional() }))
    .mutation(async ({ input, ctx }) => {
      const member = await getBandMemberById(input.memberId);
      if (!member) return { success: false, message: "成員不存在" };
      if (input.bandId !== undefined && member.bandId !== input.bandId) {
        return { success: false, message: "所選 Band 與成員不符，請重新選擇" };
      }
      if (member.password) return { success: false, message: "此成員已設定密碼，請輸入現有密碼" };
      await updateBandMember(input.memberId, { password: input.password }, member.bandId);
      deleteFromCache(CACHE_KEYS.BAND_MEMBERS(member.bandId));
      await deleteFromSharedCache(CACHE_KEYS.BAND_MEMBERS(member.bandId));
      await clearLocalMemberSession(ctx.res, ctx.req);
      const sessionToken = await issueLocalMemberSession(ctx.res, ctx.req, {
        memberId: member.id,
        bandId: member.bandId,
        role: "member",
        name: member.name,
      });
      return { success: true, message: "密碼已設定", bandId: member.bandId, sessionToken };
    }),

  // Members - 使用緩存，Data Shaping：移除密碼明文，改用 hasPassword 標誌
  getLoginMembers: publicProcedure
    .input(z.object({ bandId: z.number().int().positive() }))
    .query(async ({ input }) => {
      const band = await getBand(input.bandId);
      if (!band || band.isActive !== 1) return [];
      type MemberPublic = { id: number; name: string; instrument: string | null; color: string; avatarUrl: string | null; hasPassword: boolean };
      const cacheKey = CACHE_KEYS.BAND_MEMBERS(input.bandId);
      const sharedCached = await getFromSharedCache<MemberPublic[]>(cacheKey);
      if (sharedCached) {
        setInCache(cacheKey, sharedCached);
        return sharedCached;
      }
      const sharedCacheReady = await isSharedCacheReady();
      if (!sharedCacheReady) {
        const cached = getFromCache<MemberPublic[]>(cacheKey);
        if (cached) return cached;
      }
      return withInFlight(cacheKey, async () => {
        const sharedAlreadyCached = await getFromSharedCache<MemberPublic[]>(cacheKey);
        if (sharedAlreadyCached) {
          setInCache(cacheKey, sharedAlreadyCached);
          return sharedAlreadyCached;
        }
        if (!sharedCacheReady) {
          const alreadyCached = getFromCache<MemberPublic[]>(cacheKey);
          if (alreadyCached) return alreadyCached;
        }
        const members = await getBandMembers(input.bandId);
        const shaped = members.map(({ id, name, instrument, color, avatarUrl, password }) => ({
          id,
          name,
          instrument: instrument ?? null,
          color,
          avatarUrl: avatarUrl ?? null,
          hasPassword: !!password,
        }));
        setInCache(cacheKey, shaped);
        await setInSharedCache(cacheKey, shaped);
        return shaped;
      });
    }),

  getMembers: publicProcedure
    .input(z.object({ bandId: z.number().int().positive() }).optional())
    .query(async ({ input, ctx }) => {
    const bandId = await resolveBandId(ctx, input?.bandId);
    await requireBandPermission(ctx, bandId, "members.view");
    type MemberPublic = { id: number; name: string; instrument: string | null; color: string; avatarUrl: string | null; hasPassword: boolean };
    const memberCacheKey = CACHE_KEYS.BAND_MEMBERS(bandId);
    const sharedCached = await getFromSharedCache<MemberPublic[]>(memberCacheKey);
    if (sharedCached) {
      setInCache(memberCacheKey, sharedCached);
      return sharedCached;
    }
    const sharedCacheReady = await isSharedCacheReady();
    if (!sharedCacheReady) {
      const cached = getFromCache<MemberPublic[]>(memberCacheKey);
      if (cached) return cached;
    }
    return withInFlight(memberCacheKey, async () => {
      const sharedAlreadyCached = await getFromSharedCache<MemberPublic[]>(memberCacheKey);
      if (sharedAlreadyCached) {
        setInCache(memberCacheKey, sharedAlreadyCached);
        return sharedAlreadyCached;
      }
      if (!sharedCacheReady) {
        const alreadyCached = getFromCache<MemberPublic[]>(memberCacheKey);
        if (alreadyCached) return alreadyCached;
      }
      const members = await getBandMembers(bandId);
      // Strip sensitive/redundant fields: replace password with hasPassword flag, remove createdAt/updatedAt
      const shaped = members.map(({ id, name, instrument, color, avatarUrl, password }) => ({
        id,
        name,
        instrument: instrument ?? null,
        color,
        avatarUrl: avatarUrl ?? null,
        hasPassword: !!password,
      }));
      setInCache(CACHE_KEYS.BAND_MEMBERS(bandId), shaped);
      await setInSharedCache(memberCacheKey, shaped);
      return shaped;
    });
  }),

  deletedMembers: publicProcedure
    .input(z.object({ bandId: z.number().int().positive().optional() }).optional())
    .query(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input?.bandId);
      await requireBandPermission(ctx, bandId, "members.delete");
      return getDeletedBandMembers(bandId);
    }),

  restoreMember: publicProcedure
    .input(z.object({ id: z.number().int().positive(), bandId: z.number().int().positive().optional() }))
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      await requireBandPermission(ctx, bandId, "members.delete");
      const result = await restoreBandMember(input.id, bandId);
      deleteFromCache(CACHE_KEYS.BAND_MEMBERS(bandId));
      await deleteFromSharedCache(CACHE_KEYS.BAND_MEMBERS(bandId));
      emitBandEvent(getIO(), "member:restored", bandId, { memberId: input.id });
      return result;
    }),

  permanentlyDeleteMember: publicProcedure
    .input(z.object({ id: z.number().int().positive(), bandId: z.number().int().positive().optional() }))
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      await requireBandPermission(ctx, bandId, "members.delete");
      const result = await permanentlyDeleteBandMember(input.id, bandId);
      deleteFromCache(CACHE_KEYS.BAND_MEMBERS(bandId));
      await deleteFromSharedCache(CACHE_KEYS.BAND_MEMBERS(bandId));
      emitBandEvent(getIO(), "member:permanently-deleted", bandId, { memberId: input.id });
      return result;
    }),

  registerMember: publicProcedure
    .input(z.object({
      name: z.string().trim().min(1).max(255),
      instrument: z.string().trim().max(255).optional(),
      color: z.string().default("blue"),
      password: z.string().min(4),
      avatarDataUrl: z.string().nullable().optional(),
      bandId: z.number().int().positive().optional(),
    }))
    .mutation(async ({ input }) => {
      const bandId = input.bandId ?? 1;
      const band = await getBand(bandId);
      if (!band || band.isActive !== 1) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "此 Band 目前未開放註冊" });
      }
      const existing = await getBandMembersByName(input.name);
      if (existing.some(member => member.bandId === bandId)) {
        throw new TRPCError({ code: "CONFLICT", message: "此名稱已被使用" });
      }
      const avatarUrl = input.avatarDataUrl ? await storeAvatarDataUrl(input.avatarDataUrl, bandId) : null;
      const result = await addBandMember({
        name: input.name,
        instrument: input.instrument ?? "",
        color: input.color,
        password: input.password,
        avatarUrl,
      }, bandId);
      deleteFromCache(CACHE_KEYS.BAND_MEMBERS(bandId));
      await deleteFromSharedCache(CACHE_KEYS.BAND_MEMBERS(bandId));
      emitBandEvent(getIO(), "member:added", bandId);
      return result;
    }),

  addMember: publicProcedure
    .input(
      z.object({
        name: z.string(),
        instrument: z.string().optional(),
        color: z.string().default("blue"),
        password: z.string(),
        avatarDataUrl: z.string().nullable().optional(),
        bandId: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      await requireBandPermission(ctx, bandId, "members.create");
      const { bandId: _inputBandId, avatarDataUrl, ...member } = input;
      const avatarUrl = avatarDataUrl ? await storeAvatarDataUrl(avatarDataUrl, bandId) : null;
      const result = await addBandMember({ ...member, avatarUrl }, bandId);
      deleteFromCache(CACHE_KEYS.BAND_MEMBERS(bandId));
      await deleteFromSharedCache(CACHE_KEYS.BAND_MEMBERS(bandId));
      const io = getIO();
      emitBandEvent(io, "member:added", bandId);
      return result;
    }),

  updateMember: publicProcedure
    .input(
      z.object({
        id: z.number(),
        name: z.string().optional(),
        instrument: z.string().optional(),
        color: z.string().optional(),
        password: z.string().optional(),
        avatarDataUrl: z.string().nullable().optional(),
        bandId: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      await requireBandPermission(ctx, bandId, "members.edit");
      const { id, bandId: _inputBandId, avatarDataUrl, ...data } = input;
      const avatarUrl = avatarDataUrl === undefined
        ? undefined
        : avatarDataUrl === null
          ? null
          : await storeAvatarDataUrl(avatarDataUrl, bandId);
      const result = await updateBandMember(id, { ...data, ...(avatarUrl !== undefined ? { avatarUrl } : {}) }, bandId);
      deleteFromCache(CACHE_KEYS.BAND_MEMBERS(bandId));
      await deleteFromSharedCache(CACHE_KEYS.BAND_MEMBERS(bandId));
      const io = getIO();
      emitBandEvent(io, "member:updated", bandId);
      return result;
    }),

  deleteMember: publicProcedure
    .input(z.object({ id: z.number(), bandId: z.number().int().positive().optional() }))
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      await requireBandPermission(ctx, bandId, "members.delete");
      const result = await deleteBandMember(input.id, bandId);
      deleteFromCache(CACHE_KEYS.BAND_MEMBERS(bandId));
      await deleteFromSharedCache(CACHE_KEYS.BAND_MEMBERS(bandId));
      clearCacheByPrefix(`band:${bandId}:attendance:`);
      await clearSharedCacheByPrefix(`band:${bandId}:attendance:`);
      const io = getIO();
      emitBandEvent(io, "member:deleted", bandId);
      return result;
    }),

  bulkDeleteMembers: publicProcedure
    .input(z.object({ ids: z.array(z.number().int().positive()).min(1).max(500), bandId: z.number().int().positive().optional() }))
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      await requireBandPermission(ctx, bandId, "members.delete");
      const result = await bulkDeleteBandMembers(input.ids, bandId);
      deleteFromCache(CACHE_KEYS.BAND_MEMBERS(bandId));
      await deleteFromSharedCache(CACHE_KEYS.BAND_MEMBERS(bandId));
      clearCacheByPrefix(`band:${bandId}:attendance:`);
      await clearSharedCacheByPrefix(`band:${bandId}:attendance:`);
      emitBandEvent(getIO(), "member:deleted", bandId);
      return result;
    }),

  // Events - 使用緩存
  getEvents: publicProcedure
    .input(z.object({
      bandId: z.number().int().positive().optional(),
      month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }).optional())
    .query(async ({ input, ctx }) => {
    const bandId = await resolveBandId(ctx, input?.bandId);
    const { role } = await requireBandPermission(ctx, bandId, "events.view");
    const scopeEvents = (events: EventWithAttendance[] | null | undefined) => {
      if (role !== "member" || !ctx.localMember || !events) return events;
      return events.map(event => ({
        ...event,
        attendance: Object.fromEntries(
          Object.entries(event.attendance || {}).filter(([memberId]) => Number(memberId) === ctx.localMember!.memberId),
        ),
      }));
    };
    const range = normalizeEventRange(input);
    const rangeKey = range.fromDate || range.toDate ? `${range.fromDate ?? ""}_${range.toDate ?? ""}` : null;
    const cacheKey = rangeKey ? CACHE_KEYS.BAND_EVENTS_RANGE(bandId, rangeKey) : CACHE_KEYS.BAND_EVENTS(bandId);
    type EventWithAttendance = BandEvent & { attendance: Record<string, string> };
    const sharedCached = await getFromSharedCache<EventWithAttendance[]>(cacheKey);
    if (sharedCached) {
      setInCache(cacheKey, sharedCached);
      return scopeEvents(sharedCached);
    }
    const sharedCacheReady = await isSharedCacheReady();
    if (!sharedCacheReady) {
      const cached = getFromCache<EventWithAttendance[]>(cacheKey);
      if (cached) return scopeEvents(cached);
    }
    return withInFlight(cacheKey, async () => {
      const sharedAlreadyCached = await getFromSharedCache<EventWithAttendance[]>(cacheKey);
      if (sharedAlreadyCached) {
        setInCache(cacheKey, sharedAlreadyCached);
        return scopeEvents(sharedAlreadyCached);
      }
      if (!sharedCacheReady) {
        const alreadyCached = getFromCache<EventWithAttendance[]>(cacheKey);
        if (alreadyCached) return scopeEvents(alreadyCached);
      }
      const events = await getBandEvents(bandId, range);
      if (events) {
        setInCache(cacheKey, events);
        await setInSharedCache(cacheKey, events);
      }
      return scopeEvents(events);
    });
  }),

  addEvent: publicProcedure
    .input(
      z.object({
        title: z.string(),
        date: z.string(),
        startTime: z.object({
          hour: z.string(),
          minute: z.string(),
          period: z.string(),
        }).optional().nullable(),
        endTime: z.object({
          hour: z.string(),
          minute: z.string(),
          period: z.string(),
        }).optional().nullable(),
        timeSlot: z.enum(["pending", "morning", "afternoon", "evening"]).optional().nullable(),
        location: z.string(),
        type: z.enum(["rehearsal", "performance", "meeting", "other"]),
        notes: z.string().optional(),
        isCompleted: z.number().default(0),
        bandId: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      await requireBandPermission(ctx, bandId, "events.create");
      const { bandId: _inputBandId, ...event } = input;
      const result = await addBandEvent(event, bandId);
      clearCacheByPrefix(`band:${bandId}:events`);
      await clearSharedCacheByPrefix(`band:${bandId}:events`);
      const io = getIO();
      console.log('[Band Router] addEvent - io instance:', io ? 'exists' : 'null');
      if (io) {
        console.log('[Band Router] Emitting event:added');
        emitBandEvent(io, "event:added", bandId);
      } else {
        console.log('[Band Router] WARNING: io is null, cannot emit event');
      }
      
      enqueueBackgroundTask("event-added notification", async () => {
        const typeText = input.type === "rehearsal" ? "排練" : input.type === "performance" ? "演出" : input.type === "meeting" ? "會議" : "其他";
        const startTimeStr = formatTimeObjectTo12(input.startTime);
        const endTimeStr = formatTimeObjectTo12(input.endTime);
        await createNotification({
          bandId,
          title: `🎵 新增活動：${input.title}`,
          message: `類型：${typeText}\n日期：${input.date}\n時間：${startTimeStr} - ${endTimeStr}\n地點：${input.location}`,
          type: "event-added",
        });
      });
      
      return result;
    }),

  updateEvent: publicProcedure
    .input(
      z.object({
        id: z.number(),
        title: z.string().optional(),
        date: z.string().optional(),
        startTime: z.object({
          hour: z.string(),
          minute: z.string(),
          period: z.string(),
        }).optional().nullable(),
        endTime: z.object({
          hour: z.string(),
          minute: z.string(),
          period: z.string(),
        }).optional().nullable(),
        timeSlot: z.enum(["pending", "morning", "afternoon", "evening"]).optional().nullable(),
        location: z.string().optional(),
        type: z.enum(["rehearsal", "performance", "meeting", "other"]).optional(),
        notes: z.string().optional(),
        isCompleted: z.number().optional(),
        bandId: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      await requireBandPermission(ctx, bandId, "events.edit");
      const { id, bandId: _inputBandId, ...data } = input;
      const result = await updateBandEvent(id, data, bandId);
      clearCacheByPrefix(`band:${bandId}:events`);
      await clearSharedCacheByPrefix(`band:${bandId}:events`);
      const io = getIO();
      emitBandEvent(io, "event:updated", bandId);
      
      enqueueBackgroundTask("event-updated notification", async () => {
        const typeText = data.type === "rehearsal" ? "排練" : data.type === "performance" ? "演出" : data.type === "meeting" ? "會議" : "其他";
        const startTimeStr = data.startTime ? formatTimeObjectTo12(data.startTime) : "未變更";
        const endTimeStr = data.endTime ? formatTimeObjectTo12(data.endTime) : "未變更";
        await createNotification({
          bandId,
          eventId: id,
          title: `🎵 編輯活動：${data.title || "活動"}`,
          message: `日期：${data.date || "未變更"}\n時間：${startTimeStr} - ${endTimeStr}\n地點：${data.location || "未變更"}${data.type ? `\n類型：${typeText}` : ""}`,
          type: "event-updated",
        });
      });
      
      return result;
    }),

  deleteEvent: publicProcedure
    .input(z.object({ id: z.number(), bandId: z.number().int().positive().optional() }))
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      await requireBandPermission(ctx, bandId, "events.delete");
      const result = await deleteBandEvent(input.id, bandId);
      // 清除 EVENTS cache 和相關的 attendance cache
      clearCacheByPrefix(`band:${bandId}:events`);
      clearCacheByPrefix(`band:${bandId}:attendance:`);
      await clearSharedCacheByPrefix(`band:${bandId}:events`);
      await clearSharedCacheByPrefix(`band:${bandId}:attendance:`);
      const io = getIO();
      emitBandEvent(io, "event:deleted", bandId);
      enqueueBackgroundTask("event-deleted notification", async () => {
        await createNotification({
          bandId,
          eventId: input.id,
          title: `🗑️ 刪除活動 #${input.id}`,
          message: `活動 ID ${input.id} 已被刪除`,
          type: "event-deleted",
        });
      });
      return result;
    }),

  // Attendance - 使用緩存
  getAttendance: publicProcedure
    .input(z.object({ eventId: z.number(), bandId: z.number().int().positive().optional() }))
    .query(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      const { role } = await requireBandPermission(ctx, bandId, "attendance.view");
      const scopeAttendance = (rows: any) => role === "member" && ctx.localMember
        ? (rows || []).filter((row: { memberId: number }) => row.memberId === ctx.localMember!.memberId)
        : rows;
      const cacheKey = CACHE_KEYS.BAND_ATTENDANCE(bandId, input.eventId);
      const sharedCached = await getFromSharedCache(cacheKey);
      if (sharedCached) {
        setInCache(cacheKey, sharedCached);
        return scopeAttendance(sharedCached);
      }
      const sharedCacheReady = await isSharedCacheReady();
      if (!sharedCacheReady) {
        const cached = getFromCache(cacheKey);
        if (cached) return scopeAttendance(cached);
      }
      const attendance = await getBandAttendance(input.eventId, bandId);
      if (attendance) {
        setInCache(cacheKey, attendance);
        await setInSharedCache(cacheKey, attendance);
      }
      return scopeAttendance(attendance);
    }),

  setAttendance: publicProcedure
    .input(
      z.object({
        eventId: z.number(),
        memberId: z.number(),
        status: z.enum(["going", "not-going", "unknown", "clear"]),
        bandId: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      // 普通會員的「本人出席」屬於個人操作：只要可以查看出席，就可以更新自己。
      // 副主席／主管代其他會員修改仍然必須擁有 attendance.edit。
      const { role } = ctx.localMember
        ? await requireBandPermission(ctx, bandId, "attendance.view")
        : await requireBandPermission(ctx, bandId, "attendance.edit");
      if (role === "member" && ctx.localMember?.memberId !== input.memberId) {
        throw new TRPCError({ code: "FORBIDDEN", message: "普通成員只可以修改自己嘅出席狀態" });
      }
      const result = input.status === "clear"
        ? await clearAttendance(input.eventId, input.memberId, bandId)
        : await setAttendance(input.eventId, input.memberId, input.status, bandId);
      // Clear both attendance cache AND events cache so the next getEvents refetch
      // returns the updated attendance data instead of stale cached data.
      deleteFromCache(CACHE_KEYS.BAND_ATTENDANCE(bandId, input.eventId));
      await deleteFromSharedCache(CACHE_KEYS.BAND_ATTENDANCE(bandId, input.eventId));
      clearCacheByPrefix(`band:${bandId}:events`);
      await clearSharedCacheByPrefix(`band:${bandId}:events`);
      const io = getIO();
      emitBandEvent(io, "attendance:changed", bandId, {
        eventId: input.eventId,
        memberId: input.memberId,
        status: input.status,
      });
      
      if (input.status === "going" || input.status === "not-going" || input.status === "unknown") {
        queueAttendanceNotification({
          eventId: input.eventId,
          memberId: input.memberId,
          status: input.status,
          bandId,
        });
      }

      return { success: true, whatsappUrl: "https://wa.me/85254029146" };
    }),

  setAttendanceBatch: publicProcedure
    .input(z.object({ changes: z.array(z.object({
      eventId: z.number(),
      memberId: z.number(),
      status: z.enum(["going", "not-going", "unknown"]),
    })).min(1).max(100), bandId: z.number().int().positive().optional() }))
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      const { role } = ctx.localMember
        ? await requireBandPermission(ctx, bandId, "attendance.view")
        : await requireBandPermission(ctx, bandId, "attendance.edit");
      if (role === "member" && input.changes.some(change => change.memberId !== ctx.localMember?.memberId)) {
        throw new TRPCError({ code: "FORBIDDEN", message: "普通成員只可以修改自己嘅出席狀態" });
      }
      // 保留最多 100 筆 API payload，但分成小批次寫入，避免一次佔滿 DB connection pool。
      for (let index = 0; index < input.changes.length; index += 20) {
        const batch = input.changes.slice(index, index + 20);
        await Promise.all(batch.map(change => setAttendance(change.eventId, change.memberId, change.status, bandId)));
      }
      const eventIds = [...new Set(input.changes.map(change => change.eventId))];
      const io = getIO();
      for (const eventId of eventIds) {
        deleteFromCache(CACHE_KEYS.BAND_ATTENDANCE(bandId, eventId));
        await deleteFromSharedCache(CACHE_KEYS.BAND_ATTENDANCE(bandId, eventId));
      }
      clearCacheByPrefix(`band:${bandId}:events`);
      await clearSharedCacheByPrefix(`band:${bandId}:events`);
      for (const change of input.changes) {
        emitBandEvent(io, "attendance:changed", bandId, change);
        queueAttendanceNotification({ ...change, bandId });
      }
      return {
        success: true,
        updated: input.changes.length,
        whatsappUrl: "https://wa.me/85254029146",
      };
    }),

  // Notifications
  getUnreadNotifications: publicProcedure
    .input(z.object({ bandId: z.number().int().positive() }).optional())
    .query(async ({ input, ctx }) => {
    const bandId = await resolveBandId(ctx, input?.bandId);
    await requireBandPermission(ctx, bandId, "notifications.view");
    return await getUnreadNotifications(bandId);
  }),

  acknowledgeNotification: publicProcedure
    .input(
      z.object({
        id: z.number(),
        deviceId: z.string(),
        bandId: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      await requireBandPermission(ctx, bandId, "notifications.view");
      const res = await acknowledgeNotification(input.id, input.deviceId, bandId);
      const io = getIO();
      emitBandEvent(io, "notification:acknowledged", bandId, {
        id: input.id,
        deviceId: input.deviceId,
      });
      return { success: true };
    }),

  // Holidays - 使用緩存
  getHolidays: publicProcedure
    .input(z.object({ bandId: z.number().int().positive() }).optional())
    .query(async ({ input, ctx }) => {
    const bandId = await resolveBandId(ctx, input?.bandId);
    await requireBandPermission(ctx, bandId, "calendar.view");
    const cacheKey = CACHE_KEYS.BAND_HOLIDAYS(bandId);
    const sharedCached = await getFromSharedCache<BandHoliday[]>(cacheKey);
    if (sharedCached) {
      setInCache(cacheKey, sharedCached);
      return sharedCached;
    }
    const sharedCacheReady = await isSharedCacheReady();
    if (!sharedCacheReady) {
      const cached = getFromCache<BandHoliday[]>(cacheKey);
      if (cached) return cached;
    }
    const holidays = await getBandHolidays(bandId);
    if (holidays) {
      setInCache(cacheKey, holidays);
      await setInSharedCache(cacheKey, holidays);
    }
    return holidays;
  }),

  addHoliday: publicProcedure
    .input(
      z.object({
        date: z.string(),
        name: z.string(),
        bandId: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const resolvedBandId = await resolveBandId(ctx, input.bandId);
      await requireBandPermission(ctx, resolvedBandId, "calendar.edit");
      deleteFromCache(CACHE_KEYS.BAND_HOLIDAYS(resolvedBandId));
      await deleteFromSharedCache(CACHE_KEYS.BAND_HOLIDAYS(resolvedBandId));
      const { bandId: _inputBandId, ...holiday } = input;
      const result = await addBandHoliday(holiday, resolvedBandId);
      const io = getIO();
      emitBandEvent(io, "holiday:added", resolvedBandId);
      return result;
    }),

  // Web Push Subscriptions
  subscribeToPush: publicProcedure
    .input(
      z.object({
        userId: z.number(),
        subscription: z.object({
          endpoint: z.string(),
          keys: z.object({
            auth: z.string(),
            p256dh: z.string(),
          }),
        }),
        bandId: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      console.log("[subscribeToPush] User", input.userId, "subscribing to push notifications");
      const result = await savePushSubscription(input.userId, input.subscription, bandId);
      return { success: true, message: "Subscribed to push notifications" };
    }),

  unsubscribeFromPush: publicProcedure
    .input(
      z.object({
        endpoint: z.string(),
      })
    )
    .mutation(async ({ input }) => {
      console.log("[unsubscribeFromPush] Unsubscribing endpoint:", input.endpoint);
      await deletePushSubscription(input.endpoint);
      return { success: true, message: "Unsubscribed from push notifications" };
    }),

  getPushSubscriptions: publicProcedure
    .input(
      z.object({
        userId: z.number(),
        bandId: z.number().int().positive().optional(),
      })
    )
    .query(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      return await getPushSubscriptionsForUser(input.userId, bandId);
    }),

  // Admin Web Push Subscriptions
  updateAdminPushSubscription: publicProcedure
    .input(
      z.object({
        subscription: z.string().nullable(),
        bandId: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const bandId = await resolveBandId(ctx, input.bandId);
      await requireBandPermission(ctx, bandId, "push.manage");
      console.log("[updateAdminPushSubscription] Updating admin subscription");
      const result = await updateAdminPushSubscription(input.subscription, bandId);
      return { success: true, message: "Admin subscription updated" };
    }),

  getAdminPushSubscription: publicProcedure
    .input(z.object({ bandId: z.number().int().positive().optional() }).optional())
    .query(async ({ input, ctx }) => {
    const bandId = await resolveBandId(ctx, input?.bandId);
    await requireBandPermission(ctx, bandId, "push.manage");
    console.log("[getAdminPushSubscription] Fetching admin subscriptions");
    const subscriptions = await getAdminPushSubscription(bandId);
    return subscriptions || [];
  }),

  savePushSubscription: publicProcedure
    .input(
      z.object({
        subscription: z.string(),
      })
    )
    .mutation(async ({ input }) => {
      console.log("[savePushSubscription] Saving push subscription");
      try {
        const subscriptionData = JSON.parse(input.subscription);
        const result = await savePushSubscription(0, subscriptionData);
        console.log("[savePushSubscription] Subscription saved successfully");
        return { success: true, message: "Push subscription saved" };
      } catch (error) {
        console.error("[savePushSubscription] Error saving subscription:", error);
        throw error;
      }
    }),
});
