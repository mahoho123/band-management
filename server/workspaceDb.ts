import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { bands, bandMembers, bandMemberships, users, type InsertBand } from "../drizzle/schema";
import { getDb } from "./db";

export async function listAccessibleBands(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: bands.id,
      name: bands.name,
      slug: bands.slug,
      logoUrl: bands.logoUrl,
      primaryColor: bands.primaryColor,
      viceAdminMemberId: bands.viceAdminMemberId,
      isActive: bands.isActive,
      role: bandMemberships.role,
      membershipStatus: bandMemberships.status,
    })
    .from(bandMemberships)
    .innerJoin(bands, eq(bands.id, bandMemberships.bandId))
    .where(and(eq(bandMemberships.userId, userId), eq(bandMemberships.status, "active"), eq(bands.isActive, 1)));
}

export async function listActiveBands() {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({ id: bands.id, name: bands.name, slug: bands.slug })
    .from(bands)
    .where(eq(bands.isActive, 1));
}

export async function listManagedBands(userId: number, isGlobalManager = false, activeOnly = false) {
  const db = await getDb();
  if (!db) return [];
  const query = db
    .select({
      id: bands.id,
      name: bands.name,
      slug: bands.slug,
      logoUrl: bands.logoUrl,
      primaryColor: bands.primaryColor,
      viceAdminMemberId: bands.viceAdminMemberId,
      isActive: bands.isActive,
      role: bandMemberships.role,
      membershipStatus: bandMemberships.status,
    })
    .from(bandMemberships)
    .innerJoin(bands, eq(bands.id, bandMemberships.bandId));
  if (isGlobalManager) {
    const globalQuery = db
      .select({
        id: bands.id,
        name: bands.name,
        slug: bands.slug,
        logoUrl: bands.logoUrl,
        primaryColor: bands.primaryColor,
        viceAdminMemberId: bands.viceAdminMemberId,
        isActive: bands.isActive,
        role: bandMemberships.role,
        membershipStatus: bandMemberships.status,
      })
      .from(bands)
      .leftJoin(bandMemberships, and(eq(bandMemberships.bandId, bands.id), eq(bandMemberships.userId, userId)));
    const rows = await (activeOnly ? globalQuery.where(eq(bands.isActive, 1)) : globalQuery);
    return rows.map(row => ({
      ...row,
      role: row.role ?? "member" as const,
      membershipStatus: row.membershipStatus ?? "active" as const,
    }));
  }
  return query.where(and(eq(bandMemberships.userId, userId), eq(bandMemberships.status, "active")));
}

export async function deleteBandWorkspace(bandId: number) {
  const db = await getDb();
  if (!db) return null;
  await db.delete(bandMemberships).where(eq(bandMemberships.bandId, bandId));
  await db.delete(bands).where(eq(bands.id, bandId));
  return { id: bandId, deleted: true } as const;
}

export async function getBand(bandId: number) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.select().from(bands).where(eq(bands.id, bandId)).limit(1);
  return result[0] ?? null;
}

export async function getBandBySlug(slug: string) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.select().from(bands).where(eq(bands.slug, slug)).limit(1);
  return result[0] ?? null;
}

export async function updateBandWorkspace(bandId: number, data: { name?: string; slug?: string; logoUrl?: string | null; isActive?: number }) {
  const db = await getDb();
  if (!db) return null;
  await db.update(bands).set(data).where(eq(bands.id, bandId));
  return getBand(bandId);
}

export async function listBandMemberships(bandId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({
      id: bandMemberships.id,
      bandId: bandMemberships.bandId,
      userId: bandMemberships.userId,
      role: bandMemberships.role,
      status: bandMemberships.status,
      name: users.name,
      email: users.email,
    })
    .from(bandMemberships)
    .innerJoin(users, eq(users.id, bandMemberships.userId))
    .where(eq(bandMemberships.bandId, bandId));
}

