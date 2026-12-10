import { int, mysqlEnum, mysqlTable, text, timestamp, varchar, index, uniqueIndex, json } from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 * Extend this file with additional tables as your product grows.
 * Columns use camelCase to match both database fields and generated types.
 */
export const users = mysqlTable("users", {
  /**
   * Surrogate primary key. Auto-incremented numeric value managed by the database.
   * Use this for relations between tables.
   */
  id: int("id").autoincrement().primaryKey(),
  /** Manus OAuth identifier (openId) returned from the OAuth callback. Unique per user. */
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// Multi-band workspace foundation. Existing single-band tables remain unchanged until
// the migration is explicitly approved and applied to the remote database.
export const bands = mysqlTable("bands", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  slug: varchar("slug", { length: 120 }).notNull().unique(),
  logoUrl: text("logoUrl"),
  primaryColor: varchar("primaryColor", { length: 32 }).default("#D4A017").notNull(),
  viceAdminMemberId: int("viceAdminMemberId"),
  isActive: int("isActive").default(1).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  slugIdx: index("bands_slug_idx").on(table.slug),
}));

export type Band = typeof bands.$inferSelect;
export type InsertBand = typeof bands.$inferInsert;

export const bandMemberships = mysqlTable("band_memberships", {
  id: int("id").autoincrement().primaryKey(),
  bandId: int("bandId").notNull(),
  userId: int("userId").notNull(),
  role: mysqlEnum("role", ["owner", "admin", "member"]).default("member").notNull(),
  status: mysqlEnum("status", ["active", "invited", "suspended"]).default("active").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  bandUserIdx: uniqueIndex("band_memberships_band_user_idx").on(table.bandId, table.userId),
  userIdx: index("band_memberships_user_idx").on(table.userId),
  userStatusIdx: index("band_memberships_user_status_idx").on(table.userId, table.status),
}));

export type BandMembership = typeof bandMemberships.$inferSelect;
export type InsertBandMembership = typeof bandMemberships.$inferInsert;

// Band-scoped dynamic permissions. Missing rows intentionally fall back to
// the application defaults so existing users keep the current behaviour.
export const bandRolePermissions = mysqlTable("band_role_permissions", {
  id: int("id").autoincrement().primaryKey(),
  bandId: int("bandId").notNull(),
  role: mysqlEnum("role", ["vice_admin", "member"]).notNull(),
  permissionKey: varchar("permissionKey", { length: 80 }).notNull(),
  enabled: int("enabled").default(1).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  bandRoleKeyIdx: uniqueIndex("band_role_permissions_band_role_key_idx").on(table.bandId, table.role, table.permissionKey),
  bandIdx: index("band_role_permissions_band_idx").on(table.bandId),
}));

export type BandRolePermission = typeof bandRolePermissions.$inferSelect;
export type InsertBandRolePermission = typeof bandRolePermissions.$inferInsert;

