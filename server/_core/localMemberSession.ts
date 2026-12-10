import { parse as parseCookieHeader } from "cookie";
import { SignJWT, jwtVerify } from "jose";
import type { Request, Response } from "express";
import { ENV } from "./env";
import { getSessionCookieOptions } from "./cookies";

export const LOCAL_MEMBER_COOKIE_NAME = "band_member_session";
export const LOCAL_ADMIN_COOKIE_NAME = "band_admin_session";
export const LOCAL_VICE_ADMIN_COOKIE_NAME = "band_vice_admin_session";
const LOCAL_MEMBER_SESSION_MS = 1000 * 60 * 60 * 24 * 30;

type LocalMemberSession = {
  memberId: number;
  bandId: number;
  userId?: number;
  role: "member";
  name: string;
};

type LocalViceAdminSession = {
  memberId: number;
  bandId: number;
  role: "vice-admin";
  name: string;
};

function secretKey() {
  return new TextEncoder().encode(ENV.cookieSecret);
}

function bearerToken(req: Request) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  return token || null;
}

function matchesSessionKind(payload: Record<string, unknown>, cookieName: string) {
  if (cookieName === LOCAL_VICE_ADMIN_COOKIE_NAME) return payload.role === "vice-admin";
  if (cookieName === LOCAL_ADMIN_COOKIE_NAME) return payload.role === "member" && payload.memberId === 0;
  return payload.role === "member" && typeof payload.memberId === "number" && payload.memberId > 0;
}

async function issueSession(res: Response, req: Request, cookieName: string, session: LocalMemberSession | LocalViceAdminSession, maxAge = LOCAL_MEMBER_SESSION_MS) {
  const token = await new SignJWT({
    memberId: session.memberId,
    bandId: session.bandId,
    ...(typeof (session as LocalMemberSession).userId === "number" ? { userId: (session as LocalMemberSession).userId } : {}),
    role: session.role,
    name: session.name,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(secretKey());

  res.cookie(cookieName, token, {
    ...getSessionCookieOptions(req),
    maxAge,
  });
  return token;
}

export async function issueLocalMemberSession(res: Response, req: Request, session: LocalMemberSession) {
  return issueSession(res, req, LOCAL_MEMBER_COOKIE_NAME, session);
}

export async function issueLocalAdminSession(res: Response, req: Request, name = "主管", userId?: number, bandId = 1) {
  return issueSession(res, req, LOCAL_ADMIN_COOKIE_NAME, {
    memberId: 0,
    bandId,
    role: "member",
    name,
    ...(userId ? { userId } : {}),
  }, LOCAL_MEMBER_SESSION_MS);
}

export async function issueLocalViceAdminSession(res: Response, req: Request, bandId = 1, memberId = 0, name = "副主席") {
  return issueSession(res, req, LOCAL_VICE_ADMIN_COOKIE_NAME, {
    memberId,
    bandId,
    role: "vice-admin",
    name,
  });
}

async function readSession(req: Request, cookieName: string, expectedRole: "member" | "vice-admin" = "member"): Promise<LocalMemberSession | LocalViceAdminSession | null> {
  const rawCookie = req.headers.cookie;
  const token = (rawCookie ? parseCookieHeader(rawCookie)[cookieName] : undefined) ?? bearerToken(req);
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (
      typeof payload.memberId !== "number" ||
      typeof payload.bandId !== "number" ||
      payload.role !== expectedRole ||
      (payload.userId !== undefined && typeof payload.userId !== "number") ||
      typeof payload.name !== "string" ||
      !matchesSessionKind(payload as Record<string, unknown>, cookieName)
    ) {
      return null;
    }

    return {
      memberId: payload.memberId,
      bandId: payload.bandId,
      ...(typeof payload.userId === "number" ? { userId: payload.userId } : {}),
      role: expectedRole,
      name: payload.name,
    } as LocalMemberSession | LocalViceAdminSession;
  } catch {
    return null;
  }
}

export async function readLocalMemberSession(req: Request) {
  return (await readSession(req, LOCAL_MEMBER_COOKIE_NAME, "member")) as LocalMemberSession | null;
}

export async function readLocalAdminSession(req: Request) {
  return (await readSession(req, LOCAL_ADMIN_COOKIE_NAME, "member")) as LocalMemberSession | null;
}

export async function readLocalViceAdminSession(req: Request) {
  return (await readSession(req, LOCAL_VICE_ADMIN_COOKIE_NAME, "vice-admin")) as LocalViceAdminSession | null;
}

export function clearLocalMemberSession(res: Response, req: Request) {
  const options = getSessionCookieOptions(req);
  res.clearCookie(LOCAL_MEMBER_COOKIE_NAME, options);
  res.clearCookie(LOCAL_ADMIN_COOKIE_NAME, options);
  res.clearCookie(LOCAL_VICE_ADMIN_COOKIE_NAME, options);
}

export const LOCAL_SESSION_TOKEN_STORAGE_KEY = "bandLocalSessionToken";

export type { LocalMemberSession, LocalViceAdminSession };
