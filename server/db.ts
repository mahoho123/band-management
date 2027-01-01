import { eq, and, gte, lte, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { InsertUser, users, bands, bandMembers, bandEvents, bandAttendance, bandHolidays, bandSystemData, bandNotifications, pushSubscriptions, bandMemberships, bandRolePermissions, dataSavepoints, BandMember, BandEvent, BandAttendance, BandHoliday, BandSystemData, BandNotification, PushSubscription, InsertBandMember, InsertBandEvent, InsertBandAttendance, InsertBandHoliday, InsertBandSystemData, InsertBandNotification, InsertPushSubscription } from "../drizzle/schema";
import { ENV } from './_core/env';
import { hashPassword, isHashedPassword, verifyPassword } from './_core/passwords';
import { desc } from "drizzle-orm";
import { createHash } from "node:crypto";
import { getFromCache, setInCache, deleteFromCache, withInFlight, CACHE_KEYS, getFromSharedCache, setInSharedCache, deleteFromSharedCache, isSharedCacheReady } from "./cache";

let _db: ReturnType<typeof drizzle> | null = null;

/** Keep login and registration names comparable without exposing passwords. */
export function normalizeMemberName(name: string): string {
  return name
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = 'admin';
      updateSet.role = 'admin';
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);

  return result.length > 0 ? result[0] : undefined;
}

// TODO: add feature queries here as your schema grows.

// Band Management System queries
export async function getBandMembers(bandId = 1) {
  const db = await getDb();
  if (!db) return [];
  return await db.select({
    id: bandMembers.id,
    name: bandMembers.name,
    instrument: bandMembers.instrument,
    color: bandMembers.color,
    avatarUrl: bandMembers.avatarUrl,
    password: bandMembers.password,
  }).from(bandMembers).where(and(eq(bandMembers.bandId, bandId), eq(bandMembers.isDeleted, 0)));
}

export async function getBandMemberById(id: number) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.select().from(bandMembers).where(and(eq(bandMembers.id, id), eq(bandMembers.isDeleted, 0))).limit(1);
  return result[0] ?? null;
}

/** Resolve exact-name candidates internally; callers must never return this list to clients. */
export async function getBandMembersByName(name: string) {
  const db = await getDb();
  if (!db) return [];
  const normalizedName = normalizeMemberName(name);
  if (!normalizedName) return [];
  const exactMatches = await db.select().from(bandMembers).where(and(eq(bandMembers.name, normalizedName), eq(bandMembers.isDeleted, 0))).limit(20);
  if (exactMatches.length > 0) return exactMatches;

  // Existing records may contain legacy Unicode spaces or composed characters.
  // Only use the normalized fallback when the indexed exact lookup finds nothing.
  const activeMembers = await db.select().from(bandMembers).where(eq(bandMembers.isDeleted, 0)).limit(500);
  return activeMembers.filter(member => normalizeMemberName(member.name) === normalizedName).slice(0, 20);
}

export async function addBandMember(member: InsertBandMember, bandId = 1) {
  const db = await getDb();
  if (!db) return null;
  const values: InsertBandMember = {
    ...member,
    name: normalizeMemberName(member.name),
    bandId,
    password: !member.password || isHashedPassword(member.password) ? member.password : hashPassword(member.password),
  };
  const result = await db.insert(bandMembers).values(values);
  return result;
}

export async function deleteBandMember(id: number, bandId = 1) {
  const db = await getDb();
  if (!db) return null;
  return await db.update(bandMembers).set({ isDeleted: 1, deletedAt: new Date() }).where(and(eq(bandMembers.id, id), eq(bandMembers.bandId, bandId), eq(bandMembers.isDeleted, 0)));
}

export async function bulkDeleteBandMembers(ids: number[], bandId = 1) {
  const db = await getDb();
  const normalizedIds = [...new Set(ids)].filter(id => Number.isInteger(id) && id > 0).slice(0, 500);
  if (!db || normalizedIds.length === 0) return { count: 0 };
  const result = await db.update(bandMembers)
    .set({ isDeleted: 1, deletedAt: new Date() })
    .where(and(inArray(bandMembers.id, normalizedIds), eq(bandMembers.bandId, bandId), eq(bandMembers.isDeleted, 0)));
  return { count: Number(result[0]?.affectedRows ?? 0) };
}

