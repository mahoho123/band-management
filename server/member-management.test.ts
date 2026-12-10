import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("member management scalability contracts", () => {
  const root = resolve(process.cwd());
  const home = readFileSync(resolve(root, "client/src/pages/Home.tsx"), "utf8");
  const bandRouter = readFileSync(resolve(root, "server/routers/band.ts"), "utf8");
  const db = readFileSync(resolve(root, "server/db.ts"), "utf8");

  it("provides guarded bulk soft-delete for members", () => {
    expect(bandRouter).toContain("bulkDeleteMembers:");
    expect(bandRouter).toContain('requireBandPermission(ctx, bandId, "members.delete")');
    expect(bandRouter).toContain("bulkDeleteBandMembers(input.ids, bandId)");
    expect(db).toContain("export async function bulkDeleteBandMembers");
  });

  it("renders search, status filter, pagination and per-member selection", () => {
    expect(home).toContain("memberSearch");
    expect(home).toContain("memberStatusFilter");
    expect(home).toContain("visibleMembers.map");
    expect(home).toContain("選取會員 ${member.name}");
    expect(home).toContain("上一頁");
    expect(home).toContain("下一頁");
    expect(home).toContain("批量停用選取會員");
  });
});