export async function setBandMembership(input: {
  bandId: number;
  userId: number;
  role: "owner" | "admin" | "member";
  status: "active" | "invited" | "suspended";
}) {
  const db = await getDb();
  if (!db) return null;
  return db.transaction(async tx => {
    // 「admin」係每個 Band 的副主席角色：設定新副主席前，先將同一
    // Band 其他 active admin 降回普通會員，確保一隊最多一名副主席。
    if (input.role === "admin" && input.status === "active") {
      await tx.update(bandMemberships)
        .set({ role: "member" })
        .where(and(
          eq(bandMemberships.bandId, input.bandId),
          eq(bandMemberships.role, "admin"),
          eq(bandMemberships.status, "active"),
        ));
    }

    const existing = await tx.select().from(bandMemberships)
      .where(and(eq(bandMemberships.bandId, input.bandId), eq(bandMemberships.userId, input.userId))).limit(1);
    if (existing[0]) {
      await tx.update(bandMemberships).set({ role: input.role, status: input.status }).where(eq(bandMemberships.id, existing[0].id));
      return { ...existing[0], role: input.role, status: input.status };
    }
    await tx.insert(bandMemberships).values(input);
    const created = await tx.select().from(bandMemberships)
      .where(and(eq(bandMemberships.bandId, input.bandId), eq(bandMemberships.userId, input.userId))).limit(1);
    return created[0] ?? null;
  });
}

export async function listManagedMemberDirectory(userId: number, isGlobalManager = false) {
  const db = await getDb();
  if (!db) return [];
  const query = db
    .selectDistinct({
      id: bandMembers.id,
      name: bandMembers.name,
      instrument: bandMembers.instrument,
      bandId: bandMembers.bandId,
      bandName: bands.name,
    })
    .from(bandMembers)
    .innerJoin(bands, eq(bands.id, bandMembers.bandId));
  if (isGlobalManager) {
    return query.where(eq(bands.isActive, 1));
  }
  return query
    .innerJoin(bandMemberships, eq(bandMemberships.bandId, bandMembers.bandId))
    .where(and(eq(bandMemberships.userId, userId), eq(bandMemberships.status, "active")));
}

export async function moveBandMember(memberId: number, targetBandId: number, managerUserId: number, isGlobalManager = false) {
  const db = await getDb();
  if (!db) return null;
  const source = await db.select({ bandId: bandMembers.bandId }).from(bandMembers).where(eq(bandMembers.id, memberId)).limit(1);
  const sourceBandId = source[0]?.bandId;
  if (!sourceBandId) return null;
  const memberships = await db.select({ bandId: bandMemberships.bandId, role: bandMemberships.role })
    .from(bandMemberships)
    .where(and(eq(bandMemberships.userId, managerUserId), eq(bandMemberships.status, "active")));
  const canManage = new Set(memberships.filter(item => item.role === "owner" || item.role === "admin").map(item => item.bandId));
  if (!isGlobalManager && (!canManage.has(sourceBandId) || !canManage.has(targetBandId))) return null;
  await db.update(bandMembers).set({ bandId: targetBandId }).where(eq(bandMembers.id, memberId));
  return { memberId, sourceBandId, targetBandId };
}

async function generateUniqueBandSlug(): Promise<string> {
  const db = await getDb();
  if (!db) throw new Error("資料庫未連線，無法產生 Band 網址代號");
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const slug = `band-${randomBytes(3).toString("hex")}`;
    const existing = await db.select({ id: bands.id }).from(bands).where(eq(bands.slug, slug)).limit(1);
    if (existing.length === 0) return slug;
  }
  throw new Error("無法產生唯一 Band 網址代號，請稍後再試");
}

export async function createBandWorkspace(
  input: Omit<InsertBand, "slug"> & { slug?: string },
  ownerUserId: number,
) {
  const db = await getDb();
  if (!db) return null;
  const slug = input.slug || await generateUniqueBandSlug();
  const bandInput: InsertBand = { ...input, slug };
  const result = await db.insert(bands).values(bandInput);
  const bandId = Number(result[0]?.insertId ?? 0);
  if (!bandId) return null;
  await db.insert(bandMemberships).values({
    bandId,
    userId: ownerUserId,
    role: "owner",
    status: "active",
  });
  return { id: bandId, ...bandInput, slug, role: "owner" as const, membershipStatus: "active" as const };
}

export async function getBandMembership(userId: number, bandId: number) {
  const db = await getDb();
  if (!db) return null;
  const result = await db
    .select()
    .from(bandMemberships)
    .innerJoin(bands, eq(bands.id, bandMemberships.bandId))
    .where(and(eq(bandMemberships.userId, userId), eq(bandMemberships.bandId, bandId), eq(bandMemberships.status, "active"), eq(bands.isActive, 1)))
    .limit(1);
  return result[0]?.band_memberships ?? null;
}

export async function addBandMembership(
  bandId: number,
  userId: number,
  role: "admin" | "member" = "member",
) {
  const db = await getDb();
  if (!db) return null;
  return db.insert(bandMemberships).values({ bandId, userId, role, status: "active" });
}