export async function getDeletedBandMembers(bandId = 1) {
  const db = await getDb();
  if (!db) return [];
  return db.select({
    id: bandMembers.id,
    name: bandMembers.name,
    instrument: bandMembers.instrument,
    color: bandMembers.color,
    avatarUrl: bandMembers.avatarUrl,
    bandId: bandMembers.bandId,
    bandName: bands.name,
    deletedAt: bandMembers.deletedAt,
    deletedBy: bandMembers.deletedBy,
  }).from(bandMembers).leftJoin(bands, eq(bandMembers.bandId, bands.id)).where(and(eq(bandMembers.bandId, bandId), eq(bandMembers.isDeleted, 1))).orderBy(desc(bandMembers.deletedAt));
}

export async function restoreBandMember(id: number, bandId = 1) {
  const db = await getDb();
  if (!db) return null;
  return db.update(bandMembers).set({ isDeleted: 0, deletedAt: null, deletedBy: null }).where(and(eq(bandMembers.id, id), eq(bandMembers.bandId, bandId), eq(bandMembers.isDeleted, 1)));
}

export async function permanentlyDeleteBandMember(id: number, bandId = 1) {
  const db = await getDb();
  if (!db) return null;
  await db.delete(bandMembers).where(and(eq(bandMembers.id, id), eq(bandMembers.bandId, bandId), eq(bandMembers.isDeleted, 1)));
  return { id, deleted: true } as const;
}

type CoreSnapshot = Record<string, unknown[]>;

function serialiseSnapshot(value: unknown) {
  return JSON.parse(JSON.stringify(value)) as CoreSnapshot;
}

function restoreDates<T extends Record<string, unknown>>(row: T, dateKeys: string[]) {
  const restored = { ...row } as Record<string, unknown>;
  for (const key of dateKeys) {
    if (typeof restored[key] === "string") restored[key] = new Date(restored[key] as string);
  }
  return restored as T;
}

export async function createDataSavepoint(name: string, note: string | null, createdBy: string | null) {
  const db = await getDb();
  if (!db) return null;
  const [snapshotRows] = await Promise.all([
    Promise.all([
      db.select().from(bands),
      db.select().from(bandMembers),
      db.select().from(bandEvents),
      db.select().from(bandAttendance),
      db.select().from(bandHolidays),
      db.select().from(bandSystemData),
      db.select().from(bandNotifications),
      db.select().from(bandMemberships),
      db.select().from(bandRolePermissions),
      db.select().from(pushSubscriptions),
    ]),
  ]);
  const [bandsRows, membersRows, eventsRows, attendanceRows, holidaysRows, systemRows, notificationsRows, membershipsRows, permissionsRows, subscriptionsRows] = snapshotRows;
  const snapshot = serialiseSnapshot({ bands: bandsRows, bandMembers: membersRows, bandEvents: eventsRows, bandAttendance: attendanceRows, bandHolidays: holidaysRows, bandSystemData: systemRows, bandNotifications: notificationsRows, bandMemberships: membershipsRows, bandRolePermissions: permissionsRows, pushSubscriptions: subscriptionsRows });
  const result = await db.insert(dataSavepoints).values({ name, note, createdBy, snapshotData: snapshot as any });
  return { id: Number(result[0].insertId), name, note, createdBy };
}

export async function listDataSavepoints() {
  const db = await getDb();
  if (!db) return [];
  return db.select({ id: dataSavepoints.id, name: dataSavepoints.name, note: dataSavepoints.note, createdBy: dataSavepoints.createdBy, createdAt: dataSavepoints.createdAt }).from(dataSavepoints).orderBy(desc(dataSavepoints.createdAt));
}

