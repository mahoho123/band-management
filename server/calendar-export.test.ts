import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const homeSource = readFileSync(
  resolve(import.meta.dirname, "../client/src/pages/Home.tsx"),
  "utf8",
);

 describe("calendar JPG export", () => {
  it("uses an offscreen wide calendar with 16:9 high-resolution JPG output", () => {
    expect(homeSource).toContain('import { toJpeg } from "html-to-image";');
    expect(homeSource).toContain('data-calendar-export="true"');
    expect(homeSource).toContain("width: 960");
    expect(homeSource).toContain("height: 540");
    expect(homeSource).toContain("pixelRatio: 2");
    expect(homeSource).toContain("quality: 0.95");
    expect(homeSource).toContain("skipFonts: true");
    expect(homeSource).toContain("link.download = `${bandName}_${calendarYear}年${calendarMonth + 1}月_月曆.jpg`");
    expect(homeSource).toContain('currentUser.role === "admin"');
  });

  it("keeps the export control next to 今天 and includes calendar content", () => {
    const todayIndex = homeSource.indexOf("今天");
    const exportButtonIndex = homeSource.indexOf("匯出圖片");
    expect(todayIndex).toBeGreaterThan(-1);
    expect(exportButtonIndex).toBeGreaterThan(todayIndex);
    expect(homeSource).toContain("renderCalendarExport()");
    expect(homeSource).toContain("{activeWorkspace?.name || \"目前 Band\"}");
    expect(homeSource).toContain("{event.notes}");
    expect(homeSource).toContain("{holiday.name}");
    expect(homeSource).toContain("{TYPE_CONFIG[event.type]?.emoji || \"📌\"}");
    expect(homeSource).toContain("📝 {event.notes}");
    expect(homeSource).not.toContain("月曆.png");
  });
});
