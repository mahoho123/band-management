import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const homeSource = readFileSync(resolve(process.cwd(), "client/src/pages/Home.tsx"), "utf8");
const bandSource = readFileSync(resolve(process.cwd(), "server/routers/band.ts"), "utf8");

describe("attendance visibility regression", () => {
  it("uses one filtered member collection for ordinary members", () => {
    expect(homeSource).toContain('if (currentUser?.role !== "member") return members;');
    expect(homeSource).toContain("return members.filter(member => member.id === currentUser.id);");
    expect(homeSource).toContain("visibleAttendanceMembers.map(member => {");
    expect(homeSource).toContain("visibleAttendanceMembers.filter(");
  });

  it("derives all attendance counts from visible members rather than raw attendance keys", () => {
    expect(homeSource).toContain("going: visibleAttendanceMembers.filter");
    expect(homeSource).toContain("notGoing: visibleAttendanceMembers.filter");
    expect(homeSource).toContain("unknown: visibleAttendanceMembers.filter");
    expect(homeSource).toContain("出席: {visibleAttendanceCounts.going}");
    expect(homeSource).toContain("{visibleAttendanceCounts.notGoing}");
    expect(homeSource).toContain("{visibleAttendanceCounts.unknown}");
  });

  it("enforces self-only reads and writes at the API boundary", () => {
    expect(bandSource).toContain("row.memberId === ctx.localMember!.memberId");
    expect(bandSource).toContain('普通成員只可以修改自己嘅出席狀態');
    expect(bandSource).toContain("input.changes.some(change => change.memberId !== ctx.localMember?.memberId)");
  });
});