export async function getDataSavepoint(id: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select().from(dataSavepoints).where(eq(dataSavepoints.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function restoreDataSavepoint(id: number) {
  const db = await getDb();
  if (!db) return null;
  const savepoint = await getDataSavepoint(id);
  if (!savepoint) return null;
  const snapshot = savepoint.snapshotData as CoreSnapshot;
  await db.transaction(async tx => {
    await tx.delete(bandAttendance);
    await tx.delete(bandNotifications);
    await tx.delete(bandRolePermissions);
    await tx.delete(bandMemberships);
    await tx.delete(pushSubscriptions);
    await tx.delete(bandEvents);
    await tx.delete(bandHolidays);
    await tx.delete(bandSystemData);
    await tx.delete(bandMembers);
    await tx.delete(bands);
    const insert = async (table: any, rows: unknown[], dateKeys: string[] = []) => {
      if (rows?.length) await tx.insert(table).values(rows.map(row => restoreDates(row as Record<string, unknown>, dateKeys)) as any);
    };
    await insert(bands, snapshot.bands ?? [], ["createdAt", "updatedAt"]);
    await insert(bandMembers, snapshot.bandMembers ?? [], ["createdAt", "updatedAt", "deletedAt"]);
    await insert(bandEvents, snapshot.bandEvents ?? [], ["createdAt", "updatedAt"]);
    await insert(bandAttendance, snapshot.bandAttendance ?? [], ["createdAt", "updatedAt"]);
    await insert(bandHolidays, snapshot.bandHolidays ?? [], ["createdAt", "updatedAt"]);
    await insert(bandSystemData, snapshot.bandSystemData ?? [], ["createdAt", "updatedAt"]);
    await insert(bandNotifications, snapshot.bandNotifications ?? [], ["createdAt"]);
    await insert(bandMemberships, snapshot.bandMemberships ?? [], ["createdAt", "updatedAt"]);
    await insert(bandRolePermissions, snapshot.bandRolePermissions ?? [], ["createdAt", "updatedAt"]);
    await insert(pushSubscriptions, snapshot.pushSubscriptions ?? [], ["createdAt", "updatedAt"]);
  });
  return { id, restored: true } as const;
}

export async function updateBandMember(id: number, data: Partial<BandMember>, bandId = 1) {
  const db = await getDb();
  if (!db) return null;
  const normalizedData = data.name === undefined ? data : { ...data, name: normalizeMemberName(data.name) };
  const values = normalizedData.password === undefined || !normalizedData.password || isHashedPassword(normalizedData.password)
    ? normalizedData
    : { ...normalizedData, password: hashPassword(normalizedData.password) };
  return await db.update(bandMembers).set(values).where(and(eq(bandMembers.id, id), eq(bandMembers.bandId, bandId)));
}

export type BandEventDateRange = {
  fromDate?: string;
  toDate?: string;
};

export async function getBandEvents(bandId = 1, range: BandEventDateRange = {}) {
  const db = await getDb();
  if (!db) return [];

  const eventConditions = [eq(bandEvents.bandId, bandId)];
  if (range.fromDate) eventConditions.push(gte(bandEvents.date, range.fromDate));
  if (range.toDate) eventConditions.push(lte(bandEvents.date, range.toDate));
  const eventWhere = and(...eventConditions);
  const events = await db.select().from(bandEvents).where(eventWhere);

  // 無日期範圍時保持一次活動 query + 一次出席 query；有範圍時只讀取該範圍的 eventId，避免載入整個 Band 的出席資料。
  const attendanceWhere = range.fromDate || range.toDate
    ? events.length > 0
      ? and(eq(bandAttendance.bandId, bandId), inArray(bandAttendance.eventId, events.map(event => event.id)))
      : null
    : eq(bandAttendance.bandId, bandId);
  const allAttendance = attendanceWhere
    ? await db.select({
        eventId: bandAttendance.eventId,
        memberId: bandAttendance.memberId,
        status: bandAttendance.status,
      }).from(bandAttendance).where(attendanceWhere)
    : [];
  
  // 將出席記錄按 eventId 分組（使用字串 key 確保 JSON 序列化後一致）
  const attendanceByEvent: Record<number, Record<string, string>> = {};
  allAttendance.forEach((a) => {
    if (!attendanceByEvent[a.eventId]) {
      attendanceByEvent[a.eventId] = {};
    }
    attendanceByEvent[a.eventId][String(a.memberId)] = a.status;
  });
  
  // 將出席記錄合併到活動中
  return events.map((event) => ({
    ...event,
    attendance: attendanceByEvent[event.id] ?? {},
  }));
}

export async function addBandEvent(event: InsertBandEvent, bandId = 1) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.insert(bandEvents).values({ ...event, bandId });
  return result;
}

export async function updateBandEvent(id: number, data: Partial<BandEvent>, bandId = 1) {
  const db = await getDb();
  if (!db) return null;
  return await db.update(bandEvents).set(data).where(and(eq(bandEvents.id, id), eq(bandEvents.bandId, bandId)));
}

export async function deleteBandEvent(id: number, bandId = 1) {
  const db = await getDb();
  if (!db) return null;
  return await db.delete(bandEvents).where(and(eq(bandEvents.id, id), eq(bandEvents.bandId, bandId)));
}

export async function getBandAttendance(eventId: number, bandId = 1) {
  const db = await getDb();
  if (!db) return [];
  return await db.select().from(bandAttendance).where(and(eq(bandAttendance.eventId, eventId), eq(bandAttendance.bandId, bandId)));
}

export async function setAttendance(eventId: number, memberId: number, status: string, bandId = 1) {
  const db = await getDb();
  if (!db) return { success: false };
  // Use INSERT ... ON DUPLICATE KEY UPDATE for atomic upsert (requires unique index on eventId+memberId)
  await db.insert(bandAttendance)
    .values({ bandId, eventId, memberId, status: status as any })
    .onDuplicateKeyUpdate({ set: { status: status as any, updatedAt: new Date() } });
  return { success: true, eventId, memberId, status };
}

export async function clearAttendance(eventId: number, memberId: number, bandId = 1) {
  const db = await getDb();
  if (!db) return { success: false };
  await db.delete(bandAttendance).where(
    and(
      eq(bandAttendance.eventId, eventId),
      eq(bandAttendance.memberId, memberId),
      eq(bandAttendance.bandId, bandId),
    ),
  );
  return { success: true, eventId, memberId, status: "clear" as const };
}

export async function getBandHolidays(bandId = 1) {
  const db = await getDb();
  if (!db) return [];
  return await db.select().from(bandHolidays).where(eq(bandHolidays.bandId, bandId));
}

export async function addBandHoliday(holiday: InsertBandHoliday, bandId = 1) {
  const db = await getDb();
  if (!db) return null;
  return await db.insert(bandHolidays).values({ ...holiday, bandId }).onDuplicateKeyUpdate({ set: { name: holiday.name } });
}

export async function getBandSystemData(bandId = 1) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.select().from(bandSystemData).where(eq(bandSystemData.bandId, bandId)).limit(1);
  return result.length > 0 ? result[0] : null;
}

export async function setBandViceAdminMember(bandId: number, memberId: number | null) {
  const db = await getDb();
  if (!db) return null;
  if (memberId !== null) {
    const member = await db.select({ id: bandMembers.id })
      .from(bandMembers)
      .where(and(eq(bandMembers.id, memberId), eq(bandMembers.bandId, bandId)))
      .limit(1);
    if (!member[0]) return null;
  }
  const band = await db.select({ id: bands.id })
    .from(bands)
    .where(eq(bands.id, bandId))
    .limit(1);
  if (!band[0]) return null;
  await db.update(bands)
    .set({ viceAdminMemberId: memberId, updatedAt: new Date() })
    .where(eq(bands.id, bandId));
  return { bandId, memberId } as const;
}

export async function migratePlaintextPasswords(): Promise<void> {
  const db = await getDb();
  if (!db) return;

  const [systemRows, members] = await Promise.all([
    db.select().from(bandSystemData).limit(1),
    db.select().from(bandMembers),
  ]);
  const system = systemRows[0];
  if (system && (!isHashedPassword(system.adminPassword) || (system.viceAdminPassword && !isHashedPassword(system.viceAdminPassword)))) {
    await db.update(bandSystemData)
      .set({
        adminPassword: isHashedPassword(system.adminPassword) ? system.adminPassword : hashPassword(system.adminPassword),
        viceAdminPassword: system.viceAdminPassword && !isHashedPassword(system.viceAdminPassword)
          ? hashPassword(system.viceAdminPassword)
          : system.viceAdminPassword,
        updatedAt: new Date(),
      })
      .where(eq(bandSystemData.id, system.id));
  }

  await Promise.all(
    members
      .filter(member => Boolean(member.password) && !isHashedPassword(member.password))
      .map(member => db.update(bandMembers)
        .set({ password: hashPassword(member.password), updatedAt: new Date() })
        .where(eq(bandMembers.id, member.id)))
  );
}

export async function initBandSystemData(adminPassword: string, bandId = 1) {
  const db = await getDb();
  if (!db) return null;
  const storedPassword = isHashedPassword(adminPassword) ? adminPassword : hashPassword(adminPassword);
  const existing = await db.select().from(bandSystemData).where(eq(bandSystemData.bandId, bandId)).limit(1);
  if (existing.length > 0) {
    return await db.update(bandSystemData).set({ adminPassword: storedPassword, isSetup: 1 }).where(eq(bandSystemData.id, existing[0].id));
  } else {
    return await db.insert(bandSystemData).values({ bandId, adminPassword: storedPassword, isSetup: 1 });
  }
}

export async function updateViceAdminPassword(viceAdminPassword: string, bandId = 1) {
  const db = await getDb();
  if (!db) return null;
  const storedPassword = isHashedPassword(viceAdminPassword) ? viceAdminPassword : hashPassword(viceAdminPassword);
  const existing = await db.select().from(bandSystemData).where(eq(bandSystemData.bandId, bandId)).limit(1);
  if (existing.length > 0) {
    return await db.update(bandSystemData).set({ viceAdminPassword: storedPassword, updatedAt: new Date() }).where(eq(bandSystemData.id, existing[0].id));
  }
  return null;
}

export async function verifyViceAdminPassword(password: string, bandId = 1) {
  const db = await getDb();
  if (!db) return { success: false, message: "系統未初始化" };
  const result = await db.select().from(bandSystemData).where(eq(bandSystemData.bandId, bandId)).limit(1);
  if (!result.length || !result[0].viceAdminPassword) {
    return { success: false, message: "副主席尚未設定密碼，請聯絡主管" };
  }
  if (verifyPassword(password, result[0].viceAdminPassword)) {
    if (!isHashedPassword(result[0].viceAdminPassword)) {
      await db.update(bandSystemData)
        .set({ viceAdminPassword: hashPassword(password), updatedAt: new Date() })
        .where(eq(bandSystemData.id, result[0].id));
    }
    return { success: true, message: "副主席密碼驗證成功" };
  }
  return { success: false, message: "副主席密碼錯誤" };
}

export async function updateBandSystemData(adminPassword: string, bandId = 1) {
  const storedPassword = isHashedPassword(adminPassword) ? adminPassword : hashPassword(adminPassword);
  const db = await getDb();
  if (!db) {
    console.log("[updateBandSystemData] Database not available");
    return null;
  }
  
  try {
    const existing = await db.select().from(bandSystemData).where(eq(bandSystemData.bandId, bandId)).limit(1);
    console.log("[updateBandSystemData] Existing records:", existing);
    
    if (existing.length > 0) {
      const updateResult = await db
        .update(bandSystemData)
        .set({
          adminPassword: storedPassword,
          updatedAt: new Date()
        })
        .where(eq(bandSystemData.id, existing[0].id));
      
      // Verify the update by selecting the record again
      const updated = await db
        .select()
        .from(bandSystemData)
        .where(eq(bandSystemData.id, existing[0].id))
        .limit(1);
      
      console.log("[updateBandSystemData] Updated record:", updated);
      
      if (updated.length > 0) return updated[0];
    }

    return null;
  } catch (error) {
    console.error("[updateBandSystemData] Error:", error);
    throw error;
  }
}

// Notification queries
export async function createNotification(notification: InsertBandNotification) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.insert(bandNotifications).values(notification);
  deleteFromCache(CACHE_KEYS.BAND_UNREAD_NOTIFICATIONS(notification.bandId ?? 1));
  await deleteFromSharedCache(CACHE_KEYS.BAND_UNREAD_NOTIFICATIONS(notification.bandId ?? 1));
  return result;
}

