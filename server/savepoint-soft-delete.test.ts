import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("soft-delete and savepoint safety contracts", () => {
  const root = resolve(process.cwd());
  const schema = readFileSync(resolve(root, "drizzle/schema.ts"), "utf8");
  const db = readFileSync(resolve(root, "server/db.ts"), "utf8");
  const bandRouter = readFileSync(resolve(root, "server/routers/band.ts"), "utf8");
  const workspaceRouter = readFileSync(resolve(root, "server/routers/workspaces.ts"), "utf8");

  it("stores member deletion metadata and a core-data snapshot", () => {
    expect(schema).toContain("isDeleted: int(\"isDeleted\")");
    expect(schema).toContain("deletedAt: timestamp(\"deletedAt\")");
    expect(schema).toContain("export const dataSavepoints");
    expect(db).toContain("eq(bandMembers.isDeleted, 0)");
    expect(db).toContain("eq(bandMembers.isDeleted, 1)");
    expect(db).toContain("bandAttendance");
    expect(db).toContain("bandRolePermissions");
  });

  it("exposes guarded trash operations and emergency restore flow", () => {
    expect(bandRouter).toContain("registerMember:");
    expect(bandRouter).toContain("此 Band 目前未開放註冊");
    expect(bandRouter).toContain("deletedMembers:");
    expect(bandRouter).toContain("restoreMember:");
    expect(bandRouter).toContain("permanentlyDeleteMember:");
    expect(bandRouter).toContain('requireBandPermission(ctx, bandId, "members.delete")');
    expect(workspaceRouter).toContain("createDataSavepoint(");
    expect(workspaceRouter).toContain("emergency-before-restore-");
    expect(workspaceRouter).toContain("restoreDataSavepoint(input.id)");
    expect(workspaceRouter).toContain("exportData:");
  });
});
