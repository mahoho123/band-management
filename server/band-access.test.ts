import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const { getBandMembership } = vi.hoisted(() => ({ getBandMembership: vi.fn() }));
vi.mock("./workspaceDb", () => ({ getBandMembership }));

import { resolveBandId } from "./routers/band";
import { CACHE_KEYS } from "./cache";

describe("Band access boundaries", () => {
  beforeEach(() => {
    getBandMembership.mockReset();
  });

  it("keeps a local member inside the authenticated member Band", async () => {
    const ctx = {
      user: null,
      localMember: { bandId: 7 },
      localAdmin: null,
    };

    await expect(resolveBandId(ctx, 8)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(resolveBandId(ctx, 7)).resolves.toBe(7);
  });

  it("uses the active local admin Band when no Band is supplied", async () => {
    getBandMembership.mockResolvedValueOnce({ bandId: 2, userId: 3, status: "active" });
    await expect(resolveBandId({
      user: null,
      localMember: null,
      localAdmin: { bandId: 2, userId: 3 },
    })).resolves.toBe(2);
  });

  it("allows a local admin to access only an active membership", async () => {
    getBandMembership.mockResolvedValueOnce({ bandId: 9, userId: 3, status: "active" });
    await expect(
      resolveBandId({
        user: null,
        localMember: null,
        localAdmin: { bandId: 1, userId: 3 },
      }, 9),
    ).resolves.toBe(9);

    getBandMembership.mockResolvedValueOnce(null);
    await expect(
      resolveBandId({
        user: null,
        localMember: null,
        localAdmin: { bandId: 1, userId: 3 },
      }, 10),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("keeps vice-admin and unauthenticated requests from selecting another Band", async () => {
    await expect(resolveBandId({ user: null, localMember: null, localAdmin: null }, 2))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("keeps cache keys separate between Bands", () => {
    expect(CACHE_KEYS.BAND_MEMBERS(1)).not.toBe(CACHE_KEYS.BAND_MEMBERS(2));
    expect(CACHE_KEYS.BAND_EVENTS(1)).not.toBe(CACHE_KEYS.BAND_EVENTS(2));
    expect(CACHE_KEYS.BAND_ATTENDANCE(1, 10)).not.toBe(CACHE_KEYS.BAND_ATTENDANCE(2, 10));
  });

  it("requires system/password mutations to resolve the active Band", () => {
    const source = readFileSync(resolve(import.meta.dirname, "routers/band.ts"), "utf8");
    expect(source).toContain("initBandSystemData(input.adminPassword, bandId)");
    expect(source).toContain("updateBandSystemData(input.adminPassword, bandId)");
    expect(source).toContain("verifyViceAdminPassword(input.password, bandId)");
  });

  it("binds vice-admin login to the selected Band and replaces stale sessions", () => {
    const source = readFileSync(resolve(import.meta.dirname, "routers/band.ts"), "utf8");
    expect(source).toContain("bandId: z.number().int().positive().optional()");
    expect(source).toContain("const bandId = input.bandId ?? 1");
    expect(source).toContain("clearLocalMemberSession(ctx.res, ctx.req);");
    expect(source).toContain("return result.success ? { ...result, bandId } : result;");
  });
});
