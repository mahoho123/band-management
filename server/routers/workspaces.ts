import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { issueLocalAdminSession } from "../_core/localMemberSession";
import {
  addBandMembership,
  createBandWorkspace,
  getBandMembership,
  listAccessibleBands,
} from "../workspaceDb";

function currentUserId(user: { id: number | string }) {
  const id = Number(user.id);
  if (!Number.isInteger(id) || id < 1) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "登入身份無效" });
  }
  return id;
}

export const workspaceRouter = router({
  list: publicProcedure.query(({ ctx }) => {
    const userId = ctx.localAdmin?.userId ?? ctx.user?.id;
    return userId ? listAccessibleBands(currentUserId({ id: userId })) : [];
  }),

  switch: publicProcedure
    .input(z.object({ bandId: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.localAdmin?.userId ?? ctx.user?.id;
      if (!userId) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "請先登入主管帳戶" });
      }
      const membership = await getBandMembership(currentUserId({ id: userId }), input.bandId);
      if (!membership) {
        throw new TRPCError({ code: "FORBIDDEN", message: "你沒有權限切換到此 Band" });
      }
      if (ctx.localAdmin) {
        await issueLocalAdminSession(ctx.res, ctx.req, ctx.localAdmin.name, currentUserId({ id: userId }), input.bandId);
      }
      return { success: true, bandId: input.bandId } as const;
    }),

  create: publicProcedure
    .input(z.object({
      name: z.string().trim().min(1).max(255),
      slug: z.string().trim().regex(/^[a-z0-9-]+$/).max(120),
      logoUrl: z.string().url().optional().nullable(),
      primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#D4A017"),
    }))
    .mutation(({ ctx, input }) => {
      const userId = ctx.localAdmin?.userId ?? ctx.user?.id;
      if (!userId) throw new TRPCError({ code: "UNAUTHORIZED", message: "請先登入" });
      return createBandWorkspace(input, currentUserId({ id: userId }));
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
