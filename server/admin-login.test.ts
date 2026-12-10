import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("admin login flow", () => {
  const home = readFileSync(resolve(process.cwd(), "client/src/pages/Home.tsx"), "utf8");

  it("allows supervisor login with password only", () => {
    const handler = home.slice(home.indexOf("const handleAdminLogin"), home.indexOf("const syncMemberBandAfterLogin"));
    const form = home.slice(home.indexOf("onSubmit={handleAdminLogin}"), home.indexOf("{/* Register Modal */}"));
    expect(handler).not.toContain("請先選擇樂隊");
    expect(handler).toContain("{ password: adminLoginPassword }");
    expect(form).not.toContain('id="admin-login-band"');
    expect(form).toContain("主管密碼");
  });

  it("keeps Band selection for vice-chair login", () => {
    const viceForm = home.slice(home.indexOf("onSubmit={handleViceAdminLogin}"), home.indexOf("onSubmit={handleAdminLogin}"));
    expect(viceForm).toContain('id="vice-login-band"');
  });
});