export async function getNotifications() {
  const db = await getDb();
  if (!db) return [];
  return await db.select().from(bandNotifications).orderBy(desc(bandNotifications.createdAt));
}

export async function getUnreadNotifications(bandId = 1) {
  const db = await getDb();
  if (!db) return [];
  const cacheKey = CACHE_KEYS.BAND_UNREAD_NOTIFICATIONS(bandId);
  const sharedCached = await getFromSharedCache<BandNotification[]>(cacheKey);
  if (sharedCached) {
    setInCache(cacheKey, sharedCached, 5);
    return sharedCached;
  }
  const sharedCacheReady = await isSharedCacheReady();
  if (!sharedCacheReady) {
    const cached = getFromCache<BandNotification[]>(cacheKey);
    if (cached) return cached;
  }
  return withInFlight(cacheKey, async () => {
    const sharedAlreadyCached = await getFromSharedCache<BandNotification[]>(cacheKey);
    if (sharedAlreadyCached) {
      setInCache(cacheKey, sharedAlreadyCached, 5);
      return sharedAlreadyCached;
    }
    if (!sharedCacheReady) {
      const alreadyCached = getFromCache<BandNotification[]>(cacheKey);
      if (alreadyCached) return alreadyCached;
    }
    const notifications = await db.select().from(bandNotifications)
      .where(and(eq(bandNotifications.isRead, 0), eq(bandNotifications.bandId, bandId)))
      .orderBy(desc(bandNotifications.createdAt));
    setInCache(cacheKey, notifications, 5);
    await setInSharedCache(cacheKey, notifications, 5);
    return notifications;
  });
}

