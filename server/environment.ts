import type { Request } from "express";

/** Published domains. Preview and local development deliberately remain unfiltered. */
const PRODUCTION_HOSTS = new Set([
  "bandmanage-nisjjqwq.manus.space",
  "adagio.manus.space",
]);

export function getRequestHost(req: Pick<Request, "headers" | "hostname">): string {
  const forwardedHost = req.headers["x-forwarded-host"];
  const hostHeader = Array.isArray(forwardedHost)
    ? forwardedHost[0]
    : forwardedHost?.split(",")[0]?.trim();
  return (hostHeader || req.hostname || "").split(":")[0].toLowerCase();
}

export function isPublishedRequest(req: Pick<Request, "headers" | "hostname">): boolean {
  return PRODUCTION_HOSTS.has(getRequestHost(req));
}

type MemberVisibilityRecord = {
  name?: string | null;
  is_test?: boolean | null;
  isTest?: boolean | null;
};

/** Test records are hidden only at the published boundary; database rows are never deleted. */
export function isTestMember(member: MemberVisibilityRecord): boolean {
  return member.is_test === true || member.isTest === true || /test/i.test(member.name ?? "");
}

export function filterPublishedMembers<T extends MemberVisibilityRecord>(
  members: T[],
  published: boolean,
): T[] {
  return published ? members.filter(member => !isTestMember(member)) : members;
}

export function membersCacheKey(published: boolean): string {
  return `members:${published ? "production" : "preview"}`;
}