// Band Management System Tables
export const bandMembers = mysqlTable("band_members", {
  id: int("id").autoincrement().primaryKey(),
  bandId: int("bandId").notNull().default(1),
  name: varchar("name", { length: 255 }).notNull(),
  instrument: varchar("instrument", { length: 255 }),
  color: varchar("color", { length: 50 }).default("blue").notNull(),
  avatarUrl: text("avatarUrl"),
  password: varchar("password", { length: 255 }).notNull(),
  isDeleted: int("isDeleted").default(0).notNull(),
  deletedAt: timestamp("deletedAt"),
  deletedBy: varchar("deletedBy", { length: 255 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  bandIdx: index("band_members_band_idx").on(table.bandId),
}));

export type BandMember = typeof bandMembers.$inferSelect;
export type InsertBandMember = typeof bandMembers.$inferInsert;

export const dataSavepoints = mysqlTable("data_savepoints", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  note: text("note"),
  snapshotData: json("snapshotData").notNull(),
  createdBy: varchar("createdBy", { length: 255 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => ({
  createdAtIdx: index("data_savepoints_created_at_idx").on(table.createdAt),
}));

export type DataSavepoint = typeof dataSavepoints.$inferSelect;
export type InsertDataSavepoint = typeof dataSavepoints.$inferInsert;

export const bandEvents = mysqlTable("band_events", {
  id: int("id").autoincrement().primaryKey(),
  bandId: int("bandId").notNull().default(1),
  title: varchar("title", { length: 255 }).notNull(),
  date: varchar("date", { length: 10 }).notNull(),
  startTime: json("startTime").$type<{ hour: string; minute: string; period: string } | null>(),
  endTime: json("endTime").$type<{ hour: string; minute: string; period: string } | null>(),
  timeSlot: mysqlEnum("timeSlot", ["pending", "morning", "afternoon", "evening"]),
  location: varchar("location", { length: 255 }).notNull(),
  type: mysqlEnum("type", ["rehearsal", "performance", "meeting", "other"]).notNull(),
  notes: text("notes"),
  isCompleted: int("isCompleted").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  // Index for date-based queries (calendar view)
  dateIdx: index("events_date_idx").on(table.bandId, table.date),
}));

export type BandEvent = Omit<typeof bandEvents.$inferSelect, 'startTime' | 'endTime'> & {
    startTime: { hour: string; minute: string; period: string } | null;
    endTime: { hour: string; minute: string; period: string } | null;
    timeSlot: 'pending' | 'morning' | 'afternoon' | 'evening' | null;
  };
export type InsertBandEvent = typeof bandEvents.$inferInsert;

// Time slot options: 'morning', 'afternoon', 'evening' or null if specific time is set

export const bandAttendance = mysqlTable("band_attendance", {
  id: int("id").autoincrement().primaryKey(),
  bandId: int("bandId").notNull().default(1),
  eventId: int("eventId").notNull(),
  memberId: int("memberId").notNull(),
  status: mysqlEnum("status", ["going", "not-going", "unknown"]).default("unknown").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  // Composite unique index for fast lookup and upsert
  eventMemberIdx: uniqueIndex("event_member_idx").on(table.bandId, table.eventId, table.memberId),
  // Index for querying all attendance by event
  eventIdIdx: index("attendance_event_id_idx").on(table.eventId),
}));

export type BandAttendance = typeof bandAttendance.$inferSelect;
export type InsertBandAttendance = typeof bandAttendance.$inferInsert;

export const bandHolidays = mysqlTable("band_holidays", {
  id: int("id").autoincrement().primaryKey(),
  bandId: int("bandId").notNull().default(1),
  date: varchar("date", { length: 10 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  bandDateIdx: uniqueIndex("band_holidays_band_date_idx").on(table.bandId, table.date),
}));
export type BandHoliday = typeof bandHolidays.$inferSelect;
export type InsertBandHoliday = typeof bandHolidays.$inferInsert;
export const bandSystemData = mysqlTable("band_system_data", {
  id: int("id").autoincrement().primaryKey(),
  bandId: int("bandId").notNull().default(1),
  adminPassword: varchar("adminPassword", { length: 255 }).notNull(),
  viceAdminPassword: varchar("viceAdminPassword", { length: 255 }),
  viceAdminMemberId: int("viceAdminMemberId"),
  isSetup: int("isSetup").default(0).notNull(),
  adminSubscription: text("adminSubscription"), // JSON string for admin's push subscription
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  bandIdx: index("band_system_data_band_idx").on(table.bandId),
}));

export type BandSystemData = typeof bandSystemData.$inferSelect;
export type InsertBandSystemData = typeof bandSystemData.$inferInsert;

// Notifications table
export const bandNotifications = mysqlTable("band_notifications", {
  id: int("id").autoincrement().primaryKey(),
  bandId: int("bandId").notNull().default(1),
  eventId: int("eventId"),
  memberId: int("memberId"),
  type: mysqlEnum("type", ["attendance-changed", "event-added", "event-updated", "event-deleted", "member-added", "member-deleted", "system"]).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  message: text("message").notNull(),
  isRead: int("isRead").default(0).notNull(),
  status: mysqlEnum("status", ["pending", "acknowledged", "dismissed"]).default("pending").notNull(),
  ackByDevice: varchar("ackByDevice", { length: 255 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (table) => ({
  // Index for sorting by createdAt (most common query pattern)
  createdAtIdx: index("notifications_created_at_idx").on(table.createdAt),
  // Index for unread notifications filter
  isReadIdx: index("notifications_is_read_idx").on(table.isRead),
  // Index for notification status lookup
  statusIdx: index("notifications_status_idx").on(table.status),
  bandUnreadCreatedAtIdx: index("notifications_band_unread_created_at_idx").on(table.bandId, table.isRead, table.createdAt),
}));

export type BandNotification = typeof bandNotifications.$inferSelect;
export type InsertBandNotification = typeof bandNotifications.$inferInsert;
// Web Push Subscriptions table
export const pushSubscriptions = mysqlTable("push_subscriptions", {
  id: int("id").autoincrement().primaryKey(),
  bandId: int("bandId").notNull().default(1),
  userId: int("userId").notNull(),
  endpoint: text("endpoint").notNull(),
  endpointHash: varchar("endpointHash", { length: 64 }).notNull(),
  auth: varchar("auth", { length: 255 }).notNull(),
  p256dh: varchar("p256dh", { length: 255 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (table) => ({
  // Index for userId lookup (get all subscriptions for a user)
  userIdIdx: index("push_subscriptions_user_id_idx").on(table.userId),
  bandUserIdx: index("push_subscriptions_band_user_idx").on(table.bandId, table.userId),
  endpointHashUniqueIdx: uniqueIndex("push_subscriptions_endpoint_hash_uidx").on(table.endpointHash),
}));

export type PushSubscription = typeof pushSubscriptions.$inferSelect;
export type InsertPushSubscription = typeof pushSubscriptions.$inferInsert;
