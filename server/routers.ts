import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { bandRouter } from "./routers/band";
import { workspaceRouter } from "./routers/workspaces";
import { publicProcedure, router } from "./_core/trpc";

export const appRouter = router({
    // if you need to use socket.io, read and register route in server/_core/index.ts, all api should start with '/api/' so that the gateway can route correctly
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    localSession: publicProcedure.query(({ ctx }) => {
      // 主管及副主席登入時可能短暫同時存在舊會員 Cookie；按權限由高至低取 session。
      const session = ctx.localAdmin ?? ctx.localViceAdmin ?? ctx.localMember;
      return session
        ? { bandId: session.bandId, memberId: session.memberId, name: session.name, role: session.role }
        : null;
    }),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return {
        success: true,
      } as const;
    }),
  }),

  band: bandRouter,
  workspaces: workspaceRouter,
});

export type AppRouter = typeof appRouter;