export async function markNotificationAsRead(id: number) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.update(bandNotifications).set({ isRead: 1 }).where(eq(bandNotifications.id, id));
  return result;
}

export async function acknowledgeNotification(id: number, deviceId: string, bandId = 1) {
  const db = await getDb();
  if (!db) return null;
  const result = await db
    .update(bandNotifications)
    .set({
      status: "acknowledged",
      isRead: 1,
      ackByDevice: deviceId,
    })
    .where(and(
      eq(bandNotifications.id, id),
      eq(bandNotifications.bandId, bandId),
      eq(bandNotifications.status, "pending"),
    ));
  deleteFromCache(CACHE_KEYS.BAND_UNREAD_NOTIFICATIONS(bandId));
  await deleteFromSharedCache(CACHE_KEYS.BAND_UNREAD_NOTIFICATIONS(bandId));
  return result;
}

export async function markAllNotificationsAsRead() {
  const db = await getDb();
  if (!db) return null;
  return await db.update(bandNotifications).set({ isRead: 1 }).where(eq(bandNotifications.isRead, 0));
}

// Push Subscription queries
export function hashPushEndpoint(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex");
}

export async function savePushSubscription(userId: number, subscription: any, bandId = 1) {
  const db = await getDb();
  if (!db) return null;

  const key = `push-subscription:${subscription.endpoint}`;
  return withInFlight(key, async () => {
    try {
      // endpointHash 唯一索引 + ON DUPLICATE KEY UPDATE 令不同 Node instance
      // 同時註冊同一 endpoint 時由資料庫原子處理，不再依賴 process-local lock。
      const endpointHash = hashPushEndpoint(subscription.endpoint);
      return await db.insert(pushSubscriptions).values({
        userId,
        bandId,
        endpoint: subscription.endpoint,
        endpointHash,
        auth: subscription.keys.auth,
        p256dh: subscription.keys.p256dh,
      }).onDuplicateKeyUpdate({
        set: {
          userId,
          bandId,
          endpoint: subscription.endpoint,
          auth: subscription.keys.auth,
          p256dh: subscription.keys.p256dh,
          updatedAt: new Date(),
        },
      });
    } catch (error) {
      console.error("[savePushSubscription] Error:", error);
      throw error;
    }
  });
}

export async function getPushSubscriptionsForUser(userId: number, bandId?: number) {
  const db = await getDb();
  if (!db) return [];
  
  try {
    const conditions = bandId === undefined
      ? eq(pushSubscriptions.userId, userId)
      : and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.bandId, bandId));
    return await db.select().from(pushSubscriptions).where(conditions);
  } catch (error) {
    console.error("[getPushSubscriptionsForUser] Error:", error);
    return [];
  }
}

export async function getAllPushSubscriptions() {
  const db = await getDb();
  if (!db) return [];
  
  try {
    return await db.select().from(pushSubscriptions);
  } catch (error) {
    console.error("[getAllPushSubscriptions] Error:", error);
    return [];
  }
}

export async function deletePushSubscription(endpoint: string) {
  const db = await getDb();
  if (!db) return null;
  
  try {
    return await db
      .delete(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, endpoint));
  } catch (error) {
    console.error("[deletePushSubscription] Error:", error);
    throw error;
  }
}

// Admin Push Subscription queries
export async function updateAdminPushSubscription(subscription: string | null, bandId = 1) {
  const db = await getDb();
  if (!db) return null;
  
  try {
    const existing = await db.select().from(bandSystemData).where(eq(bandSystemData.bandId, bandId)).limit(1);
    if (existing.length > 0) {
      return await db
        .update(bandSystemData)
        .set({ adminSubscription: subscription })
        .where(eq(bandSystemData.id, existing[0].id));
    }
    return null;
  } catch (error) {
    console.error("[updateAdminPushSubscription] Error:", error);
    throw error;
  }
}

// Admin user ID constant
const ADMIN_USER_ID = 0;

export async function getAdminPushSubscription(bandId?: number) {
  // Returns all admin subscriptions for multi-device support
  const db = await getDb();
  if (!db) return [];
  
  try {
    const conditions = bandId === undefined
      ? eq(pushSubscriptions.userId, ADMIN_USER_ID)
      : and(eq(pushSubscriptions.userId, ADMIN_USER_ID), eq(pushSubscriptions.bandId, bandId));
    return await db.select().from(pushSubscriptions).where(conditions);
  } catch (error) {
    console.error("[getAdminPushSubscription] Error:", error);
    return [];
  }
}

// Admin WhatsApp Number queries
