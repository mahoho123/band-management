/*
 * Band 隊管理系統 - 主頁面
 * Design: 清新樂譜 (Sheet Music Minimalism)
 * - White background, purple-blue gradient brand color
 * - Noto Sans HK typography, different weights for hierarchy
 * - Card-based layout with subtle shadows
 */

import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { DatePicker } from "@/components/DatePicker";
import { EQUIPMENT_LOAN_EMBED_URL } from "@shared/equipmentLoan";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { AdminPushSubscription } from "@/components/AdminPushSubscription";
import PWAInstallPrompt from "@/components/PWAInstallPrompt";
import { BandWorkspaceSwitcher } from "@/components/BandWorkspaceSwitcher";
import { CustomPopoverDropdown } from "@/components/CustomPopoverDropdown";
import { clearOfflineQueryCache } from "@/lib/offlineCache";
import { clearLocalSessionToken, setLocalSessionToken } from "@/lib/localSessionToken";
import { toJpeg } from "html-to-image";


import { trpc } from "@/lib/trpc";
import { useRoute } from "wouter";
import {
  buildEventDates,
  commitRepeatDates,
  toggleRepeatDate,
} from "@/lib/repeatDates";

// Helper functions for Web Push
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/\-/g, "+")
    .replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64(buffer: any): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

// ============================================
// TYPES
// ============================================
interface Member {
  id: number;
  name: string;
  instrument: string;
  color: string;
  password: string;
  avatarUrl?: string | null;
}

interface BandEvent {
  id: number;
  title: string;
  date: string;
  startTime: { hour: string; minute: string; period: string } | null;
  endTime: { hour: string; minute: string; period: string } | null;
  timeSlot?: string | null; // 'morning', 'afternoon', 'evening' (legacy)
  location: string;
  type: "rehearsal" | "performance" | "meeting" | "other";
  notes?: string | null;
  attendance: Record<string, string>;
  isCompleted?: number | boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

type AttendanceStatus = "going" | "not-going" | "unknown" | "clear";

const ROLE_PERMISSION_DEFINITIONS = [
  ["月曆", [["calendar.view", "查看月曆"], ["calendar.edit", "編輯假期及日期資料"]]],
  ["活動", [["events.view", "查看活動"], ["events.create", "新增活動"], ["events.edit", "編輯活動"], ["events.delete", "刪除活動"]]],
  ["出席", [["attendance.view", "查看出席狀態"], ["attendance.edit", "更新出席狀態"]]],
  ["成員", [["members.view", "查看成員"], ["members.create", "新增成員"], ["members.edit", "編輯成員"], ["members.delete", "刪除成員"]]],
  ["Band 工作區", [["workspace.switch", "切換 Band"], ["workspace.manage", "管理 Band 工作區"]]],
  ["器材借用", [["equipment.view", "查看器材借用平台"], ["equipment.manage", "管理器材借用"]]],
  ["通知及推播", [["notifications.view", "查看通知"], ["notifications.send", "發送通知"], ["push.manage", "管理推播設定"]]],
  ["幫助", [["help.view", "查看幫助及指南"]]],
] as const;

function getNextAttendanceStatus(
  currentStatus: string | undefined,
  requestedStatus: AttendanceStatus,
): AttendanceStatus {
  // 重複點擊已選狀態會真正清除資料，而不是寫入另一個待確認狀態。
  return currentStatus === requestedStatus ? "clear" : requestedStatus;
}

interface Holiday {
  date: string;
  name: string;
}

interface SystemData {
  isSetup: boolean;
  adminPassword: string;
  viceAdminPassword?: string; // 副主席的密碼
  members: Member[];
  events: BandEvent[];
  holidays: Holiday[];
  adminWhatsApp?: string; // 主管的 WhatsApp 號碼
}

interface CurrentUser {
  id: number | "admin" | "vice-admin";
  role: "admin" | "member" | "vice-admin";
  name: string;
}

// ============================================
// HONG KONG PUBLIC HOLIDAYS 2026-2030
// ============================================
const HK_HOLIDAYS_DATA: Record<number, Holiday[]> = {
  2026: [
    { date: "2026-01-01", name: "元旦" },
    { date: "2026-02-17", name: "農曆年初一" },
    { date: "2026-02-18", name: "農曆年初二" },
    { date: "2026-02-19", name: "農曆年初三" },
    { date: "2026-04-03", name: "耶穌受難節" },
    { date: "2026-04-04", name: "耶穌受難節翌日" },
    { date: "2026-04-06", name: "復活節星期一" },
    { date: "2026-04-05", name: "清明節" },
    { date: "2026-05-01", name: "勞動節" },
    { date: "2026-05-25", name: "佛誕" },
    { date: "2026-06-19", name: "端午節" },
    { date: "2026-07-01", name: "香港特別行政區成立紀念日" },
    { date: "2026-09-26", name: "中秋節翌日" },
    { date: "2026-10-01", name: "國慶日" },
    { date: "2026-10-19", name: "重陽節" },
    { date: "2026-12-25", name: "聖誕節" },
    { date: "2026-12-26", name: "聖誕節後第一個周日" },
  ],
  2027: [
    { date: "2027-01-01", name: "元旦" },
    { date: "2027-02-06", name: "農曆年初一" },
    { date: "2027-02-07", name: "農曆年初二" },
    { date: "2027-02-08", name: "農曆年初三" },
    { date: "2027-03-26", name: "耶穌受難節" },
    { date: "2027-03-27", name: "耶穌受難節翌日" },
    { date: "2027-03-29", name: "復活節星期一" },
    { date: "2027-04-05", name: "清明節" },
    { date: "2027-05-01", name: "勞動節" },
    { date: "2027-05-14", name: "佛誕" },
    { date: "2027-06-09", name: "端午節" },
    { date: "2027-07-01", name: "香港特別行政區成立紀念日" },
    { date: "2027-09-16", name: "中秋節翌日" },
    { date: "2027-10-01", name: "國慶日" },
    { date: "2027-10-09", name: "重陽節" },
    { date: "2027-12-25", name: "聖誕節" },
    { date: "2027-12-26", name: "聖誕節後第一個周日" },
  ],
  2028: [
    { date: "2028-01-01", name: "元旦" },
    { date: "2028-01-26", name: "農曆年初一" },
    { date: "2028-01-27", name: "農曆年初二" },
    { date: "2028-01-28", name: "農曆年初三" },
    { date: "2028-04-14", name: "耶穌受難節" },
    { date: "2028-04-15", name: "耶穌受難節翌日" },
    { date: "2028-04-17", name: "復活節星期一" },
    { date: "2028-04-04", name: "清明節" },
    { date: "2028-05-01", name: "勞動節" },
    { date: "2028-05-02", name: "佛誕" },
    { date: "2028-05-29", name: "端午節" },
    { date: "2028-07-01", name: "香港特別行政區成立紀念日" },
    { date: "2028-10-04", name: "中秋節翌日" },
    { date: "2028-10-01", name: "國慶日" },
    { date: "2028-10-27", name: "重陽節" },
    { date: "2028-12-25", name: "聖誕節" },
    { date: "2028-12-26", name: "聖誕節後第一個周日" },
  ],
  2029: [
    { date: "2029-01-01", name: "元旦" },
    { date: "2029-02-13", name: "農曆年初一" },
    { date: "2029-02-14", name: "農曆年初二" },
    { date: "2029-02-15", name: "農曆年初三" },
    { date: "2029-03-30", name: "耶穌受難節" },
    { date: "2029-03-31", name: "耶穌受難節翌日" },
    { date: "2029-04-02", name: "復活節星期一" },
    { date: "2029-04-04", name: "清明節" },
    { date: "2029-05-01", name: "勞動節" },
    { date: "2029-05-21", name: "佛誕" },
    { date: "2029-06-16", name: "端午節" },
    { date: "2029-07-01", name: "香港特別行政區成立紀念日" },
    { date: "2029-09-25", name: "中秋節翌日" },
    { date: "2029-10-01", name: "國慶日" },
    { date: "2029-10-16", name: "重陽節" },
    { date: "2029-12-25", name: "聖誕節" },
    { date: "2029-12-26", name: "聖誕節後第一個周日" },
  ],
  2030: [
    { date: "2030-01-01", name: "元旦" },
    { date: "2030-02-03", name: "農曆年初一" },
    { date: "2030-02-04", name: "農曆年初二" },
    { date: "2030-02-05", name: "農曆年初三" },
    { date: "2030-04-19", name: "耶穌受難節" },
    { date: "2030-04-20", name: "耶穌受難節翌日" },
    { date: "2030-04-22", name: "復活節星期一" },
    { date: "2030-04-05", name: "清明節" },
    { date: "2030-05-01", name: "勞動節" },
    { date: "2030-05-10", name: "佛誕" },
    { date: "2030-06-05", name: "端午節" },
    { date: "2030-07-01", name: "香港特別行政區成立紀念日" },
    { date: "2030-09-13", name: "中秋節翌日" },
    { date: "2030-10-01", name: "國慶日" },
    { date: "2030-10-06", name: "重陽節" },
    { date: "2030-12-25", name: "聖誕節" },
    { date: "2030-12-26", name: "聖誕節後第一個周日" },
  ],
};

// ============================================
// UTILITY FUNCTIONS
// ============================================
function formatDateStr(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function calculateEasterHolidays(year: number): Holiday[] {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31) - 1;
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  const easterSunday = new Date(year, month, day);
  const goodFriday = new Date(easterSunday);
  goodFriday.setDate(goodFriday.getDate() - 2);
  const holySaturday = new Date(easterSunday);
  holySaturday.setDate(holySaturday.getDate() - 1);
  const easterMonday = new Date(easterSunday);
  easterMonday.setDate(easterMonday.getDate() + 1);
  return [
    { date: formatDateStr(goodFriday), name: "耶穌受難節" },
    { date: formatDateStr(holySaturday), name: "耶穌受難節翌日" },
    { date: formatDateStr(easterMonday), name: "復活節星期一" },
  ];
}

function initializeHolidays(savedHolidays: Holiday[]): Holiday[] {
  const holidays: Holiday[] = [];
  for (let year = 2026; year <= 2030; year++) {
    if (HK_HOLIDAYS_DATA[year]) holidays.push(...HK_HOLIDAYS_DATA[year]);
  }
  const currentYear = new Date().getFullYear();
  for (let year = 2031; year <= currentYear + 10; year++) {
    const fixed: Holiday[] = [
      { date: `${year}-01-01`, name: "元旦" },
      { date: `${year}-05-01`, name: "勞動節" },
      { date: `${year}-07-01`, name: "香港特別行政區成立紀念日" },
      { date: `${year}-10-01`, name: "國慶日" },
      { date: `${year}-12-25`, name: "聖誕節" },
      { date: `${year}-12-26`, name: "聖誕節後第一個周日" },
    ];
    holidays.push(...fixed, ...calculateEasterHolidays(year));
  }
  if (savedHolidays && savedHolidays.length > 0) {
    savedHolidays.forEach(h => {
      if (!holidays.find(existing => existing.date === h.date)) {
        holidays.push(h);
      }
    });
  }
  return holidays;
}

function getHKTime(): Date {
  // 使用系統時間（假設系統時區已設定為 HK 時區 UTC+8）
  // 或者可以手動調整時區偏移
  const now = new Date();
  // 如果需要從香港天文台 API 獲取精確時間，可以在此添加
  // 但為了性能，使用本地系統時間
  return now;
}

function isDayCompleted(dateStr: string): boolean {
  const hkNow = getHKTime();
  const todayStr = formatDateStr(hkNow);
  return dateStr < todayStr;
}

// Check if event has ended based on end time
function isEventEnded(event: BandEvent): boolean {
  const hkNow = getHKTime();
  const todayStr = formatDateStr(hkNow);

  if (event.date < todayStr) return true;
  if (event.date > todayStr) return false;

  // If no specific end time, can't determine if ended
  if (!event.endTime) return false;

  // Use Hong Kong time for comparison
  const nowTime = `${String(hkNow.getHours()).padStart(2, "0")}:${String(hkNow.getMinutes()).padStart(2, "0")}`;
  
  // Get end time in 24-hour format
  // This works for both specific time mode and time slot mode
  // In time slot mode, parseTime12To24 returns default times (09:00, 14:00, 19:00)
  const endTime24 =
    typeof event.endTime === "object"
      ? parseTime12To24(
          event.endTime.hour,
          event.endTime.minute,
          event.endTime.period
        )
      : (event.endTime as any);
  
  // Event is ended only if current time > end time
  return nowTime > endTime24;
}

// Check if event start time has passed (for edit permission)
function hasEventStartTimePassed(event: BandEvent): boolean {
  const hkNow = getHKTime();
  const todayStr = formatDateStr(hkNow);

  // If event date is in the past, start time has passed
  if (event.date < todayStr) return true;

  // If event date is in the future, start time hasn't passed
  if (event.date > todayStr) return false;

  // 關鍵修正：如果是今天且沒有具體時分，判定為未結束（不鎖定編輯）
  const endHour = event.endTime?.hour;
  const endMinute = event.endTime?.minute;
  const hasSpecificEndTime = endHour && endHour !== "--" && endMinute && endMinute !== "--";
  if (!event.endTime || !hasSpecificEndTime) {
    return false; 
  }

  // 只有有具體時間時才做 24 小時比對
  const nowTime = `${String(hkNow.getHours()).padStart(2, "0")}:${String(hkNow.getMinutes()).padStart(2, "0")}`;
  const endTime24 = parseTime12To24(endHour, endMinute, event.endTime.period);
  return nowTime > endTime24;
}

function getEventStatus(
  event: BandEvent
): "upcoming" | "ongoing" | "completed" {
  const hkNow = getHKTime();
  const todayStr = formatDateStr(hkNow);
  if (event.date < todayStr) return "completed";
  if (event.date > todayStr) return "upcoming";

  // If no specific time, can't determine status
  if (!event.startTime || !event.endTime) return "upcoming";

  const nowTime = `${String(hkNow.getHours()).padStart(2, "0")}:${String(hkNow.getMinutes()).padStart(2, "0")}`;
  const startTime24 =
    typeof event.startTime === "object"
      ? parseTime12To24(
          event.startTime.hour,
          event.startTime.minute,
          event.startTime.period
        )
      : (event.startTime as any);
  const endTime24 =
    typeof event.endTime === "object"
      ? parseTime12To24(
          event.endTime.hour,
          event.endTime.minute,
          event.endTime.period
        )
      : (event.endTime as any);
  if (nowTime >= startTime24 && nowTime <= endTime24) return "ongoing";
  if (nowTime > endTime24) return "completed";
  return "upcoming";
}

function formatDate(dateStr: string): string {
  const [year, month, day] = dateStr.split("-");
  return `${year}年${parseInt(month)}月${parseInt(day)}日`;
}

function formatTime12Full(time24: string | null | any): string {
  if (!time24) return "待定";
  const [hours, minutes] = time24.split(":").map(Number);
  const ampm = hours >= 12 ? "下午" : "上午";
  const hours12 = hours % 12 || 12;
  return `${ampm} ${hours12}:${String(minutes).padStart(2, "0")}`;
}

function formatTimeObjectTo12(timeObj: any): string {
  if (!timeObj || timeObj.period === "pending") return "待定";
  
  const periodMap: any = {
    morning: "上午", afternoon: "下午", evening: "晚上",
    上午: "上午", 下午: "下午", 晚上: "晚上"
  };
  const chinesePeriod = periodMap[timeObj.period] || timeObj.period;

  // 修正：只要有時段就顯示時段，不再回傳「待定」
  if (timeObj.hour === "--" || !timeObj.hour) {
    return chinesePeriod; 
  }

  return `${chinesePeriod} ${timeObj.hour}:${String(timeObj.minute).padStart(2, "0")}`;
}



function legacyTimeToSelectorValue(hour: string, minute: string, period: string): string | null {
  if (!hour || hour === "--" || !minute || minute === "--") return null;
  return parseTime12To24(hour, minute, period);
}

function selectorTimeToLegacy(time: string | null | undefined): {
  hour: string;
  minute: string;
  period: string;
} {
  if (!time) return { hour: "", minute: "", period: "pending" };
  const [rawHour, minute = "00"] = time.split(":");
  const numericHour = Number(rawHour);
  const period = numericHour >= 19 ? "晚上" : numericHour >= 12 ? "下午" : "上午";
  return {
    hour: String(numericHour % 12 || 12),
    minute,
    period,
  };
}

function parseTime12To24(hour: string, minute: string, ampm: string): string {
  // Normalize period to handle both Chinese and English period names
  // Map Chinese period names to their 24h equivalents for arithmetic
  const normalizedPeriod = (() => {
    if (ampm === "上午" || ampm === "AM" || ampm === "morning") return "AM";
    if (ampm === "下午" || ampm === "PM" || ampm === "afternoon") return "PM";
    if (ampm === "晚上" || ampm === "evening") return "EVENING";
    return ampm;
  })();

  // If hour and minute are provided, use them (specific time mode)
  if (hour && hour !== "--" && minute && minute !== "--") {
    let h = parseInt(hour);
    if (normalizedPeriod === "PM" && h !== 12) h += 12;
    if (normalizedPeriod === "AM" && h === 12) h = 0;
    if (normalizedPeriod === "EVENING" && h !== 12) h += 12; // 晚上 treated as PM
    return `${String(h).padStart(2, "0")}:${minute}`;
  }

  // Handle time slot mode (when hour/minute are empty)
  if (ampm === "pending" || ampm === "待定") return "pending";
  if (normalizedPeriod === "AM") return "09:00"; // Morning default: 09:00
  if (normalizedPeriod === "PM") return "14:00"; // Afternoon default: 14:00
  if (normalizedPeriod === "EVENING") return "19:00"; // Evening default: 19:00

  // Fallback for AM/PM without hour/minute
  return "00:00";
}

const TYPE_CONFIG = {
  rehearsal: {
    text: "排練",
    emoji: "🎸",
    icon: "fa-guitar",
    color: "bg-amber-100 text-amber-700",
    border: "border-amber-400",
  },
  performance: {
    text: "演出",
    emoji: "🎶",
    icon: "fa-microphone",
    color: "bg-red-100 text-red-700",
    border: "border-red-400",
  },
  meeting: {
    text: "會議",
    emoji: "👥",
    icon: "fa-users",
    color: "bg-green-100 text-green-700",
    border: "border-green-400",
  },
  other: {
    text: "其他",
    emoji: "📌",
    icon: "fa-calendar",
    color: "bg-gray-100 text-gray-700",
    border: "border-gray-400",
  },
};

const MEMBER_COLORS = [
  "blue", "violet", "green", "red", "yellow", "pink", "indigo", "orange",
  "teal", "cyan", "sky", "lime", "emerald", "rose", "fuchsia", "slate",
  "brown", "navy",
];
const COLOR_MAP: Record<string, string> = {
  blue: "bg-amber-500",
  violet: "bg-violet-600",
  green: "bg-green-500",
  red: "bg-red-500",
  yellow: "bg-yellow-500",
  pink: "bg-pink-500",
  indigo: "bg-indigo-500",
  orange: "bg-orange-500",
  teal: "bg-teal-600",
  cyan: "bg-cyan-600",
  sky: "bg-sky-600",
  lime: "bg-lime-600",
  emerald: "bg-emerald-600",
  rose: "bg-rose-600",
  fuchsia: "bg-fuchsia-600",
  slate: "bg-slate-600",
  brown: "bg-stone-700",
  navy: "bg-blue-900",
};
const COLOR_HEX: Record<string, string> = {
  blue: "#f59e0b", violet: "#7c3aed", green: "#16a34a", red: "#dc2626",
  yellow: "#ca8a04", pink: "#db2777", indigo: "#4f46e5", orange: "#ea580c",
  teal: "#0f766e", cyan: "#0891b2", sky: "#0284c7", lime: "#65a30d",
  emerald: "#059669", rose: "#e11d48", fuchsia: "#c026d3", slate: "#475569",
  brown: "#78350f", navy: "#1e3a8a",
};

async function compressAvatarImage(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("請選擇圖片檔案");
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = objectUrl;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("圖片讀取失敗"));
    });
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 200;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("瀏覽器不支援圖片處理");
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const sx = (image.naturalWidth - side) / 2;
    const sy = (image.naturalHeight - side) / 2;
    context.drawImage(image, sx, sy, side, side, 0, 0, 200, 200);
    const type = "image/webp";
    for (let quality = 0.86; quality >= 0.18; quality -= 0.08) {
      const dataUrl = canvas.toDataURL(type, quality);
      const bytes = Math.ceil((dataUrl.length - dataUrl.indexOf(",") - 1) * 3 / 4);
      if (bytes <= 100 * 1024) return dataUrl;
    }
    const fallback = canvas.toDataURL("image/jpeg", 0.5);
    const fallbackBytes = Math.ceil((fallback.length - fallback.indexOf(",") - 1) * 3 / 4);
    if (fallbackBytes > 100 * 1024) throw new Error("圖片無法壓縮至 100KB 以內");
    return fallback;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function MemberAvatar({
  member,
  className,
}: {
  member: { name: string; color: string; avatarUrl?: string | null };
  className: string;
}) {
  const hasImage = Boolean(member.avatarUrl);
  const customColor = !hasImage && member.color.startsWith("#") ? { backgroundColor: member.color } : undefined;
  return (
    <div className={`flex shrink-0 items-center justify-center overflow-hidden text-white ${hasImage ? "bg-gray-100" : (COLOR_MAP[member.color] || "bg-amber-500")} ${className}`} style={customColor}>
      {hasImage ? <img src={member.avatarUrl!} alt={`${member.name} 頭像`} className="h-full w-full object-cover" loading="lazy" /> : member.name.charAt(0)}
    </div>
  );
}

// ============================================
// TOAST COMPONENT
// ============================================
interface ToastState {
  message: string;
  type: "success" | "error" | "info";
  visible: boolean;
}

// ============================================
// MAIN APP COMPONENT
// ============================================
export default function Home() {
  const queryClient = useQueryClient();
  const [, bandRouteParams] = useRoute("/band/:slug");
  const bandSlug = bandRouteParams?.slug;

  // Keep the local session state above the data hooks so band-scoped queries can
  // stay dormant until a user has actually signed in.
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);

  const [activeBandId, setActiveBandId] = useState<number>(1);
  // 只接收目前 active Band 的 realtime invalidation，避免跨 Band 廣播造成無效 refetch。
  useRealtimeSync(activeBandId);
  const localSessionQuery = trpc.auth.localSession.useQuery(undefined, {
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  // 登入頁每次都要求重新選擇 Band，避免沿用上一個 session 的成員清單。
  // 專屬網址仍會在下方 effect 中按 URL 明確選取對應 Band。
  const [loginBandId, setLoginBandId] = useState<number>(0);
  const [loginBandSelected, setLoginBandSelected] = useState(false);
  const loginBandsQuery = trpc.workspaces.loginList.useQuery(undefined, {
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const localSessionBandId = localSessionQuery.data?.bandId;
  const bandScopedQueriesReady = !currentUser ||
    currentUser.role === "admin" ||
    (localSessionQuery.isSuccess && localSessionBandId === activeBandId);
  useEffect(() => {
    if (!currentUser || !localSessionBandId || localSessionBandId === activeBandId) return;
    setActiveBandId(localSessionBandId);
    setLoginBandId(localSessionBandId);
    sessionStorage.setItem("bandActiveBandId", String(localSessionBandId));
  }, [currentUser, localSessionBandId, activeBandId]);
  const [showBandManagement, setShowBandManagement] = useState(false);
  const [selectedManagementBandId, setSelectedManagementBandId] = useState<number | null>(null);
  const [selectedLocalViceChairMemberId, setSelectedLocalViceChairMemberId] = useState<number | null>(null);
  const closeNavigationOverlays = () => {
    setShowMobileMore(false);
    setShowBandManagement(false);
  };
  const handleMobileViewChange = (view: "calendar" | "list" | "members") => {
    closeNavigationOverlays();
    setCurrentView(view);
  };
  useEffect(() => {
    if (!showBandManagement) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowBandManagement(false);
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [showBandManagement]);
  const workspacesQuery = trpc.workspaces.list.useQuery(undefined, {
    enabled: Boolean(currentUser),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const myPermissionsQuery = trpc.workspaces.myPermissions.useQuery(
    { bandId: activeBandId },
    {
      enabled: Boolean(currentUser) && bandScopedQueriesReady,
      refetchInterval: 15000,
      refetchIntervalInBackground: false,
      staleTime: 0,
      refetchOnWindowFocus: true,
      refetchOnMount: true,
    },
  );
  const permissionsQuery = trpc.workspaces.permissions.useQuery(
    { bandId: activeBandId },
    {
      enabled: currentUser?.role === "admin" && bandScopedQueriesReady,
      refetchInterval: 15000,
      refetchIntervalInBackground: false,
      staleTime: 0,
      refetchOnWindowFocus: true,
      refetchOnMount: true,
    },
  );
  const bandManagementQuery = trpc.workspaces.manageList.useQuery(undefined, {
    enabled: false,
    staleTime: 0,
  });
  const managementMembershipBandId = selectedManagementBandId ?? activeBandId;
  const memberDirectoryQuery = trpc.workspaces.memberDirectory.useQuery(undefined, {
    enabled: selectedManagementBandId !== null,
    staleTime: 0,
  });
  const managementBand = bandManagementQuery.data?.find(workspace => workspace.id === managementMembershipBandId);
  const localViceChairCandidates = (memberDirectoryQuery.data ?? []).filter(member => member.bandId === managementMembershipBandId);
  // tRPC queries
  // ref  // refetchInterval 降至 30 秒，依賴 Socket.IO 即時推送來更新資料
  // staleTime 30s 避免重新窗口焦點時不必要的重新載入
  const systemDataQuery = trpc.band.getSystemData.useQuery(
    currentUser ? { bandId: activeBandId } : undefined,
    {
    enabled: Boolean(currentUser) && bandScopedQueriesReady,
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: true,
    },
  );
  const membersQuery = trpc.band.getMembers.useQuery({ bandId: activeBandId }, {
    enabled: Boolean(currentUser) && bandScopedQueriesReady,
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: true,
  });
  const eventsQuery = trpc.band.getEvents.useQuery({ bandId: activeBandId }, {
    enabled: Boolean(currentUser) && bandScopedQueriesReady,
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: true,
  });
  const holidaysQuery = trpc.band.getHolidays.useQuery({ bandId: activeBandId }, {
    enabled: Boolean(currentUser) && bandScopedQueriesReady,
    refetchInterval: 60000,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnMount: true,
  });

  const utils = trpc.useUtils();
  const switchWorkspaceMutation = trpc.workspaces.switch.useMutation();
  const setPermissionMutation = trpc.workspaces.setPermission.useMutation({
    onMutate: async input => {
      await utils.workspaces.permissions.cancel({ bandId: input.bandId });
      const previousPermissions = utils.workspaces.permissions.getData({ bandId: input.bandId });
      utils.workspaces.permissions.setData({ bandId: input.bandId }, oldPermissions => {
        return oldPermissions?.map(permission =>
          permission.key === input.permissionKey
            ? { ...permission, [input.role === "vice_admin" ? "viceAdmin" : "member"]: input.enabled }
            : permission,
        );
      });
      setPermissionPendingKey(previous => {
        const next = new Set(previous);
        next.add(`${input.role}:${input.permissionKey}`);
        return next;
      });
      return { previousPermissions };
    },
    onSuccess: (_data, input) => {
      showToast(`${input.role === "vice_admin" ? "副主席" : "成員"}權限已更新`, "success");
    },
    onError: (_error, input, context) => {
      utils.workspaces.permissions.setData({ bandId: input.bandId }, context?.previousPermissions);
      showToast("權限更新失敗，已還原設定", "error");
    },
    onSettled: (_data, _error, input) => {
      setPermissionPendingKey(previous => {
        const next = new Set(previous);
        next.delete(`${input.role}:${input.permissionKey}`);
        return next;
      });
      void utils.workspaces.permissions.invalidate({ bandId: input.bandId });
      void utils.workspaces.myPermissions.invalidate({ bandId: input.bandId });
    },
  });
  const createWorkspaceMutation = trpc.workspaces.create.useMutation({
    onMutate: async input => {
      await Promise.all([utils.workspaces.list.cancel(), utils.workspaces.manageList.cancel()]);
      const previousList = utils.workspaces.list.getData();
      const previousManageList = utils.workspaces.manageList.getData();
      const optimistic = { ...input, id: optimisticMemberIdRef.current--, slug: `band-pending-${Date.now()}`, logoUrl: input.logoUrl ?? null, primaryColor: input.primaryColor ?? "#D4A017", viceAdminMemberId: null, isActive: 1, role: "owner" as const, membershipStatus: "active" as const };
      utils.workspaces.list.setData(undefined, old => old ? [...old, optimistic] : [optimistic]);
      utils.workspaces.manageList.setData(undefined, old => old ? [...old, optimistic] : [optimistic]);
      return { previousList, previousManageList };
    },
    onError: (_error, _input, context) => {
      utils.workspaces.list.setData(undefined, context?.previousList);
      utils.workspaces.manageList.setData(undefined, context?.previousManageList);
    },
    onSettled: () => {
      void utils.workspaces.list.invalidate();
      void utils.workspaces.manageList.invalidate();
    },
  });
  const renameWorkspaceMutation = trpc.workspaces.rename.useMutation({
    onMutate: async input => {
      await Promise.all([utils.workspaces.list.cancel(), utils.workspaces.manageList.cancel()]);
      const previousList = utils.workspaces.list.getData();
      const previousManageList = utils.workspaces.manageList.getData();
      const update = <T extends { id: number; name: string; slug: string; logoUrl?: string | null }>(old: T[] | undefined) => old?.map(item => item.id === input.bandId ? { ...item, name: input.name, slug: input.slug, ...(input.logoDataUrl !== undefined ? { logoUrl: input.logoDataUrl } : {}) } : item);
      utils.workspaces.list.setData(undefined, old => update(old));
      utils.workspaces.manageList.setData(undefined, old => update(old));
      return { previousList, previousManageList };
    },
    onError: (_error, _input, context) => {
      utils.workspaces.list.setData(undefined, context?.previousList);
      utils.workspaces.manageList.setData(undefined, context?.previousManageList);
    },
    onSettled: () => {
      void utils.workspaces.list.invalidate();
      void utils.workspaces.manageList.invalidate();
    },
  });
  const setWorkspaceActiveMutation = trpc.workspaces.setActive.useMutation({
    onMutate: async input => {
      await Promise.all([utils.workspaces.list.cancel(), utils.workspaces.manageList.cancel()]);
      const previousList = utils.workspaces.list.getData();
      const previousManageList = utils.workspaces.manageList.getData();
      const update = <T extends { id: number; isActive: number }>(old: T[] | undefined) => old?.map(item => item.id === input.bandId ? { ...item, isActive: input.isActive ? 1 : 0 } : item);
      utils.workspaces.list.setData(undefined, old => update(old));
      utils.workspaces.manageList.setData(undefined, old => update(old));
      return { previousList, previousManageList };
    },
    onError: (_error, _input, context) => {
      utils.workspaces.list.setData(undefined, context?.previousList);
      utils.workspaces.manageList.setData(undefined, context?.previousManageList);
    },
    onSettled: () => {
      void utils.workspaces.list.invalidate();
      void utils.workspaces.manageList.invalidate();
    },
  });
  const deleteWorkspaceMutation = trpc.workspaces.delete.useMutation({
    onMutate: async input => {
      await Promise.all([utils.workspaces.list.cancel(), utils.workspaces.manageList.cancel()]);
      const previousList = utils.workspaces.list.getData();
      const previousManageList = utils.workspaces.manageList.getData();
      utils.workspaces.list.setData(undefined, old => old?.filter(item => item.id !== input.bandId));
      utils.workspaces.manageList.setData(undefined, old => old?.filter(item => item.id !== input.bandId));
      return { previousList, previousManageList };
    },
    onError: (_error, _input, context) => {
      utils.workspaces.list.setData(undefined, context?.previousList);
      utils.workspaces.manageList.setData(undefined, context?.previousManageList);
    },
    onSettled: () => {
      void utils.workspaces.list.invalidate();
      void utils.workspaces.manageList.invalidate();
    },
  });
  const moveMemberMutation = trpc.workspaces.moveMember.useMutation({
    onMutate: async input => {
      await utils.workspaces.memberDirectory.cancel();
      const previousDirectory = utils.workspaces.memberDirectory.getData();
      const targetBand = workspacesQuery.data?.find(workspace => workspace.id === input.targetBandId);
      utils.workspaces.memberDirectory.setData(undefined, old => old?.map(member => member.id === input.memberId ? { ...member, bandId: input.targetBandId, bandName: targetBand?.name ?? member.bandName } : member));
      return { previousDirectory };
    },
    onError: (_error, _input, context) => {
      utils.workspaces.memberDirectory.setData(undefined, context?.previousDirectory);
    },
    onSettled: () => {
      void utils.workspaces.memberDirectory.invalidate();
      void utils.workspaces.list.invalidate();
    },
  });
  const setMembershipMutation = trpc.workspaces.setMembership.useMutation({
    onMutate: async input => {
      await utils.workspaces.memberships.cancel({ bandId: input.bandId });
      const previousMemberships = utils.workspaces.memberships.getData({ bandId: input.bandId });
      utils.workspaces.memberships.setData({ bandId: input.bandId }, old =>
        old?.map(membership =>
          input.role === "admin" && input.status === "active" && membership.role === "admin"
            ? { ...membership, role: "member" as const }
            : membership.userId === input.userId
              ? { ...membership, role: input.role, status: input.status }
              : membership,
        ),
      );
      return { previousMemberships };
    },
    onError: (error, input, context) => {
      utils.workspaces.memberships.setData({ bandId: input.bandId }, context?.previousMemberships);
      showToast(error.message || "更新副主席失敗，已還原畫面", "error");
    },
    onSettled: (_data, _error, input) => {
      void utils.workspaces.memberships.invalidate({ bandId: input.bandId });
      void utils.workspaces.list.invalidate();
    },
  });
  const setLocalViceChairMutation = trpc.workspaces.setLocalViceChair.useMutation({
    onMutate: async input => {
      await utils.workspaces.manageList.cancel();
      const previousList = utils.workspaces.manageList.getData();
      utils.workspaces.manageList.setData(undefined, old => old?.map(workspace =>
        workspace.id === input.bandId ? { ...workspace, viceAdminMemberId: input.memberId } : workspace,
      ));
      return { previousList };
    },
    onError: (error, _input, context) => {
      utils.workspaces.manageList.setData(undefined, context?.previousList);
      showToast(error.message || "設定副主席失敗，已還原畫面", "error");
    },
    onSuccess: (_data, input) => {
      setSelectedLocalViceChairMemberId(input.memberId);
      showToast(input.memberId ? "已設定此 Band 的副主席" : "已解除此 Band 的副主席", "success");
    },
    onSettled: (_data, _error, input) => {
      void utils.workspaces.manageList.invalidate();
      void utils.band.getSystemData.invalidate({ bandId: input.bandId });
    },
  });
  const optimisticEventIdRef = useRef(-1);
  const optimisticMemberIdRef = useRef(-1);
  const optimisticHolidayIdRef = useRef(-1);
  const attendanceOptimisticRef = useRef(new Map<string, AttendanceStatus | undefined>());
  const attendanceVersionRef = useRef(new Map<string, number>());
  const eventSubmissionInFlightRef = useRef(false);
  const deleteMemberInFlightRef = useRef(new Set<number>());
  const deleteEventInFlightRef = useRef(new Set<number>());
  const workspacePendingRef = useRef(new Set<string>());

  // tRPC mutations. List/toggle mutations update the React Query cache before
  // the request leaves the browser, then reconcile or roll back in the background.
  const initSystemMutation = trpc.band.initSystem.useMutation();
  const updatePasswordMutation = trpc.band.updateSystemPassword.useMutation();
  const registerMemberMutation = trpc.band.registerMember.useMutation({
    onError: error => showToast(error.message || "註冊失敗，請稍後再試", "error"),
  });
  const addMemberMutation = trpc.band.addMember.useMutation({
    onMutate: async input => {
      await utils.band.getMembers.cancel();
      const previousMembers = utils.band.getMembers.getData();
      const optimisticMember = {
        id: optimisticMemberIdRef.current--,
        name: input.name,
        instrument: input.instrument ?? null,
        color: input.color ?? "blue",
        avatarUrl: input.avatarDataUrl ?? null,
        hasPassword: Boolean(input.password),
      };
      utils.band.getMembers.setData(undefined, oldMembers =>
        oldMembers ? [...oldMembers, optimisticMember] : [optimisticMember]
      );
      return { optimisticMemberId: optimisticMember.id };
    },
    onError: (error, _input, context) => {
      if (context?.optimisticMemberId !== undefined) {
        utils.band.getMembers.setData(undefined, oldMembers =>
          oldMembers?.filter(member => member.id !== context.optimisticMemberId)
        );
      }
      showToast(`${error.message || "新增成員失敗"}；畫面已還原`, "error");
    },
    onSettled: () => {
      void utils.band.getMembers.invalidate();
    },
  });
  const updateMemberMutation = trpc.band.updateMember.useMutation({
    onMutate: async input => {
      await utils.band.getMembers.cancel();
      const previousMembers = utils.band.getMembers.getData();
      const previousMember = previousMembers?.find(member => member.id === input.id);
      utils.band.getMembers.setData(undefined, oldMembers =>
        oldMembers?.map(member =>
          member.id === input.id
            ? {
                ...member,
                name: input.name !== undefined ? input.name : member.name,
                instrument:
                  input.instrument !== undefined
                    ? input.instrument
                    : member.instrument,
                color: input.color !== undefined ? input.color : member.color,
                avatarUrl:
                  input.avatarDataUrl !== undefined
                    ? input.avatarDataUrl
                    : member.avatarUrl,
                hasPassword:
                  input.password !== undefined
                    ? Boolean(input.password)
                    : member.hasPassword,
              }
            : member
        )
      );
      return { previousMember };
    },
    onError: (error, _input, context) => {
      if (context?.previousMember !== undefined) {
        utils.band.getMembers.setData(undefined, oldMembers =>
          oldMembers?.map(member =>
            member.id === context.previousMember?.id
              ? context.previousMember
              : member
          )
        );
      }
      showToast(`${error.message || "更新成員失敗"}；畫面已還原`, "error");
    },
    onSettled: () => {
      void utils.band.getMembers.invalidate();
    },
  });
  const deleteMemberMutation = trpc.band.deleteMember.useMutation({
    onMutate: async ({ id }) => {
      await utils.band.getMembers.cancel();
      const previousMembers = utils.band.getMembers.getData();
      const deletedMember = previousMembers?.find(member => member.id === id);
      utils.band.getMembers.setData(undefined, oldMembers =>
        oldMembers?.filter(member => member.id !== id)
      );
      return { deletedMember };
    },
    onError: (_error, _input, context) => {
      if (context?.deletedMember !== undefined) {
        utils.band.getMembers.setData(undefined, oldMembers => {
          if (!oldMembers) return [context.deletedMember!];
          if (oldMembers.some(member => member.id === context.deletedMember?.id)) {
            return oldMembers;
          }
          return [...oldMembers, context.deletedMember!];
        });
      }
      showToast("刪除成員失敗，已還原畫面", "error");
    },
    onSettled: () => {
      void utils.band.getMembers.invalidate();
    },
  });
  const bulkDeleteMembersMutation = trpc.band.bulkDeleteMembers.useMutation({
    onMutate: async ({ ids, bandId }) => {
      const targetBandId = bandId ?? activeBandId;
      await utils.band.getMembers.cancel({ bandId: targetBandId });
      const previousMembers = utils.band.getMembers.getData({ bandId: targetBandId });
      const idSet = new Set(ids);
      utils.band.getMembers.setData({ bandId: targetBandId }, oldMembers => oldMembers?.filter(member => !idSet.has(member.id)));
      return { previousMembers, targetBandId };
    },
    onError: (error, _input, context) => {
      if (context) utils.band.getMembers.setData({ bandId: context.targetBandId }, context.previousMembers);
      showToast(error.message || "批量停用失敗，已還原畫面", "error");
    },
    onSuccess: data => showToast(`已停用 ${data.count} 位會員`, "success"),
    onSettled: (_data, _error, input) => {
      setSelectedMemberIds(new Set());
      void utils.band.getMembers.invalidate({ bandId: input.bandId ?? activeBandId });
      void deletedMembersQuery.refetch();
    },
  });
  const addEventMutation = trpc.band.addEvent.useMutation({
    onMutate: async input => {
      await utils.band.getEvents.cancel();
      const previousEvents = utils.band.getEvents.getData();
      const optimisticEvent = {
        id: optimisticEventIdRef.current--,
        bandId: activeBandId,
        title: input.title,
        date: input.date,
        startTime: input.startTime ?? null,
        endTime: input.endTime ?? null,
        timeSlot: input.timeSlot ?? null,
        location: input.location,
        type: input.type,
        notes: input.notes ?? "",
        attendance: {},
        isCompleted: input.isCompleted ?? 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      utils.band.getEvents.setData(undefined, oldEvents =>
        oldEvents ? [...oldEvents, optimisticEvent] : [optimisticEvent]
      );
      return { optimisticEventId: optimisticEvent.id };
    },
    onError: (_error, _input, context) => {
      if (context?.optimisticEventId !== undefined) {
        utils.band.getEvents.setData(undefined, oldEvents =>
          oldEvents?.filter(event => event.id !== context.optimisticEventId)
        );
      }
      // The aggregate handler below reports the final result without blocking the modal.
    },
    onSettled: () => {
      void utils.band.getEvents.invalidate();
    },
  });
  const updateEventMutation = trpc.band.updateEvent.useMutation({
    onMutate: async input => {
      await utils.band.getEvents.cancel();
      const previousEvents = utils.band.getEvents.getData();
      const previousEvent = previousEvents?.find(event => event.id === input.id);
      utils.band.getEvents.setData(undefined, oldEvents =>
        oldEvents?.map(event =>
          event.id === input.id
            ? {
                ...event,
                ...input,
                startTime:
                  input.startTime !== undefined
                    ? input.startTime
                    : event.startTime,
                endTime:
                  input.endTime !== undefined ? input.endTime : event.endTime,
                timeSlot:
                  input.timeSlot !== undefined ? input.timeSlot : event.timeSlot,
                notes: input.notes !== undefined ? input.notes : event.notes,
              }
            : event
        )
      );
      return { previousEvent };
    },
    onSuccess: () => {
      setCurrentView("calendar");
    },
    onError: (_error, _input, context) => {
      if (context?.previousEvent !== undefined) {
        utils.band.getEvents.setData(undefined, oldEvents =>
          oldEvents?.map(event =>
            event.id === context.previousEvent?.id
              ? context.previousEvent
              : event
          )
        );
      }
      showToast("更新活動失敗，已還原畫面", "error");
    },
    onSettled: () => {
      void utils.band.getEvents.invalidate();
    },
  });
  const deleteEventMutation = trpc.band.deleteEvent.useMutation({
    onMutate: async ({ id }) => {
      await utils.band.getEvents.cancel();
      const previousEvents = utils.band.getEvents.getData();
      const deletedEvent = previousEvents?.find(event => event.id === id);
      utils.band.getEvents.setData(undefined, oldEvents =>
        oldEvents?.filter(event => event.id !== id)
      );
      return { deletedEvent };
    },
    onError: (_error, _input, context) => {
      if (context?.deletedEvent !== undefined) {
        utils.band.getEvents.setData(undefined, oldEvents => {
          if (!oldEvents) return [context.deletedEvent!];
          if (oldEvents.some(event => event.id === context.deletedEvent?.id)) {
            return oldEvents;
          }
          return [...oldEvents, context.deletedEvent!];
        });
      }
      showToast("刪除活動失敗，已還原畫面", "error");
    },
    onSettled: () => {
      void utils.band.getEvents.invalidate();
    },
  });
  const setAttendanceMutation = trpc.band.setAttendance.useMutation({
    onMutate: input => {
      // 不要等待 query cancel 才更新畫面；按鈕狀態必須在點擊後立即反映。
      // cancel 只作背景競態保護，不能阻塞 optimistic update。
      const eventsQueryInput = { bandId: activeBandId };
      void utils.band.getEvents.cancel(eventsQueryInput);
      const previousEvents = utils.band.getEvents.getData(eventsQueryInput);
      const requestKey = `${input.eventId}:${input.memberId}`;
      const version = (attendanceVersionRef.current.get(requestKey) ?? 0) + 1;
      attendanceVersionRef.current.set(requestKey, version);
      attendanceOptimisticRef.current.set(requestKey, input.status);
      const previousStatus = previousEvents
        ?.find(event => event.id === input.eventId)
        ?.attendance[String(input.memberId)];
      utils.band.getEvents.setData(eventsQueryInput, oldEvents =>
        oldEvents?.map(event =>
          event.id === input.eventId
            ? {
                ...event,
                attendance:
                  input.status === "clear"
                    ? Object.fromEntries(
                        Object.entries(event.attendance).filter(
                          ([memberId]) => memberId !== String(input.memberId),
                        ),
                      )
                    : {
                        ...event.attendance,
                        [String(input.memberId)]: input.status,
                      },
              }
            : event
        )
      );
      return { previousStatus, requestKey, version };
    },
    onError: (error, input, context) => {
      if (!context || attendanceVersionRef.current.get(context.requestKey) !== context.version) return;
      utils.band.getEvents.setData({ bandId: activeBandId }, oldEvents =>
        oldEvents?.map(event => {
          if (event.id !== input.eventId) return event;
          const attendance = { ...event.attendance };
          if (context?.previousStatus === undefined) {
            delete attendance[String(input.memberId)];
          } else {
            attendance[String(input.memberId)] = context.previousStatus;
          }
          return { ...event, attendance };
        })
      );
      attendanceOptimisticRef.current.delete(context.requestKey);
      showToast(error.message || "更新出席狀態失敗，已還原畫面", "error");
    },
    onSettled: (_data, _error, _input, context) => {
      if (context && attendanceVersionRef.current.get(context.requestKey) !== context.version) return;
      if (context && !_error) attendanceOptimisticRef.current.delete(context.requestKey);
      void utils.band.getEvents.invalidate({ bandId: activeBandId });
    },
  });
  const addHolidayMutation = trpc.band.addHoliday.useMutation({
    onMutate: async input => {
      await utils.band.getHolidays.cancel();
      const optimisticHoliday = {
        id: optimisticHolidayIdRef.current--,
        bandId: activeBandId,
        date: input.date,
        name: input.name,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const didInsert = !utils.band.getHolidays
        .getData()
        ?.some(holiday => holiday.date === input.date);
      utils.band.getHolidays.setData(undefined, oldHolidays =>
        oldHolidays
          ? didInsert
            ? [...oldHolidays, optimisticHoliday]
            : oldHolidays
          : [optimisticHoliday]
      );
      return { optimisticHolidayId: didInsert ? optimisticHoliday.id : undefined };
    },
    onError: (_error, _input, context) => {
      if (context?.optimisticHolidayId !== undefined) {
        utils.band.getHolidays.setData(undefined, oldHolidays =>
          oldHolidays?.filter(
            holiday => holiday.id !== context.optimisticHolidayId
          )
        );
      }
      showToast("新增假期失敗，已還原畫面", "error");
    },
    onSettled: () => {
      void utils.band.getHolidays.invalidate();
    },
  });
  const verifyAdminPasswordMutation =
    trpc.band.verifyAdminPassword.useMutation();
  const verifyMemberPasswordMutation =
    trpc.band.verifyMemberPassword.useMutation();
  const logoutLocalSessionMutation = trpc.band.logoutLocalSession.useMutation();
  const sessionBootCleanupRef = useRef(false);
  useEffect(() => {
    if (sessionBootCleanupRef.current) return;
    sessionBootCleanupRef.current = true;
    sessionStorage.removeItem("bandCurrentUser");
    sessionStorage.removeItem("bandActiveBandId");
    clearLocalSessionToken();
    utils.auth.localSession.setData(undefined, null);
    void logoutLocalSessionMutation.mutateAsync().catch(() => {
      // The client-side state is already cleared; a missing cookie is harmless.
    });
  }, [logoutLocalSessionMutation, utils.auth.localSession]);
  const verifyViceAdminPasswordMutation =
    trpc.band.verifyViceAdminPassword.useMutation();
  const updateViceAdminPasswordMutation =
    trpc.band.updateViceAdminPassword.useMutation();

  const [currentDate, setCurrentDate] = useState(new Date());
  const calendarExportRef = useRef<HTMLDivElement>(null);
  const [isExportingCalendar, setIsExportingCalendar] = useState(false);
  const [currentView, setCurrentView] = useState<
    "calendar" | "list" | "members"
  >("calendar");
  const [memberSearch, setMemberSearch] = useState("");
  const [memberStatusFilter, setMemberStatusFilter] = useState<"all" | "needs-password">("all");
  const [memberPage, setMemberPage] = useState(1);
  const [memberPageSize, setMemberPageSize] = useState(12);
  const [selectedMemberIds, setSelectedMemberIds] = useState<Set<number>>(new Set());
  useEffect(() => {
    // Every view switch starts with navigation visible.
    setIsMobileNavVisible(true);
    mobileNavLastScrollYRef.current = window.scrollY;
  }, [currentView]);
  useEffect(() => {
    let frame = 0;
    const handleScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const scrollTop = window.scrollY;
        const lastScrollTop = mobileNavLastScrollYRef.current;
        const scrollHeight = document.documentElement.scrollHeight;
        const viewportHeight = window.innerHeight;
        const atTop = scrollTop <= 10;
        const atBottom = scrollTop + viewportHeight >= scrollHeight - 20;
        // Hide on the first meaningful downward movement; do not wait for a
        // particular page position. The small delta remains as anti-jitter.
        const movedDownEnough = scrollTop - lastScrollTop > 8;
        const movedUpEnough = lastScrollTop - scrollTop > 8;

        if (atTop || atBottom || movedUpEnough) {
          setIsMobileNavVisible(true);
        } else if (movedDownEnough) {
          setIsMobileNavVisible(false);
        }
        mobileNavLastScrollYRef.current = scrollTop;
      });
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);
  useEffect(() => {
    // Route, workspace, or view changes must not leave a floating layer over the new view.
    closeNavigationOverlays();
  }, [activeBandId, bandSlug, currentView]);
  const [currentListTab, setCurrentListTab] = useState<
    "incomplete" | "completed"
  >("incomplete");
  const [selectedEventId, setSelectedEventId] = useState<number | null>(null);
  const [selectedRegColor, setSelectedRegColor] = useState("blue");
  const [selectedRegAvatar, setSelectedRegAvatar] = useState<string | null>(null);
  const [isAvatarProcessing, setIsAvatarProcessing] = useState(false);

  // 月份/年份選擇器狀態
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const [showYearPicker, setShowYearPicker] = useState(false);

  // Modal states
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showEventModal, setShowEventModal] = useState(false);
  const [loginTab, setLoginTab] = useState<"member" | "admin" | "vice-admin">("member");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Toast
  const [toast, setToast] = useState<ToastState>({
    message: "",
    type: "info",
    visible: false,
  });
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Form states
  const [setupFirstName, setSetupFirstName] = useState("");
  const [setupFirstInstrument, setSetupFirstInstrument] = useState("");

  const [adminLoginPassword, setAdminLoginPassword] = useState("");
  const [viceAdminLoginPassword, setViceAdminLoginPassword] = useState("");

  // 成員登入密碼輸入（取代 window.prompt）
  const [memberLoginState, setMemberLoginState] = useState<{
    memberName: string;
    password: string;
  }>({ memberName: "", password: "" });

  const [memberPasswordVisible, setMemberPasswordVisible] = useState(false);

  // 重設密碼 modal（主管用）
  const [resetPasswordState, setResetPasswordState] = useState<{
    type: "member" | "admin" | "vice-admin";
    memberId?: number;
    memberName?: string;
    step: "current" | "new"; // admin/vice-admin 重設時需要先驗證現有密碼
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  } | null>(null);

  const [regName, setRegName] = useState("");
  const [regInstrument, setRegInstrument] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirm, setRegConfirm] = useState("");
  const [newBandName, setNewBandName] = useState("");
  const [renameBandName, setRenameBandName] = useState("");
  const [renameBandSlug, setRenameBandSlug] = useState("");
  const [renameBandLogoDataUrl, setRenameBandLogoDataUrl] = useState<string | null | undefined>(undefined);
  const [selectedBandMemberId, setSelectedBandMemberId] = useState<number | null>(null);
  const [memberTargetBandId, setMemberTargetBandId] = useState<number | null>(null);

  // Admin WhatsApp Number
  // Event form
  const [eventTitle, setEventTitle] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventType, setEventType] = useState<BandEvent["type"]>("rehearsal");
  const [eventLocation, setEventLocation] = useState("");
  const [eventNotes, setEventNotes] = useState("");
  const [startHour, setStartHour] = useState("");
  const [startMinute, setStartMinute] = useState("");
  const [startAmpm, setStartAmpm] = useState("pending"); // Default to pending
  const [endHour, setEndHour] = useState("");
  const [endMinute, setEndMinute] = useState("");
  const [endAmpm, setEndAmpm] = useState("pending"); // Default to pending
  const [dateHolidayWarning, setDateHolidayWarning] = useState("");
  const [eventModalMode, setEventModalMode] = useState<"add" | "edit" | "view">(
    "view"
  );

  // Repeat event states - custom date selection
  const [extraRepeatDates, setExtraRepeatDates] = useState<string[]>([]); // additional dates beyond the main date
  const [repeatEnabled, setRepeatEnabled] = useState(false);
  // Date picker for multi-select repeat dates
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [selectedRepeatDates, setSelectedRepeatDates] = useState<Set<string>>(new Set());
  const [datePickerMonth, setDatePickerMonth] = useState<number>(() => {
    const hkNow = new Date(new Date().getTime() + 8 * 60 * 60 * 1000);
    return hkNow.getUTCMonth();
  });
  const [datePickerYear, setDatePickerYear] = useState<number>(() => {
    const hkNow = new Date(new Date().getTime() + 8 * 60 * 60 * 1000);
    return hkNow.getUTCFullYear();
  });

  // List view
  // 使用香港時間 (UTC+8) 初始化年份和月份
  const [listYear, setListYear] = useState(() => {
    const hkNow = new Date(new Date().getTime() + 8 * 60 * 60 * 1000);
    return hkNow.getUTCFullYear();
  });
  const [listMonth, setListMonth] = useState<number>(() => {
    const hkNow = new Date(new Date().getTime() + 8 * 60 * 60 * 1000);
    return hkNow.getUTCMonth(); // 0-11, always a valid month
  });
  const [filterByDate, setFilterByDate] = useState<string | null>(null);
  const [selectedDates, setSelectedDates] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedEventIds, setSelectedEventIds] = useState<Set<number>>(
    new Set()
  );

  // WhatsApp notification states
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);
  const [showWhatsAppGuide, setShowWhatsAppGuide] = useState(false);
  const [showPushNotificationSettings, setShowPushNotificationSettings] =
    useState(false);
  const [showMobileMore, setShowMobileMore] = useState(false);
  const [showPermissionSettings, setShowPermissionSettings] = useState(false);
  const [savepointName, setSavepointName] = useState("");
  const [savepointNote, setSavepointNote] = useState("");
  const [permissionPendingKey, setPermissionPendingKey] = useState<Set<string>>(new Set());
  const [workspacePendingKeys, setWorkspacePendingKeys] = useState<Set<string>>(new Set());
  const [isMobileNavVisible, setIsMobileNavVisible] = useState(true);
  const mobileNavLastScrollYRef = useRef(0);
  const [autoEnableNotifications, setAutoEnableNotifications] = useState(false);
  const [whatsAppMessage, setWhatsAppMessage] = useState("");
  const [whatsAppMode, setWhatsAppMode] = useState<
    "personal" | "group" | "copy"
  >("personal");
  const [selectedMemberId, setSelectedMemberId] = useState<number | null>(null);
  const [personalPhoneNumber, setPersonalPhoneNumber] = useState("");
  const [whatsAppScene, setWhatsAppScene] = useState<"reminder" | "summary">(
    "summary"
  );

  const showToast = useCallback(
    (message: string, type: "success" | "error" | "info" = "info") => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToast({ message, type, visible: true });
      toastTimerRef.current = setTimeout(() => {
        setToast(prev => ({ ...prev, visible: false }));
      }, 3000);
    },
    []
  );

  const beginWorkspaceAction = useCallback((key: string) => {
    if (workspacePendingRef.current.has(key)) return false;
    workspacePendingRef.current.add(key);
    setWorkspacePendingKeys(previous => new Set(previous).add(key));
    return true;
  }, []);

  const endWorkspaceAction = useCallback((key: string) => {
    workspacePendingRef.current.delete(key);
    setWorkspacePendingKeys(previous => {
      const next = new Set(previous);
      next.delete(key);
      return next;
    });
  }, []);

  const hasPermission = useCallback((permissionKey: string) => {
    // Permission data is authoritative for non-admin users. Never render a
    // controlled feature while the query is missing or still loading.
    if (currentUser?.role === "admin") return true;
    return myPermissionsQuery.data?.[permissionKey as keyof typeof myPermissionsQuery.data] === true;
  }, [currentUser?.role, myPermissionsQuery.data]);

  const deletedMembersQuery = trpc.band.deletedMembers.useQuery(
    { bandId: activeBandId },
    {
      enabled: Boolean(currentUser) && bandScopedQueriesReady && hasPermission("members.delete"),
      refetchOnWindowFocus: true,
      staleTime: 0,
    },
  );
  const filteredMembers = useMemo(() => {
    const query = memberSearch.trim().toLocaleLowerCase();
    return (membersQuery.data ?? []).filter(member => {
      if (memberStatusFilter === "needs-password" && member.hasPassword !== false) return false;
      if (!query) return true;
      return `${member.name} ${member.instrument ?? ""}`.toLocaleLowerCase().includes(query);
    });
  }, [membersQuery.data, memberSearch, memberStatusFilter]);
  const memberTotalPages = Math.max(1, Math.ceil(filteredMembers.length / memberPageSize));
  const visibleMembers = filteredMembers.slice((memberPage - 1) * memberPageSize, memberPage * memberPageSize);
  const visibleMemberIds = visibleMembers.map(member => member.id);
  const allVisibleMembersSelected = visibleMemberIds.length > 0 && visibleMemberIds.every(id => selectedMemberIds.has(id));
  useEffect(() => {
    setMemberPage(1);
    setSelectedMemberIds(new Set());
  }, [activeBandId, memberSearch, memberStatusFilter, memberPageSize]);
  useEffect(() => {
    if (memberPage > memberTotalPages) setMemberPage(memberTotalPages);
    setSelectedMemberIds(previous => {
      const next = new Set([...previous].filter(id => (membersQuery.data ?? []).some(member => member.id === id)));
      return next.size === previous.size ? previous : next;
    });
  }, [memberPage, memberTotalPages, membersQuery.data]);
  const restoreMemberMutation = trpc.band.restoreMember.useMutation({
    onSuccess: async () => {
      await Promise.all([
        deletedMembersQuery.refetch(),
        utils.band.getMembers.invalidate({ bandId: activeBandId }),
      ]);
      showToast("會員已還原", "success");
    },
    onError: error => showToast(error.message || "還原會員失敗", "error"),
  });
  const permanentlyDeleteMemberMutation = trpc.band.permanentlyDeleteMember.useMutation({
    onSuccess: async () => {
      await deletedMembersQuery.refetch();
      showToast("會員已永久刪除", "success");
    },
    onError: error => showToast(error.message || "永久刪除失敗", "error"),
  });
  const savepointsQuery = trpc.workspaces.savepoints.useQuery(undefined, {
    enabled: currentUser?.role === "admin",
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
  const createSavepointMutation = trpc.workspaces.createSavepoint.useMutation({
    onSuccess: async () => {
      await savepointsQuery.refetch();
      showToast("Savepoint 已建立", "success");
    },
    onError: error => showToast(error.message || "建立 Savepoint 失敗", "error"),
  });
  const restoreSavepointMutation = trpc.workspaces.restoreSavepoint.useMutation({
    onSuccess: async result => {
      await Promise.all([savepointsQuery.refetch(), utils.invalidate()]);
      showToast(`資料已還原；緊急備份 #${result.emergencySavepointId ?? "—"} 已建立`, "success");
    },
    onError: error => showToast(error.message || "還原 Savepoint 失敗", "error"),
  });
  const exportDataMutation = trpc.workspaces.exportData.useMutation({
    onSuccess: result => {
      const blob = new Blob([result.content], { type: result.mimeType });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = result.filename;
      anchor.click();
      URL.revokeObjectURL(url);
      showToast("備份已下載到本地", "success");
    },
    onError: error => showToast(error.message || "匯出資料失敗", "error"),
  });

  const roleLabel = currentUser?.role === "admin"
    ? "主管"
    : currentUser?.role === "vice-admin"
      ? "副主席"
      : "成員";

  useEffect(() => {
    if (!currentUser) return;
    const refreshPermissions = () => {
      if (document.visibilityState === "visible") void myPermissionsQuery.refetch();
    };
    document.addEventListener("visibilitychange", refreshPermissions);
    window.addEventListener("focus", refreshPermissions);
    return () => {
      document.removeEventListener("visibilitychange", refreshPermissions);
      window.removeEventListener("focus", refreshPermissions);
    };
  }, [currentUser, myPermissionsQuery.refetch]);

  useEffect(() => {
    if (!currentUser || currentUser.role === "admin" || !myPermissionsQuery.data) return;
    const allowedViews: Array<typeof currentView> = [
      ...(hasPermission("calendar.view") ? ["calendar" as const] : []),
      ...(hasPermission("events.view") ? ["list" as const] : []),
      ...(hasPermission("members.view") ? ["members" as const] : []),
    ];
    if (!allowedViews.includes(currentView) && allowedViews.length > 0) {
      setCurrentView(allowedViews[0]);
      showToast("權限已變更，已返回可用頁面", "info");
    }
  }, [currentUser, currentView, hasPermission, myPermissionsQuery.data, showToast]);

  useEffect(() => {
    const available = workspacesQuery.data ?? [];
    if (available.length === 0) return;
    const routeBand = bandSlug
      ? available.find(workspace => workspace.slug === bandSlug)
      : undefined;
    if (routeBand && routeBand.id !== activeBandId) {
      // A Band short URL is a workspace boundary. Align the admin session
      // before rendering Band-scoped queries from the previous workspace.
      if (!workspacePendingRef.current.has(`switch:${routeBand.id}`)) {
        workspacePendingRef.current.add(`switch:${routeBand.id}`);
        switchWorkspaceMutation.mutate(
          { bandId: routeBand.id },
          {
            onSuccess: result => {
              if (result.sessionToken) setLocalSessionToken(result.sessionToken);
              setActiveBandId(routeBand.id);
              sessionStorage.setItem("bandActiveBandId", String(routeBand.id));
              setSelectedEventId(null);
              setSelectedDates(new Set());
              setSelectedEventIds(new Set());
              setFilterByDate(null);
              setCurrentView("calendar");
              void Promise.all([
                utils.band.getSystemData.invalidate({ bandId: activeBandId }),
                utils.band.getSystemData.invalidate({ bandId: routeBand.id }),
                utils.band.getMembers.invalidate({ bandId: activeBandId }),
                utils.band.getMembers.invalidate({ bandId: routeBand.id }),
                utils.band.getEvents.invalidate({ bandId: activeBandId }),
                utils.band.getEvents.invalidate({ bandId: routeBand.id }),
                utils.band.getHolidays.invalidate({ bandId: activeBandId }),
                utils.band.getHolidays.invalidate({ bandId: routeBand.id }),
                utils.band.getUnreadNotifications.invalidate({ bandId: activeBandId }),
                utils.band.getUnreadNotifications.invalidate({ bandId: routeBand.id }),
              ]);
            },
            onSettled: () => endWorkspaceAction(`switch:${routeBand.id}`),
          },
        );
      }
      return;
    }
    if (!available.some(workspace => workspace.id === activeBandId)) {
      const firstBandId = available[0].id;
      setActiveBandId(firstBandId);
      sessionStorage.setItem("bandActiveBandId", String(firstBandId));
    }
  }, [activeBandId, bandSlug, endWorkspaceAction, workspacesQuery.data]);

  useEffect(() => {
    const available = loginBandsQuery.data ?? [];
    const routeBand = bandSlug
      ? available.find(band => band.slug === bandSlug)
      : undefined;
    if (routeBand && routeBand.id !== loginBandId) {
      setLoginBandId(routeBand.id);
      setLoginBandSelected(true);
      setMemberLoginState({ memberName: "", password: "" });
      setMemberPasswordVisible(false);
      return;
    }
    if (available.length > 0 && loginBandId > 0 && !available.some(band => band.id === loginBandId)) {
      setLoginBandId(available[0].id);
      setLoginBandSelected(false);
    }
  }, [bandSlug, loginBandId, loginBandSelected, loginBandsQuery.data]);

  const handleLoginBandChange = (bandId: number) => {
    if (!Number.isInteger(bandId) || bandId <= 0) {
      setLoginBandId(0);
      setLoginBandSelected(false);
      setMemberLoginState({ memberName: "", password: "" });
      setMemberPasswordVisible(false);
      return;
    }
    if (bandId === loginBandId && loginBandSelected) return;
    const previousBandId = loginBandId;
    setLoginBandId(bandId);
    setLoginBandSelected(true);
    setMemberLoginState({ memberName: "", password: "" });
    setMemberPasswordVisible(false);
    if (previousBandId > 0 && previousBandId !== bandId) {
      void utils.band.getLoginMembers.invalidate({ bandId: previousBandId });
    }
    sessionStorage.setItem("bandActiveBandId", String(bandId));
  };

  const handleWorkspaceChange = (bandId: number) => {
    const actionKey = `switch:${bandId}`;
    if (bandId === activeBandId || !beginWorkspaceAction(actionKey)) return;
    const previousBandId = activeBandId;
    const previousLocalSession = utils.auth.localSession.getData();

    // 先同步本地狀態，令主管撳選項後立即切換畫面；同時更新
    // localSession cache，避免同步 effect 將 optimistic activeBandId 改回舊 Band。
    setActiveBandId(bandId);
    sessionStorage.setItem("bandActiveBandId", String(bandId));
    setSelectedEventId(null);
    setSelectedDates(new Set());
    setSelectedEventIds(new Set());
    setFilterByDate(null);
    setCurrentView("calendar");
    utils.auth.localSession.setData(undefined, current =>
      current ? { ...current, bandId } : current,
    );

    switchWorkspaceMutation.mutate(
      { bandId },
      {
        onSuccess: result => {
          if (result.sessionToken) setLocalSessionToken(result.sessionToken);
          // Cookie 已由後端更新；保留 optimistic cache，避免舊 session
          // 查詢結果在重新驗證前短暫把畫面切回來源 Band。
          utils.auth.localSession.setData(undefined, current =>
            current ? { ...current, bandId } : current,
          );
          void Promise.all([
            utils.band.getSystemData.invalidate({ bandId: previousBandId }),
            utils.band.getSystemData.invalidate({ bandId }),
            utils.band.getMembers.invalidate({ bandId: previousBandId }),
            utils.band.getMembers.invalidate({ bandId }),
            utils.band.getEvents.invalidate({ bandId: previousBandId }),
            utils.band.getEvents.invalidate({ bandId }),
            utils.band.getHolidays.invalidate({ bandId: previousBandId }),
            utils.band.getHolidays.invalidate({ bandId }),
            utils.band.getUnreadNotifications.invalidate({ bandId: previousBandId }),
            utils.band.getUnreadNotifications.invalidate({ bandId }),
          ]);
          showToast("已切換工作區", "success");
        },
        onError: error => {
          setActiveBandId(previousBandId);
          sessionStorage.setItem("bandActiveBandId", String(previousBandId));
          utils.auth.localSession.setData(undefined, previousLocalSession);
          showToast(error.message || "切換工作區失敗", "error");
        },
        onSettled: () => endWorkspaceAction(actionKey),
      },
    );
  };

  const handleOpenBandManagement = () => {
    setSelectedManagementBandId(activeBandId);
    setMemberTargetBandId(null);
    const activeWorkspace = workspacesQuery.data?.find(workspace => workspace.id === activeBandId);
    setRenameBandName(activeWorkspace?.name ?? "");
    setRenameBandSlug(activeWorkspace?.slug ?? "");
    setRenameBandLogoDataUrl(undefined);
    setShowBandManagement(true);
    void bandManagementQuery.refetch();
  };

  const handleCreateWorkspace = (event: React.FormEvent) => {
    event.preventDefault();
    if (!beginWorkspaceAction("create")) return;
    const name = newBandName.trim();
    if (!name) {
      endWorkspaceAction("create");
      showToast("請輸入 Band 名稱", "error");
      return;
    }
    createWorkspaceMutation.mutate(
      { name, logoUrl: null, primaryColor: "#D4A017" },
      {
        onSuccess: created => {
          setNewBandName("");
          const createdBandId = created?.id ?? activeBandId;
          setSelectedManagementBandId(createdBandId);
          setMemberTargetBandId(createdBandId);
          setRenameBandName(created?.name ?? name);
          setRenameBandSlug(created?.slug ?? "");
          showToast("Band 已建立", "success");
        },
        onError: error => showToast(error.message || "建立 Band 失敗", "error"),
        onSettled: () => endWorkspaceAction("create"),
      },
    );
  };

  const handleRenameWorkspace = (event: React.FormEvent) => {
    event.preventDefault();
    const actionKey = `rename:${selectedManagementBandId ?? "none"}`;
    if (!beginWorkspaceAction(actionKey)) return;
    const slug = renameBandSlug.trim();
    if (!selectedManagementBandId || !renameBandName.trim() || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      endWorkspaceAction(actionKey);
      showToast("網址代號只可使用小寫英文字母、數字及連字號", "error");
      return;
    }
    renameWorkspaceMutation.mutate(
      { bandId: selectedManagementBandId, name: renameBandName.trim(), slug, logoDataUrl: renameBandLogoDataUrl },
      {
        onSuccess: () => {
          setShowBandManagement(false);
          showToast("Band 名稱、網址代號及 Logo 已更新", "success");
        },
        onError: error => showToast(error.message || "更新 Band 設定失敗", "error"),
        onSettled: () => endWorkspaceAction(actionKey),
      },
    );
  };

  const handleBandLogoFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      showToast("Logo 只接受 PNG、JPG、WEBP 或 GIF 圖片", "error");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast("Logo 圖片不可大於 5MB", "error");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setRenameBandLogoDataUrl(reader.result);
    };
    reader.onerror = () => showToast("讀取 Logo 圖片失敗，請重新選擇", "error");
    reader.readAsDataURL(file);
  };

  const handleToggleWorkspace = (bandId: number, isActive: boolean) => {
    const actionKey = `active:${bandId}`;
    if (!beginWorkspaceAction(actionKey)) return;
    setWorkspaceActiveMutation.mutate(
      { bandId, isActive },
      {
        onSuccess: () => {
          showToast(isActive ? "Band 已啟用" : "Band 已停用", "success");
        },
        onError: error => showToast(error.message || "更新 Band 狀態失敗", "error"),
        onSettled: () => endWorkspaceAction(actionKey),
      },
    );
  };

  const handleDeleteWorkspace = (bandId: number, bandName: string) => {
    if (bandId === 1) {
      showToast("不能刪除預設 Band", "error");
      return;
    }
    if (!window.confirm(`確定要永久刪除「${bandName}」？刪除後只會移除 Band 及會員關聯，不能復原。`)) return;
    const actionKey = `delete:${bandId}`;
    if (!beginWorkspaceAction(actionKey)) return;
    deleteWorkspaceMutation.mutate(
      { bandId },
      {
        onSuccess: () => {
          if (selectedManagementBandId === bandId) {
            setSelectedManagementBandId(activeBandId === bandId ? 1 : activeBandId);
          }
          showToast("Band 已刪除", "success");
        },
        onError: error => showToast(error.message || "刪除 Band 失敗", "error"),
        onSettled: () => endWorkspaceAction(actionKey),
      },
    );
  };

  const handleMoveMember = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedBandMemberId || !memberTargetBandId) {
      showToast("請選擇會員及目標 Band", "error");
      return;
    }
    const actionKey = `move:${selectedBandMemberId}`;
    if (!beginWorkspaceAction(actionKey)) return;
    moveMemberMutation.mutate(
      { memberId: selectedBandMemberId, targetBandId: memberTargetBandId },
      {
        onSuccess: result => {
          // 轉隊會同時改變來源及目標 Band；不要只依賴 Socket.IO，
          // 直接失效兩邊的 query，確保目前畫面及下一次切換 Band 都取得最新清單。
          const affectedBandIds = new Set([result.sourceBandId, result.targetBandId]);
          affectedBandIds.forEach(bandId => {
            void utils.band.getMembers.invalidate({ bandId });
            void utils.band.getLoginMembers.invalidate({ bandId });
          });
          setSelectedBandMemberId(null);
          setMemberTargetBandId(null);
          setShowBandManagement(false);
          showToast("會員所屬 Band 已更新", "success");
        },
        onError: error => showToast(error.message || "更新會員 Band 失敗", "error"),
        onSettled: () => endWorkspaceAction(actionKey),
      },
    );
  };

  const prefetchViewData = useCallback(
    (view: "calendar" | "list" | "members") => {
      if (view === "calendar" || view === "list") {
        void utils.band.getEvents.prefetch(undefined, { staleTime: 30_000 });
      }
      if (view === "members") {
        void utils.band.getMembers.prefetch(undefined, { staleTime: 30_000 });
      }
    },
    [utils]
  );

  const handleShowMoreEvents = (dateStr: string) => {
    setSelectedDates(new Set([dateStr]));
    setCurrentView("list");
    setCurrentListTab("incomplete");
  };

  const toggleDateSelection = (dateStr: string) => {
    const newDates = new Set(selectedDates);
    if (newDates.has(dateStr)) {
      newDates.delete(dateStr);
    } else {
      newDates.add(dateStr);
    }
    setSelectedDates(newDates);
  };

  const clearDateSelection = () => {
    setSelectedDates(new Set());
  };

  // Handle system data changes
  useEffect(() => {
    if (currentUser) {
      setShowSetupModal(false);
      setShowLoginModal(false);
      return;
    }

    // 不再使用系統「首次設定」流程；未登入一律返回原本登入畫面。
    console.warn('[Auth Guard][client/src/pages/Home.tsx] No local user; showing login modal', {
      source: 'currentUser effect',
    });
    setShowSetupModal(false);
    setShowLoginModal(true);
  }, [currentUser]);

  // 注意：移除了自動回到今日的邏輯，讓用戶可以自由瀏覽其他月份
  // 事件完成狀態由 eventsQuery 的 isCompleted 字段判斷，不需要定期更新 currentDate

  // ============================================
  // SETUP
  // ============================================
  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (initSystemMutation.isPending || addMemberMutation.isPending || addHolidayMutation.isPending) return;
    // Use default password 'admin' instead of user input
    const adminPassword = "admin";

    try {
      await initSystemMutation.mutateAsync({ adminPassword });

      // Add first member if provided
      if (setupFirstName.trim()) {
        await addMemberMutation.mutateAsync({
          name: setupFirstName.trim(),
          instrument: setupFirstInstrument.trim(),
          color: "blue",
          password: "",
        });
      }

      // Add holidays
      const hkHolidays = initializeHolidays([]);
      for (const holiday of hkHolidays) {
        await addHolidayMutation.mutateAsync(holiday);
      }

      setShowSetupModal(false);
      showToast(
        "設定完成！主管密碼已設定為 admin，香港假期已自動載入（2026年起）",
        "success"
      );
      setShowLoginModal(true);
      setLoginTab("admin");

      // Refetch data
      systemDataQuery.refetch();
      membersQuery.refetch();
      holidaysQuery.refetch();
    } catch (error) {
      showToast("設定失敗，請重試", "error");
    }
  };

  // ============================================
  // LOGIN
  // ============================================
  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifyAdminPasswordMutation.isPending) return;
    verifyAdminPasswordMutation.mutate(
      { password: adminLoginPassword },
      {
        onSuccess: result => {
          if (result.success) {
            if (result.sessionToken) setLocalSessionToken(result.sessionToken);
            const user = {
              id: "admin" as const,
              role: "admin" as const,
              name: "主管",
            };
            setCurrentUser(user);
            sessionStorage.setItem("bandCurrentUser", JSON.stringify(user));
            setActiveBandId(result.bandId ?? activeBandId);
            sessionStorage.setItem("bandActiveBandId", String(result.bandId ?? activeBandId));
            setShowLoginModal(false);
            setAdminLoginPassword("");
            setAutoEnableNotifications(false);
            showToast("主管登入成功", "success");
          } else {
            showToast(result.message || "主管密碼錯誤", "error");
          }
        },
        onError: () => {
          showToast("登入失敗，請稍後重試", "error");
        },
      }
    );
  };

  const syncMemberBandAfterLogin = async (bandId: number) => {
    setActiveBandId(bandId);
    setLoginBandId(bandId);
    sessionStorage.setItem("bandActiveBandId", String(bandId));
    setSelectedEventId(null);
    setFilterByDate(null);
    setSelectedDates(new Set());
    setSelectedEventIds(new Set());
    void Promise.all([
      utils.band.getSystemData.invalidate(),
      utils.band.getMembers.invalidate(),
      utils.band.getEvents.invalidate(),
      utils.band.getHolidays.invalidate(),
      utils.band.getUnreadNotifications.invalidate(),
    ]);
    // The login mutation has just replaced the cookie. Refetch the authoritative
    // session immediately so permission queries cannot start with the previous
    // role/Band cached by React Query.
    void utils.auth.localSession.invalidate();
    void utils.workspaces.myPermissions.invalidate({ bandId });
    // Set-Cookie is applied by the browser before the mutation promise resolves
    // in normal conditions, but embedded previews and mobile browsers can expose
    // a very short propagation window. Confirm the authoritative session before
    // allowing the UI to leave the login modal, rather than showing the calendar
    // and then falling back to a blank login screen on the next query.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const sessionResult = await localSessionQuery.refetch();
      const session = sessionResult.data;
      if (session?.bandId === bandId) return session;
      if (attempt < 3) {
        await new Promise(resolve => window.setTimeout(resolve, 150));
      }
    }
    return null;
  };

  const handleMemberLoginSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (verifyMemberPasswordMutation.isPending) return;
    const memberName = memberLoginState.memberName.trim();
    const password = memberLoginState.password;
    if (!memberName) {
      setLoginError("請輸入姓名");
      return showToast("請輸入姓名", "error");
    }
    if (!password) {
      setLoginError("請輸入密碼");
      return showToast("請輸入密碼", "error");
    }
    setLoginError(null);
    verifyMemberPasswordMutation.mutate(
      { name: memberName, password },
      {
        onSuccess: async result => {
          if (!result.success || !result.bandId || !("memberId" in result) || typeof result.memberId !== "number") {
            const message = result.message || "姓名或密碼不正確";
            setLoginError(message);
            showToast(message, "error");
            return;
          }
          if (result.sessionToken) setLocalSessionToken(result.sessionToken);
          const session = await syncMemberBandAfterLogin(result.bandId);
          if (!session || session.memberId !== result.memberId || session.bandId !== result.bandId) {
            const message = "登入已驗證，但工作階段尚未同步完成，請再試一次";
            setLoginError(message);
            showToast(message, "error");
            return;
          }
          setLoginError(null);
          localStorage.setItem("bandLastLoginBandId", String(result.bandId));
          const newUser = {
            id: result.memberId,
            role: "member" as const,
            name: memberName,
          };
          setCurrentUser(newUser);
          sessionStorage.setItem("bandCurrentUser", JSON.stringify(newUser));
          setShowLoginModal(false);
          setMemberLoginState({ memberName: "", password: "" });
          showToast(`歡迎回來，${memberName}！`, "success");
        },
        onError: () => {
          setLoginError("登入服務暫時無法使用，請稍後再試");
          showToast("登入服務暫時無法使用，請稍後再試", "error");
        },
      }
    );
  };

  const handleViceAdminLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (verifyViceAdminPasswordMutation.isPending) return;
    if (!loginBandSelected || loginBandId <= 0) {
      setLoginError("請先選擇樂隊");
      showToast("請先選擇樂隊", "error");
      return;
    }
    if (!viceAdminLoginPassword.trim()) {
      setLoginError("請輸入副主席密碼");
      showToast("請輸入副主席密碼", "error");
      return;
    }
    verifyViceAdminPasswordMutation.mutate(
      { password: viceAdminLoginPassword, bandId: loginBandId },
      {
        onSuccess: async result => {
          if (result.success) {
            if ("sessionToken" in result && result.sessionToken) setLocalSessionToken(result.sessionToken);
            const authenticatedBandId = "bandId" in result ? result.bandId : loginBandId;
            const session = await syncMemberBandAfterLogin(authenticatedBandId);
            if (!session || session.bandId !== authenticatedBandId || session.role !== "vice-admin") {
              const message = "登入已驗證，但工作階段尚未同步完成，請再試一次";
              setLoginError(message);
              showToast(message, "error");
              return;
            }
            localStorage.setItem("bandLastLoginBandId", String(authenticatedBandId));
            const user = {
              id: "vice-admin" as const,
              role: "vice-admin" as const,
              name: "副主席",
            };
            setCurrentUser(user);
            sessionStorage.setItem("bandCurrentUser", JSON.stringify(user));
            setShowLoginModal(false);
            setViceAdminLoginPassword("");
            showToast("副主席登入成功", "success");
          } else {
            showToast(result.message || "副主席密碼錯誤", "error");
          }
        },
        onError: () => {
          showToast("登入失敗，請重試", "error");
        },
      }
    );
  };

  const handleLogout = () => {
    console.warn('[Logout][client/src/pages/Home.tsx] User explicitly requested logout');
    void logoutLocalSessionMutation.mutateAsync();
    utils.auth.localSession.setData(undefined, null);
    clearOfflineQueryCache();
    queryClient.removeQueries({
      predicate: query => query.queryKey.some(part =>
        typeof part === "string" && ["band", "workspaces"].includes(part),
      ),
    });
    setCurrentUser(null);
    sessionStorage.removeItem("bandCurrentUser");
    clearLocalSessionToken();
    setLoginBandId(0);
    setLoginBandSelected(false);
    setMemberLoginState({ memberName: "", password: "" });
    setMemberPasswordVisible(false);
    showToast("已登出", "info");
    setShowLoginModal(true);
  };

  // ============================================
  // REGISTER
  // ============================================
  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!regName.trim()) errors.regName = "請輸入名稱";
    if (regPassword.length < 4) errors.regPassword = "密碼最少需要4個字元";
    if (!regConfirm) errors.regConfirm = "請再次輸入密碼";
    else if (regPassword !== regConfirm) errors.regConfirm = "兩次輸入的密碼不一致";
    if (membersQuery.data?.some(m => m.name === regName.trim())) errors.regName = "此名稱已被使用";
    if (Object.keys(errors).length > 0) {
      setFormErrors(prev => ({ ...prev, ...errors }));
      showToast(Object.values(errors)[0], "error");
      return;
    }
    setFormErrors(prev => ({ ...prev, regName: "", regPassword: "", regConfirm: "" }));
    if (registerMemberMutation.isPending || isAvatarProcessing) return;

    registerMemberMutation.mutate(
      {
        name: regName.trim(),
        instrument: regInstrument.trim(),
        color: selectedRegColor,
        password: regPassword,
        avatarDataUrl: selectedRegAvatar,
        bandId: activeBandId,
      },
      {
        onSuccess: () => {
          setRegName("");
          setRegInstrument("");
          setRegPassword("");
          setRegConfirm("");
          setSelectedRegColor("blue");
          setSelectedRegAvatar(null);
          setShowRegisterModal(false);
          showToast(`${regName} 已註冊！`, "success");
          setShowLoginModal(true);
          setLoginTab("member");
        },
      }
    );
  };

  const handleRegisterAvatarChange = async (file?: File) => {
    if (!file) return;
    setIsAvatarProcessing(true);
    try {
      setSelectedRegAvatar(await compressAvatarImage(file));
    } catch (error) {
      showToast(error instanceof Error ? error.message : "頭像處理失敗", "error");
    } finally {
      setIsAvatarProcessing(false);
    }
  };

  // ============================================
  // EVENT MANAGEMENT
  // ============================================
  const openAddEventModal = (dateStr?: string) => {
    try {
      console.log("[openAddEventModal] called, currentUser:", currentUser, "dateStr:", dateStr);
      // Allow all logged-in users to add events
      setEventTitle("");
      setEventDate(dateStr || formatDateStr(new Date()));
      setEventType("rehearsal");
      setEventLocation("");
      setEventNotes("");
      setStartHour("");
      setStartMinute("");
      setStartAmpm("pending");
      setEndHour("");
      setEndMinute("");
      setEndAmpm("pending");
      setDateHolidayWarning("");
      setSelectedEventId(null);
      setEventModalMode("add");
      setRepeatEnabled(false);
      setExtraRepeatDates([]);
      setShowDatePicker(false);
      setSelectedRepeatDates(new Set());
      checkDateHolidayFor(dateStr || formatDateStr(new Date()));
      console.log("[openAddEventModal] about to setShowEventModal(true)");
      setShowEventModal(true);
      console.log("[openAddEventModal] done");
    } catch (err) {
      console.error("[openAddEventModal] ERROR:", err);
      showToast("新增活動出錯: " + String(err), "error");
    }
  };

  const openEventModal = (eventId: number) => {
    const event = eventsQuery.data?.find(e => e.id === eventId);
    if (!event) return;
    setSelectedEventId(eventId);
    // Always open in view mode first - admin can switch to edit via the Edit button
    setEventModalMode("view");
    setShowEventModal(true);
  };

  const openEventEditModal = (eventId: number) => {
    const event = eventsQuery.data?.find(e => e.id === eventId);
    if (!event) return;
    setSelectedEventId(eventId);
    setEventModalMode("edit");
    setEventTitle(event.title);
    setEventDate(event.date);
    setEventType(event.type);
    setEventLocation(event.location);
    setEventNotes(event.notes || "");
    // Handle new time object format
    if (
      event.startTime &&
      typeof event.startTime === "object" &&
      "hour" in event.startTime
    ) {
      // For time slot mode (hour/minute are "--"), keep them empty in form
      if (event.startTime.hour === "--" || event.startTime.hour === "") {
        setStartHour("");
        setStartMinute("");
      } else {
        setStartHour(event.startTime.hour);
        setStartMinute(event.startTime.minute);
      }
      setStartAmpm(event.startTime.period);
    }
    if (
      event.endTime &&
      typeof event.endTime === "object" &&
      "hour" in event.endTime
    ) {
      // For time slot mode (hour/minute are "--"), keep them empty in form
      if (event.endTime.hour === "--" || event.endTime.hour === "") {
        setEndHour("");
        setEndMinute("");
      } else {
        setEndHour(event.endTime.hour);
        setEndMinute(event.endTime.minute);
      }
      setEndAmpm(event.endTime.period);
    }
    checkDateHolidayFor(event.date);
    setShowEventModal(true);
  };

  const checkDateHolidayFor = (date: string) => {
    const holiday = holidaysQuery.data?.find(h => h.date === date);
    setDateHolidayWarning(holiday ? holiday.name : "");
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (!eventTitle.trim()) errors.eventTitle = "請輸入活動名稱";
    if (!eventDate) errors.eventDate = "請選擇日期";
    if (!eventLocation.trim()) errors.eventLocation = "請輸入活動地點";
    if (Object.keys(errors).length > 0) {
      setFormErrors(prev => ({ ...prev, ...errors }));
      showToast(Object.values(errors)[0], "error");
      return;
    }
    setFormErrors(prev => ({ ...prev, eventTitle: "", eventDate: "", eventLocation: "" }));

    // Determine mode: check if user filled in specific times
    // If both hour and minute are filled for both start and end, it's specific time mode
    // Otherwise, it's time slot mode (use the selected period)
    const hasSpecificTime =
      startHour &&
      startHour !== "" &&
      startHour !== "--" &&
      startMinute &&
      startMinute !== "" &&
      startMinute !== "--" &&
      endHour &&
      endHour !== "" &&
      endHour !== "--" &&
      endMinute &&
      endMinute !== "" &&
      endMinute !== "--";

    // If not in specific time mode, it's time slot mode (always has a period selected)
    const hasTimeSlot = !hasSpecificTime;

    // Always allow saving (either specific time or time slot mode)
    // No need for additional validation here

    let startTime: { hour: string; minute: string; period: string } | null =
      null;
    let endTime: { hour: string; minute: string; period: string } | null = null;

    // Prioritize time slot mode if time slot is selected
    if (hasTimeSlot) {
      console.log("[handleSaveEvent] TIME SLOT MODE - startAmpm:", startAmpm, "endAmpm:", endAmpm);
      // Time slot mode: save period with empty hour/minute
      startTime = { hour: "--", minute: "--", period: startAmpm };
      endTime = { hour: "--", minute: "--", period: endAmpm };
      console.log("[handleSaveEvent] TIME SLOT startTime:", startTime, "endTime:", endTime);
      
      // Validate time slot order: start period must be <= end period
      const periodOrder: Record<string, number> = {
        "morning": 1, "上午": 1, "AM": 1,
        "afternoon": 2, "下午": 2, "PM": 2,
        "evening": 3, "晚上": 3,
        "pending": 0, "待定": 0
      };
      const startOrder = periodOrder[startAmpm] || 0;
      const endOrder = periodOrder[endAmpm] || 0;
      if (startOrder > endOrder) {
        return showToast("開始時段必須早於或等於結束時段", "error");
      }
    } else if (hasSpecificTime) {
      console.log("[handleSaveEvent] SPECIFIC TIME MODE");
      // Build time objects with period information
      startTime = { hour: startHour, minute: startMinute, period: startAmpm };
      endTime = { hour: endHour, minute: endMinute, period: endAmpm };

      // Validate time order: if same period, allow any time; if different periods, check time
      const periodOrder: Record<string, number> = {
        "morning": 1, "上午": 1, "AM": 1,
        "afternoon": 2, "下午": 2, "PM": 2,
        "evening": 3, "晚上": 3,
        "pending": 0, "待定": 0
      };
      const startPeriodOrder = periodOrder[startAmpm] || 0;
      const endPeriodOrder = periodOrder[endAmpm] || 0;
      
      // If periods are different, check period order first
      if (startPeriodOrder > endPeriodOrder) {
        return showToast("開始時段必須早於或等於結束時段", "error");
      }
      
      // If same period, allow any time; if different periods, check time order
      if (startPeriodOrder !== endPeriodOrder) {
        const start24 = parseTime12To24(startHour, startMinute, startAmpm);
        const end24 = parseTime12To24(endHour, endMinute, endAmpm);
        if (start24 && end24) {
          const [startH, startM] = start24.split(":").map(Number);
          const [endH, endM] = end24.split(":").map(Number);
          const startMinutes = startH * 60 + startM;
          const endMinutes = endH * 60 + endM;
          if (startMinutes >= endMinutes)
            return showToast("開始時間必須早於結束時間", "error");
        }
      }
      // If same period, skip time validation - allow any combination
    }

    const dateHoliday = hkHolidays.find(h => h.date === eventDate);
    if (dateHoliday && !dateHolidayWarning) {
      setDateHolidayWarning(dateHoliday.name);
      return;
    }
    if (eventSubmissionInFlightRef.current) return;
    eventSubmissionInFlightRef.current = true;
    if (eventModalMode === "edit" && selectedEventId) {
      updateEventMutation.mutate(
        {
          id: selectedEventId,
          title: eventTitle,
          date: eventDate,
          startTime,
          endTime,
          location: eventLocation,
          type: eventType,
          notes: eventNotes,
        },
        {
          onSuccess: () => {
            showToast("活動已更新", "success");
            setShowEventModal(false);
            setCurrentView("calendar");
          },
          onSettled: () => {
            eventSubmissionInFlightRef.current = false;
          },
        }
      );
    } else {
      // Generate dates: main date + any extra repeat dates
      const datesToCreate = buildEventDates(
        eventDate,
        extraRepeatDates,
        repeatEnabled,
      );

      const total = datesToCreate.length;
      setShowEventModal(false);
      setCurrentView("calendar");
      showToast(
        total > 1 ? `已送出 ${total} 個活動，正在背景儲存` : "已送出活動，正在背景儲存",
        "info"
      );

      void Promise.allSettled(
        datesToCreate.map(date =>
          addEventMutation.mutateAsync({
            title: eventTitle,
            date,
            startTime,
            endTime,
            timeSlot: undefined,
            location: eventLocation,
            type: eventType,
            notes: eventNotes,
          })
        )
      ).then(results => {
        const completed = results.filter(r => r.status === "fulfilled").length;
        const failed = results.length - completed;
        if (failed > 0) {
          showToast(
            `已新增 ${completed} 個活動，${failed} 個失敗並已還原`,
            "error"
          );
        } else {
          showToast(
            total > 1 ? `已新增 ${completed} 個活動` : "活動已新增",
            "success"
          );
        }
      }).finally(() => {
        eventSubmissionInFlightRef.current = false;
      });
    }
  };

  const handleDeleteEvent = () => {
    const eventId = selectedEventId;
    if (!eventId || deleteEventInFlightRef.current.has(eventId)) return;
    const event = eventsQuery.data?.find(e => e.id === eventId);
    if (event && isEventEnded(event))
      return showToast("此活動已結束，不能刪除", "error");

    deleteEventInFlightRef.current.add(eventId);
    deleteEventMutation.mutate(
      { id: eventId },
      {
        onSuccess: () => {
          setShowEventModal(false);
          showToast("活動已刪除", "success");
        },
        onSettled: () => deleteEventInFlightRef.current.delete(eventId),
      }
    );
  };

  const submitAttendanceChange = (
    eventId: number,
    memberId: number,
    status: AttendanceStatus
  ) => {
    setAttendanceMutation.mutate(
      { eventId, memberId, status },
    );
  };

  const getAttendanceStatusForInput = (eventId: number, memberId: number) => {
    const optimistic = attendanceOptimisticRef.current.get(`${eventId}:${memberId}`);
    if (optimistic !== undefined) return optimistic === "clear" ? undefined : optimistic;
    return eventsQuery.data?.find(event => event.id === eventId)
      ?.attendance[String(memberId)];
  };

  const handleAttendanceChange = (
    eventId: number,
    status: AttendanceStatus
  ) => {
    if (currentUser?.role !== "member" || !hasPermission("attendance.view")) return;
    const currentStatus = getAttendanceStatusForInput(eventId, currentUser.id as number);
    submitAttendanceChange(
      eventId,
      currentUser.id as number,
      getNextAttendanceStatus(currentStatus, status),
    );
  };

  // Handle individual member attendance change
  const handleAttendanceChangeForMember = (
    eventId: number,
    memberId: number,
    status: AttendanceStatus
  ) => {
    const canEdit = currentUser?.role === "member"
      ? memberId === currentUser.id && hasPermission("attendance.view")
      : hasPermission("attendance.edit");
    if (!canEdit) return;
    const currentStatus = getAttendanceStatusForInput(eventId, memberId);
    submitAttendanceChange(
      eventId,
      memberId,
      getNextAttendanceStatus(currentStatus, status),
    );
  };

  const handleSetAttendance = (status: AttendanceStatus) => {
    if (!selectedEventId || currentUser?.role !== "member" || !hasPermission("attendance.view")) return;
    const currentStatus = getAttendanceStatusForInput(selectedEventId, currentUser.id as number);
    submitAttendanceChange(
      selectedEventId,
      currentUser.id as number,
      getNextAttendanceStatus(currentStatus, status),
    );
  };

  // ============================================
  // MEMBER MANAGEMENT
  // ============================================
  const handleResetMemberPassword = (memberId: number) => {
    const member = membersQuery.data?.find(m => m.id === memberId);
    if (!member) return;
    setResetPasswordState({
      type: "member",
      memberId,
      memberName: member.name,
      step: "new",
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    });
  };

  const handleResetAdminPassword = () => {
    setResetPasswordState({
      type: "admin",
      step: "current",
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    });
  };

  const handleResetViceAdminPassword = () => {
    if (currentUser?.role !== "admin") {
      showToast("仃有主管可以重設副主席密碼", "error");
      return;
    }
    setResetPasswordState({
      type: "vice-admin",
      step: "current",
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    });
  };

  const handleResetPasswordSubmit = () => {
    if (!resetPasswordState) return;
    const {
      type,
      memberId,
      memberName,
      step,
      currentPassword,
      newPassword,
      confirmPassword,
    } = resetPasswordState;
    if (type === "admin") {
      if (step === "current") {
        // 驗證現有密碼
        verifyAdminPasswordMutation.mutate(
          { password: currentPassword },
          {
            onSuccess: result => {
              if (result.success) {
                setResetPasswordState(prev =>
                  prev ? { ...prev, step: "new" } : null
                );
              } else {
                showToast("現有密碼錯誤", "error");
              }
            },
            onError: () => showToast("驗證失敗，請稍後重試", "error"),
          }
        );
        return;
      }
      if (newPassword.length < 4)
        return showToast("密碼最少需要4個字元", "error");
      if (newPassword !== confirmPassword)
        return showToast("兩次輸入不一致", "error");
      updatePasswordMutation.mutate(
        { adminPassword: newPassword },
        {
          onSuccess: () => {
            showToast("主管密碼已重設", "success");
            setResetPasswordState(null);
            void systemDataQuery.refetch();
          },
          onError: () => showToast("重設密碼失敗，請稍後重試", "error"),
        }
      );
    } else if (type === "vice-admin") {
      if (step === "current") {
        // 驗證現有密碼
        verifyAdminPasswordMutation.mutate(
          { password: currentPassword },
          {
            onSuccess: result => {
              if (result.success) {
                setResetPasswordState(prev =>
                  prev ? { ...prev, step: "new" } : null
                );
              } else {
                showToast("主管密碼錯誤", "error");
              }
            },
            onError: () => showToast("驗證失敗，請稍後重試", "error"),
          }
        );
        return;
      }
      if (newPassword.length < 4)
        return showToast("密碼最少需要一4個字元", "error");
      if (newPassword !== confirmPassword)
        return showToast("兩次輸入不一致", "error");
      updateViceAdminPasswordMutation.mutate(
        { viceAdminPassword: newPassword },
        {
          onSuccess: () => {
            showToast("副主席密碼已重設", "success");
            setResetPasswordState(null);
            void systemDataQuery.refetch();
          },
          onError: error => showToast(error.message || "重設副主席密碼失敗，請稍後重試", "error"),
        },
      );
    } else {
      if (newPassword.length < 4)
        return showToast("密碼最少需要一4個字元", "error");
      updateMemberMutation.mutate(
        { id: memberId!, password: newPassword },
        {
          onSuccess: () => {
            showToast(`${memberName} 的密碼已重設`, "success");
            setResetPasswordState(null);
          },
        }
      );
    }
  };

  const handleDeleteMember = (memberId: number) => {
    if (deleteMemberInFlightRef.current.has(memberId)) return;
    deleteMemberInFlightRef.current.add(memberId);
    deleteMemberMutation.mutate(
      { id: memberId },
      {
        onSuccess: () => {
          if (currentUser?.id === memberId) {
            setCurrentUser(null);
            sessionStorage.removeItem("bandCurrentUser");
            setShowLoginModal(true);
          }
          showToast("成員已刪除", "success");
        },
        onSettled: () => deleteMemberInFlightRef.current.delete(memberId),
      }
    );
  };

  // ============================================
  // WHATSAPP NOTIFICATION
  // ============================================
  const generateAttendanceSummary = (event: BandEvent) => {
    const attendance = event.attendance;
    const members = membersQuery.data || [];
    const going = members
      .filter(m => attendance[String(m.id)] === "going")
      .map(m => m.name)
      .join(", ");
    const notGoing = members
      .filter(m => attendance[String(m.id)] === "not-going")
      .map(m => m.name)
      .join(", ");
    const unknown = members
      .filter(m => attendance[String(m.id)] === "unknown")
      .map(m => m.name)
      .join(", ");

    const dateStr = formatDate(event.date);
    console.log("[Calendar Card] event.startTime type:", typeof event.startTime, "value:", event.startTime);
    const startTime =
      typeof event.startTime === "object"
        ? formatTimeObjectTo12(event.startTime)
        : formatTime12Full(event.startTime);
    const endTime =
      typeof event.endTime === "object"
        ? formatTimeObjectTo12(event.endTime)
        : formatTime12Full(event.endTime);
    console.log("[Calendar Card] startTime display:", startTime, "endTime display:", endTime);
    const typeLabel = TYPE_CONFIG[event.type]?.text || event.type;
    const [, , day] = event.date.split("-").map(Number);
    const weekDay = [
      "\u65e5",
      "\u4e00",
      "\u4e8c",
      "\u4e09",
      "\u56db",
      "\u4e94",
      "\u516d",
    ][new Date(event.date).getDay()];

    let summary = `\uD83C\uDFB5 \u3010${event.title}\u3011${typeLabel}\u51fa\u5e2d\u72c0\u614b\n\n`;
    summary += `\uD83D\uDCC5 \u65e5\u671f\uff1a${dateStr}\uff08${weekDay}\uff09\n`;
    summary += `\u23F0 \u6642\u9593\uff1a${startTime} - ${endTime}\n`;
    if (event.location)
      summary += `\uD83D\uDCCD \u5730\u9ede\uff1a${event.location}\n`;
    summary += `\n`;
    if (going)
      summary += `\u2705 \u51fa\u5e2d (${going.split(", ").length}\u4eba): ${going}\n`;
    if (notGoing)
      summary += `\u274C \u4e0d\u51fa\u5e2d (${notGoing.split(", ").length}\u4eba): ${notGoing}\n`;
    if (unknown)
      summary += `\u2753 \u672a\u56de\u8986 (${unknown.split(", ").length}\u4eba): ${unknown}\n`;
    return summary;
  };

  const generateReminderMessage = (event: BandEvent) => {
    const dateStr = formatDate(event.date);
    const startTime =
      typeof event.startTime === "object"
        ? formatTimeObjectTo12(event.startTime)
        : formatTime12Full(event.startTime);
    const endTime =
      typeof event.endTime === "object"
        ? formatTimeObjectTo12(event.endTime)
        : formatTime12Full(event.endTime);
    const typeLabel = TYPE_CONFIG[event.type]?.text || event.type;
    let msg = `【${event.title}】${typeLabel}提醒\n\n`;
    msg += `📅 日期：${dateStr}\n`;
    msg += `⏰ 時間：${startTime} - ${endTime}\n`;
    if (event.location) msg += `📍 地點：${event.location}\n`;
    msg += `\n請確認出席，謝謝！`;
    msg += `\n\n🔗 出席登記：https://adagio.manus.space`;
    return msg;
  };

  const generateMonthlyNotification = (
    year: number,
    month: number,
    events: BandEvent[]
  ) => {
    const monthEvents = events
      .filter(e => {
        const [y, m] = e.date.split("-").map(Number);
        return y === year && m === month + 1;
      })
      .sort((a, b) => {
        const dateCompare = a.date.localeCompare(b.date);
        if (dateCompare !== 0) return dateCompare;
        // Sort by time - handle both object and string formats
        const aTime =
          typeof a.startTime === "object"
            ? JSON.stringify(a.startTime)
            : a.startTime || "";
        const bTime =
          typeof b.startTime === "object"
            ? JSON.stringify(b.startTime)
            : b.startTime || "";
        return aTime.localeCompare(bTime);
      });

    const monthLabel = `${year}年${month + 1}月`;
    let msg = `\uD83C\uDFB5 【${monthLabel}活動通知】\n\n`;

    if (monthEvents.length === 0) {
      msg += `本月暫無活動安排。`;
    } else {
      monthEvents.forEach((e, idx) => {
        const typeLabel = TYPE_CONFIG[e.type]?.text || e.type;
        const startTime =
          typeof e.startTime === "object"
            ? formatTimeObjectTo12(e.startTime)
            : formatTime12Full(e.startTime);
        const endTime =
          typeof e.endTime === "object"
            ? formatTimeObjectTo12(e.endTime)
            : formatTime12Full(e.endTime);
        const [, , day] = e.date.split("-").map(Number);
        const weekDay = ["日", "一", "二", "三", "四", "五", "六"][
          new Date(e.date).getDay()
        ];
        msg += `${idx + 1}. \uD83D\uDCC5 ${month + 1}月${day}日（${weekDay}）\n`;
        msg += `   \uD83C\uDFF7️ ${typeLabel}${e.title ? `：${e.title}` : ""}\n`;
        msg += `   \u23F0 ${startTime} - ${endTime}\n`;
        if (e.location) msg += `   \uD83D\uDCCD ${e.location}\n`;
        if (e.notes) msg += `   \uD83D\uDCDD ${e.notes}\n`;
        msg += `\n`;
      });
      msg += `請登入以下連結確認每個活動的出席狀態，謝謝！\n\uD83D\uDD17 https://adagio.manus.space`;
    }
    return msg;
  };

  const handleOpenMonthlyNotification = () => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const events = eventsQuery.data || [];
    const msg = generateMonthlyNotification(year, month, events);
    setWhatsAppMessage(msg);
    setWhatsAppScene("reminder");
    setShowWhatsAppModal(true);
  };

  const handleOpenWhatsAppNotification = (
    scene: "reminder" | "summary" = "summary"
  ) => {
    if (!selectedEvent) return;
    const msg =
      scene === "reminder"
        ? generateReminderMessage(selectedEvent)
        : generateAttendanceSummary(selectedEvent);
    setWhatsAppMessage(msg);
    setWhatsAppScene(scene);
    setShowWhatsAppModal(true);
  };

  const handleCopyToClipboard = (text: string) => {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        showToast("已複製到剪貼板", "success");
      })
      .catch(() => {
        showToast("複製失敗", "error");
      });
  };

  const getBandWebUrl = (slug: string) =>
    `${window.location.origin}/band/${encodeURIComponent(slug)}`;

  // ============================================
  // CALENDAR RENDERING
  // ============================================
  const calendarYear = currentDate.getFullYear();
  const calendarMonth = currentDate.getMonth();

  const getDaysInMonth = (year: number, month: number) =>
    new Date(year, month + 1, 0).getDate();
  const getFirstDayOfMonth = (year: number, month: number) =>
    new Date(year, month, 1).getDay();

  const todayStr = useMemo(() => formatDateStr(new Date()), [currentDate]);
  const hkHolidays = useMemo(
    () => initializeHolidays(holidaysQuery.data || []),
    [holidaysQuery.data]
  );

  const renderCalendar = () => {
    const daysInMonth = getDaysInMonth(calendarYear, calendarMonth);
    const firstDay = getFirstDayOfMonth(calendarYear, calendarMonth);
    const cells = [];

    // Empty cells
    for (let i = 0; i < firstDay; i++) {
      cells.push(
        <div key={`empty-${i}`} className="calendar-day rounded-xl" />
      );
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${calendarYear}-${String(calendarMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const isToday = dateStr === todayStr;
      const dayCompleted = isDayCompleted(dateStr);
      const holidays = hkHolidays.filter(h => h.date === dateStr);
      const dayEvents = (eventsQuery.data || [])
        .filter(e => e.date === dateStr)
        .sort((a, b) => {
          const aTime =
            typeof a.startTime === "object"
              ? JSON.stringify(a.startTime)
              : a.startTime || "";
          const bTime =
            typeof b.startTime === "object"
              ? JSON.stringify(b.startTime)
              : b.startTime || "";
          return aTime.localeCompare(bTime);
        });

      cells.push(
        <div
          key={dateStr}
          className={`calendar-day rounded-xl border p-2 sm:p-3 md:p-4 cursor-pointer flex flex-col ${
            dayCompleted
              ? "completed-day bg-gray-50 border-gray-200"
              : isToday
                ? "today border-amber-400 bg-amber-50/30"
                : "bg-white border-gray-200 hover:border-amber-300"
          }`}
          onClick={() => {
            if (hasPermission("events.create")) openAddEventModal(dateStr);
            else if (hasPermission("events.view") && dayEvents.length > 0) {
              // 顯示當日所有活動的清單
              setCurrentView("list");
              setSelectedDates(new Set([dateStr]));
              setCurrentListTab("incomplete");
            }
          }}
        >
          <div className="flex items-center justify-between mb-0.5 sm:mb-1">
            <span
              className={`text-sm sm:text-base md:text-lg font-semibold w-6 h-6 sm:w-7 sm:h-7 md:w-8 md:h-8 flex items-center justify-center rounded-full ${
                isToday
                  ? "band-gradient text-white text-sm sm:text-base"
                  : dayCompleted
                    ? "text-gray-400"
                    : "text-gray-700"
              }`}
            >
              {day}
            </span>
          </div>
          {holidays.length > 0 && (
            <div className="text-xs sm:text-sm md:text-base text-amber-600 font-semibold px-1.5 sm:px-2 py-1 mb-1 truncate line-clamp-1">
              {holidays[0].name}
            </div>
          )}
          {dayEvents.map((evt, i) => {
            const attendance = evt.attendance;
            const goingCount = Object.values(attendance).filter(
              v => v === "going"
            ).length;
            const notGoingCount = Object.values(attendance).filter(
              v => v === "not-going"
            ).length;
            const unknownCount = Object.values(attendance).filter(
              v => v === "unknown"
            ).length;
            const myStatus =
              currentUser?.role === "member"
                ? attendance[String(currentUser.id)]
                : null;
            return (
              <div
                key={i}
                className="text-xs sm:text-sm md:text-base space-y-1 mb-1 sm:mb-2 border-l-2 border-amber-300 pl-1.5 sm:pl-2"
                onClick={e => {
                  e.stopPropagation();
                  openEventModal(evt.id);
                }}
                style={{ cursor: "pointer" }}
              >
                <div
                  className={`px-1.5 sm:px-2 py-1 rounded font-semibold text-sm sm:text-base md:text-lg ${TYPE_CONFIG[evt.type].color} hover:opacity-80`}
                  title={`點擊查看詳情: ${evt.title}`}
                >
                  {TYPE_CONFIG[evt.type].emoji} {evt.title}
                </div>
                {/* Display time: show single period if start equals end, otherwise show range */}
                <div className="text-xs sm:text-sm md:text-base text-gray-600 px-1.5 sm:px-2">
                  ⏰{" "}
                  {typeof evt.startTime === "object" && typeof evt.endTime === "object" && evt.startTime && evt.endTime && 
                   (evt.startTime.hour === "--" || !evt.startTime.hour) && (evt.endTime.hour === "--" || !evt.endTime.hour) &&
                   evt.startTime.period === evt.endTime.period
                    ? formatTimeObjectTo12(evt.startTime)
                    : `${typeof evt.startTime === "object"
                        ? formatTimeObjectTo12(evt.startTime)
                        : formatTime12Full(evt.startTime)} - ${typeof evt.endTime === "object"
                        ? formatTimeObjectTo12(evt.endTime)
                        : formatTime12Full(evt.endTime)}`}
                </div>

                {evt.location && (
                  <div className="text-xs sm:text-sm md:text-base text-gray-500 px-1.5 sm:px-2 break-words">
                    📍 {evt.location}
                  </div>
                )}

                {evt.notes && (
                  <div className="text-xs sm:text-sm md:text-base text-gray-500 px-1.5 sm:px-2 italic whitespace-pre-wrap break-words">
                    📝 {evt.notes}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    return cells;
  };

  // ============================================
  // LIST RENDERING
  // ============================================
  const filteredEventGroups = useMemo(() => {
    let filtered = (eventsQuery.data || []).filter(e => {
      if (selectedDates.size > 0 && !selectedDates.has(e.date)) return false;
      const d = new Date(e.date);
      if (d.getFullYear() !== listYear) return false;
      if (d.getMonth() !== listMonth)
        return false;
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesTitle = e.title.toLowerCase().includes(query);
        const matchesLocation = e.location.toLowerCase().includes(query);
        const matchesNotes = (e.notes || "").toLowerCase().includes(query);
        if (!matchesTitle && !matchesLocation && !matchesNotes) return false;
      }
      return true;
    });
    filtered.sort((a, b) => {
      const startTimeA =
        a.startTime && typeof a.startTime === "object"
          ? parseTime12To24(
              a.startTime.hour,
              a.startTime.minute,
              a.startTime.period
            )
          : a.startTime || "00:00";
      const startTimeB =
        b.startTime && typeof b.startTime === "object"
          ? parseTime12To24(
              b.startTime.hour,
              b.startTime.minute,
              b.startTime.period
            )
          : b.startTime || "00:00";
      const dateA = new Date(a.date + "T" + startTimeA);
      const dateB = new Date(b.date + "T" + startTimeB);
      return dateA.getTime() - dateB.getTime();
    });
    const incomplete = filtered.filter(e => !isEventEnded(e));
    const completed = filtered.filter(e => isEventEnded(e));
    return { incomplete, completed };
  }, [
    currentDate,
    eventsQuery.data,
    listMonth,
    listYear,
    searchQuery,
    selectedDates,
  ]);

  const { incomplete: incompleteEvents, completed: completedEvents } =
    filteredEventGroups;
  const displayEvents =
    currentListTab === "incomplete" ? incompleteEvents : completedEvents;
  const hasSearchResults =
    displayEvents.length > 0 || searchQuery.trim() === "";

  // ============================================
  // SELECTED EVENT
  // ============================================
  const selectedEvent = selectedEventId
    ? eventsQuery.data?.find(e => e.id === selectedEventId)
    : null;
  const selectedEventEnded = selectedEvent
    ? isEventEnded(selectedEvent)
    : false;

  // 出席頁面的所有統計、姓名清單及按鈕必須使用同一個可見會員集合。
  // 普通成員只可看到自己；主管／副主席則保留完整名單。
  const visibleAttendanceMembers = useMemo(() => {
    const members = membersQuery.data || [];
    if (currentUser?.role !== "member") return members;
    return members.filter(member => member.id === currentUser.id);
  }, [membersQuery.data, currentUser?.id, currentUser?.role]);
  const visibleAttendanceCounts = useMemo(() => {
    const attendance = selectedEvent?.attendance || {};
    return {
      going: visibleAttendanceMembers.filter(member => attendance[String(member.id)] === "going").length,
      notGoing: visibleAttendanceMembers.filter(member => attendance[String(member.id)] === "not-going").length,
      unknown: visibleAttendanceMembers.filter(member => attendance[String(member.id)] === "unknown").length,
    };
  }, [selectedEvent?.attendance, visibleAttendanceMembers]);

  // ============================================
  // YEAR OPTIONS
  // ============================================
  const activeWorkspace = workspacesQuery.data?.find(workspace => workspace.id === activeBandId);
  const activeBandLogoUrl = activeWorkspace?.logoUrl ?? (activeBandId === 1 ? "/logo.png" : null);
  const exportMonthNames = [
    "一月", "二月", "三月", "四月", "五月", "六月",
    "七月", "八月", "九月", "十月", "十一月", "十二月",
  ];

  const renderCalendarExport = (): ReactNode[] => {
    const daysInMonth = getDaysInMonth(calendarYear, calendarMonth);
    const firstDay = getFirstDayOfMonth(calendarYear, calendarMonth);
    const cells: ReactNode[] = [];
    const monthEvents = eventsQuery.data || [];

    for (let i = 0; i < firstDay; i++) {
      cells.push(
        <div
          key={`export-empty-${i}`}
          style={{ minWidth: 0, minHeight: 0, borderRadius: 10, background: "rgba(255,255,255,0.35)" }}
        />
      );
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${calendarYear}-${String(calendarMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const isToday = dateStr === todayStr;
      const dayCompleted = isDayCompleted(dateStr);
      const holidays = hkHolidays.filter(h => h.date === dateStr);
      const dayEvents = monthEvents
        .filter(event => event.date === dateStr)
        .sort((a, b) => {
          const aTime = typeof a.startTime === "object" ? JSON.stringify(a.startTime) : a.startTime || "";
          const bTime = typeof b.startTime === "object" ? JSON.stringify(b.startTime) : b.startTime || "";
          return aTime.localeCompare(bTime);
        });

      const eventBackground = dayCompleted ? "#f8f9fa" : isToday ? "#fff9e6" : "#fffef5";
      const eventBorder = isToday ? "#f4d03f" : dayCompleted ? "#dee2e6" : "#f4d03f55";

      cells.push(
        <div
          key={`export-${dateStr}`}
          style={{
            minWidth: 0,
            minHeight: 0,
            overflow: "visible",
            border: `1px solid ${eventBorder}`,
            borderRadius: 10,
            padding: "7px 8px",
            background: eventBackground,
            color: dayCompleted ? "#6b7280" : "#374151",
            boxSizing: "border-box",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", marginBottom: 3 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 24,
                height: 24,
                borderRadius: "999px",
                background: isToday ? "#d4a017" : "transparent",
                color: isToday ? "#ffffff" : dayCompleted ? "#9ca3af" : "#374151",
                fontSize: 14,
                fontWeight: 700,
              }}
            >
              {day}
            </span>
          </div>
          {holidays.map(holiday => (
            <div
              key={`${dateStr}-${holiday.name}`}
              style={{ color: "#b45309", fontSize: 10, lineHeight: 1.2, fontWeight: 700, overflowWrap: "anywhere", marginBottom: 3 }}
            >
              {holiday.name}
            </div>
          ))}
          {dayEvents.map((event, index) => {
            const typeStyle = {
              rehearsal: { background: "#fef3c7", color: "#b45309", border: "#f59e0b" },
              performance: { background: "#fee2e2", color: "#b91c1c", border: "#ef4444" },
              meeting: { background: "#dcfce7", color: "#15803d", border: "#22c55e" },
              other: { background: "#f3f4f6", color: "#374151", border: "#9ca3af" },
            }[event.type] || { background: "#f3f4f6", color: "#374151", border: "#9ca3af" };
            const startTime = typeof event.startTime === "object"
              ? formatTimeObjectTo12(event.startTime)
              : formatTime12Full(event.startTime);
            const endTime = typeof event.endTime === "object"
              ? formatTimeObjectTo12(event.endTime)
              : formatTime12Full(event.endTime);
            const timeText = startTime === endTime ? startTime : `${startTime} - ${endTime}`;

            return (
              <div
                key={`${dateStr}-${event.id}-${index}`}
                style={{ borderLeft: `2px solid ${typeStyle.border}`, paddingLeft: 5, marginTop: 4, overflowWrap: "anywhere" }}
              >
                <div
                  style={{
                    display: "block",
                    padding: "3px 5px",
                    borderRadius: 5,
                    background: typeStyle.background,
                    color: typeStyle.color,
                    fontSize: 11,
                    lineHeight: 1.2,
                    fontWeight: 700,
                    overflowWrap: "anywhere",
                  }}
                >
                  {TYPE_CONFIG[event.type]?.emoji || "📌"} {event.title}
                </div>
                <div style={{ color: "#4b5563", fontSize: 10, lineHeight: 1.25, marginTop: 2, overflowWrap: "anywhere" }}>
                  ⏰ {timeText}
                </div>
                {event.location && (
                  <div style={{ color: "#6b7280", fontSize: 10, lineHeight: 1.25, overflowWrap: "anywhere" }}>
                    📍 {event.location}
                  </div>
                )}
                {event.notes && (
                  <div style={{ color: "#6b7280", fontSize: 10, lineHeight: 1.25, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                    📝 {event.notes}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    return cells;
  };

  const handleExportCalendarImage = useCallback(async () => {
    const node = calendarExportRef.current;
    if (!node || isExportingCalendar) return;
    setIsExportingCalendar(true);
    try {
      await new Promise<void>(resolve => {
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
      });
      const dataUrl = await toJpeg(node, {
        cacheBust: true,
        backgroundColor: "#fffef5",
        width: 960,
        height: 540,
        pixelRatio: 2,
        quality: 0.95,
        // 避免 html-to-image 讀取跨來源 Font Awesome／Google Fonts CSS，
        // 否則部分 Preview WebView 會因 cssRules 權限或 insertRule 解析失敗而報錯。
        skipFonts: true,
      });
      const link = document.createElement("a");
      const bandName = activeWorkspace?.name || "Band";
      link.download = `${bandName}_${calendarYear}年${calendarMonth + 1}月_月曆.jpg`;
      link.href = dataUrl;
      link.click();
      showToast("已匯出月曆 JPG", "success");
    } catch (error) {
      console.error("[Calendar Export] JPG generation failed", error);
      showToast("月曆匯出失敗，請再試一次", "error");
    } finally {
      setIsExportingCalendar(false);
    }
  }, [activeWorkspace?.name, calendarMonth, calendarYear, isExportingCalendar, showToast]);

  const currentYear = new Date().getFullYear();
  const yearOptions = [];
  for (let y = 2026; y <= 2126; y++) yearOptions.push(y);

  const minuteOptions = [];
  for (let i = 0; i < 60; i++) minuteOptions.push(String(i).padStart(2, "0"));

  // Loading state
  if (
    !currentUser &&
    (loginBandsQuery.isLoading || localSessionQuery.isLoading)
  ) {
    return (
      <div
        className="min-h-screen"
        style={{
          background: "linear-gradient(135deg, #FFF8E1 0%, #FFF3CD 100%)",
        }}
      >
        {/* Skeleton Header */}
        <div
          className="sticky top-0 z-40 px-3 sm:px-4 py-2 sm:py-3 shadow-sm"
          style={{
            background: "linear-gradient(135deg, #F4D03F 0%, #D4A017 100%)",
          }}
        >
          <div className="flex items-center justify-between max-w-4xl mx-auto">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-white/30 animate-pulse" />
              <div className="w-24 h-5 bg-white/30 rounded animate-pulse" />
            </div>
            <div className="flex gap-2">
              <div className="w-16 h-7 bg-white/30 rounded-full animate-pulse" />
              <div className="w-16 h-7 bg-white/30 rounded-full animate-pulse" />
            </div>
          </div>
        </div>
        {/* Skeleton Calendar Grid */}
        <div className="max-w-4xl mx-auto px-3 sm:px-4 py-4">
          {/* Month navigation skeleton */}
          <div className="flex items-center justify-between mb-4">
            <div className="w-8 h-8 bg-amber-200 rounded-full animate-pulse" />
            <div className="w-32 h-7 bg-amber-200 rounded animate-pulse" />
            <div className="w-8 h-8 bg-amber-200 rounded-full animate-pulse" />
          </div>
          {/* Day headers */}
          <div className="grid grid-cols-7 gap-1 mb-2">
            {["日", "一", "二", "三", "四", "五", "六"].map(d => (
              <div
                key={d}
                className="text-center text-xs font-medium text-amber-700 py-1"
              >
                {d}
              </div>
            ))}
          </div>
          {/* Calendar cells skeleton */}
          {[0, 1, 2, 3, 4].map(row => (
            <div key={row} className="grid grid-cols-7 gap-1 mb-1">
              {[0, 1, 2, 3, 4, 5, 6].map(col => (
                <div
                  key={col}
                  className="aspect-square rounded-lg bg-white/60 animate-pulse"
                  style={{ animationDelay: `${(row * 7 + col) * 30}ms` }}
                />
              ))}
            </div>
          ))}
        </div>
        {/* Loading text */}
        <div className="text-center mt-2">
          <p className="text-amber-700 text-sm animate-pulse">載入中...</p>
        </div>
      </div>
    );
  }

  // ============================================
  // RENDER
  // ============================================
  return (
    <div
      className="min-h-screen relative"
      style={{
        background: "linear-gradient(135deg, #FFF8E1 0%, #FFF3CD 100%)",
      }}
    >
      {/* Notification Bar */}
      <PWAInstallPrompt />

      {/* Setup Modal */}
      {showSetupModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[900] p-2 sm:p-4 backdrop-blur-sm overflow-y-auto">
          <div className="glass-panel rounded-lg sm:rounded-xl md:rounded-2xl w-full max-w-xs sm:max-w-sm md:max-w-md p-3 sm:p-4 md:p-6 modal-enter shadow-2xl my-2 sm:my-4 mx-auto">
            <div className="text-center mb-3 sm:mb-4 md:mb-6">
              <div className="w-12 h-12 sm:w-16 sm:h-16 md:w-20 md:h-20 mx-auto mb-2 sm:mb-3 md:mb-4">
                <img
                  src="/logo.png"
                  alt="慢半拍 Logo"
                  className="w-full h-full object-contain"
                />
              </div>
              <h2 className="text-lg sm:text-xl md:text-2xl font-bold text-gray-800">
                首次設定
              </h2>
              <p className="text-gray-500 text-xs sm:text-xs md:text-sm mt-1">
                請設定主管密碼以開始使用系統
              </p>
            </div>
            <form
              onSubmit={handleSetup}
              className="space-y-2 sm:space-y-3 md:space-y-4"
            >
              <div className="bg-amber-50 border border-amber-200 rounded-lg sm:rounded-xl p-2 sm:p-3 mb-2 sm:mb-3 md:mb-4">
                <p className="text-amber-800 font-medium text-xs sm:text-sm mb-0.5 sm:mb-1">
                  主管密碼已設定
                </p>
                <p className="text-amber-700 text-xs">
                  默認主管密碼為：<strong>admin</strong>
                </p>
              </div>
              <div className="pt-2 sm:pt-3 border-t border-gray-200">
                <label className="block text-xs sm:text-sm font-medium text-gray-700 mb-1.5 sm:mb-2">
                  新增第一位成員（可選）
                </label>
                <div className="grid grid-cols-2 gap-2 sm:gap-3">
                  <input
                    type="text"
                    value={setupFirstName}
                    onChange={e => setSetupFirstName(e.target.value)}
                    className="px-2.5 sm:px-3 py-1.5 sm:py-2 border border-gray-300 rounded-lg sm:rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-xs sm:text-sm"
                    placeholder="成員名稱"
                  />
                  <input
                    type="text"
                    value={setupFirstInstrument}
                    onChange={e => setSetupFirstInstrument(e.target.value)}
                    className="px-2.5 sm:px-3 py-1.5 sm:py-2 border border-gray-300 rounded-lg sm:rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-xs sm:text-sm"
                    placeholder="職位/樂器"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full mt-1 sm:mt-2 band-gradient text-white py-2.5 sm:py-3 rounded-lg sm:rounded-xl hover:shadow-lg transition-all font-medium text-xs sm:text-sm"
              >
                <i className="fas fa-rocket mr-1 sm:mr-2" />
                完成設定
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Login Modal */}
      {showLoginModal && !currentUser && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[900] p-2 sm:p-4 backdrop-blur-sm overflow-y-auto">
          <div className="glass-panel rounded-lg sm:rounded-xl md:rounded-2xl w-full max-w-xs sm:max-w-sm md:max-w-md p-3 sm:p-4 md:p-6 modal-enter shadow-2xl my-2 sm:my-4 mx-auto">
            <div className="flex mb-2 sm:mb-3 md:mb-5 border-b border-gray-200">
              <button
                onClick={() => {
                  setLoginTab("member");
                  setLoginError(null);
                }}
                className={`flex-1 pb-1.5 sm:pb-2 md:pb-3 text-xs sm:text-sm md:text-base font-medium transition-all ${loginTab === "member" ? "border-b-2 border-amber-500 text-amber-700" : "text-gray-500 hover:text-gray-700"}`}
              >
                <i className="fas fa-user mr-0.5 sm:mr-1 md:mr-2" />
                <span>成員登入</span>
              </button>
              <button
                onClick={() => {
                  setLoginTab("vice-admin");
                  setLoginError(null);
                }}
                className={`flex-1 pb-1.5 sm:pb-2 md:pb-3 text-xs sm:text-sm md:text-base font-medium transition-all ${loginTab === "vice-admin" ? "border-b-2 border-amber-500 text-amber-700" : "text-gray-500 hover:text-gray-700"}`}
              >
                <i className="fas fa-star mr-0.5 sm:mr-1 md:mr-2" />
                <span>副主席</span>
              </button>
              <button
                onClick={() => {
                  setLoginTab("admin");
                  setLoginError(null);
                }}
                className={`flex-1 pb-1.5 sm:pb-2 md:pb-3 text-xs sm:text-sm md:text-base font-medium transition-all ${loginTab === "admin" ? "border-b-2 border-amber-500 text-amber-700" : "text-gray-500 hover:text-gray-700"}`}
              >
                <i className="fas fa-crown mr-0.5 sm:mr-1 md:mr-2" />
                <span>主管登入</span>
              </button>
            </div>

            {loginTab === "member" ? (
              <form
                onSubmit={handleMemberLoginSubmit}
                className="space-y-2 sm:space-y-3 md:space-y-4"
              >
                {loginError && (
                  <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-medium leading-5 text-red-700">
                    <i className="fas fa-exclamation-circle mr-2" />
                    {loginError}
                  </div>
                )}
                <div>
                  <label htmlFor="member-login-name" className="block text-sm sm:text-base md:text-lg font-medium text-gray-700 mb-1.5 sm:mb-2">
                    姓名
                  </label>
                  <input
                    id="member-login-name"
                    type="text"
                    required
                    autoComplete="username"
                    value={memberLoginState?.memberName ?? ""}
                    aria-invalid={Boolean(loginError && !(memberLoginState?.memberName ?? "").trim())}
                    aria-describedby="member-login-name-error"
                    onChange={e => {
                      setLoginError(null);
                      setMemberLoginState(prev => ({
                        memberName: e.target.value,
                        password: prev?.password ?? "",
                      }));
                    }}
                    className="w-full px-3 sm:px-4 py-2.5 sm:py-3 border border-gray-300 rounded-lg sm:rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-sm sm:text-base md:text-lg"
                    placeholder="輸入姓名"
                  />
                  {loginError && !(memberLoginState?.memberName ?? "").trim() && <p id="member-login-name-error" className="mt-1 text-sm text-red-600">請輸入姓名</p>}
                </div>
                <div>
                  <label htmlFor="member-login-password" className="block text-sm sm:text-base md:text-lg font-medium text-gray-700 mb-1.5 sm:mb-2">
                    密碼
                  </label>
                  <input
                    id="member-login-password"
                    type={memberPasswordVisible ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={memberLoginState?.password ?? ""}
                    aria-invalid={Boolean(loginError && !(memberLoginState?.password ?? "").trim())}
                    aria-describedby="member-login-password-error"
                    onChange={e => {
                      setLoginError(null);
                      setMemberLoginState(prev => ({
                        memberName: prev?.memberName ?? "",
                        password: e.target.value,
                      }));
                    }}
                    className="w-full px-3 sm:px-4 py-2.5 sm:py-3 border border-gray-300 rounded-lg sm:rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-sm sm:text-base md:text-lg"
                    placeholder="輸入密碼"
                  />
                  {loginError && !(memberLoginState?.password ?? "").trim() && <p id="member-login-password-error" className="mt-1 text-sm text-red-600">請輸入密碼</p>}
                </div>
                <button
                  type="button"
                  onClick={() => setMemberPasswordVisible(value => !value)}
                  aria-pressed={memberPasswordVisible}
                  aria-label={memberPasswordVisible ? "隱藏密碼" : "顯示密碼"}
                  className="text-sm text-amber-700 hover:text-amber-900"
                >
                  <i className={`fas ${memberPasswordVisible ? "fa-eye-slash" : "fa-eye"} mr-1`} />
                  {memberPasswordVisible ? "隱藏密碼" : "顯示密碼"}
                </button>
                <button
                  type="submit"
                  disabled={verifyMemberPasswordMutation.isPending}
                  className="w-full band-gradient text-white py-2.5 sm:py-3 md:py-4 rounded-lg sm:rounded-xl hover:shadow-lg transition-all font-medium text-sm sm:text-base md:text-lg disabled:opacity-60"
                >
                  <i className="fas fa-sign-in-alt mr-1 sm:mr-2" />
                  {verifyMemberPasswordMutation.isPending ? "登入中…" : "登入"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowLoginModal(false);
                    setShowRegisterModal(true);
                  }}
                  className="w-full py-2.5 sm:py-3 border-2 border-dashed border-amber-300 text-amber-700 rounded-lg sm:rounded-xl hover:bg-amber-50 transition-all text-sm sm:text-base font-medium"
                >
                  <i className="fas fa-user-plus mr-1 sm:mr-2" />
                  新成員註冊
                </button>
              </form>
            ) : loginTab === "vice-admin" ? (
              <form
                onSubmit={handleViceAdminLogin}
                className="space-y-2 sm:space-y-3 md:space-y-4"
              >
                <div>
                  <label htmlFor="vice-login-band" className="block text-sm sm:text-base md:text-lg font-medium text-gray-700 mb-1.5 sm:mb-2">
                    選擇樂隊
                  </label>
                  <select
                    id="vice-login-band"
                    value={loginBandSelected && loginBandId > 0 ? String(loginBandId) : ""}
                    onChange={e => handleLoginBandChange(Number(e.target.value))}
                    aria-invalid={Boolean(loginError && (!loginBandSelected || loginBandId <= 0))}
                    className="w-full px-3 sm:px-4 py-2.5 sm:py-3 border border-amber-300 rounded-lg sm:rounded-xl bg-white text-gray-800 focus:ring-2 focus:ring-amber-400 outline-none text-sm sm:text-base md:text-lg"
                    disabled={loginBandsQuery.isLoading || (loginBandsQuery.data ?? []).length === 0}
                  >
                    <option value="" disabled hidden>選擇樂隊</option>
                    {(loginBandsQuery.data ?? []).map(band => (
                      <option key={band.id} value={band.id}>{band.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm sm:text-base md:text-lg font-medium text-gray-700 mb-1.5 sm:mb-2">
                    副主席密碼
                  </label>
                  <input
                    type="password"
                    required
                    value={viceAdminLoginPassword}
                    onChange={e => setViceAdminLoginPassword(e.target.value)}
                    aria-invalid={Boolean(loginError && !viceAdminLoginPassword.trim())}
                    className="w-full px-3 sm:px-4 py-2.5 sm:py-3 border border-gray-300 rounded-lg sm:rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-sm sm:text-base md:text-lg"
                    placeholder="輸入副主席密碼"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full band-gradient text-white py-2.5 sm:py-3 md:py-4 rounded-lg sm:rounded-xl hover:shadow-lg transition-all font-medium text-sm sm:text-base md:text-lg"
                >
                  <i className="fas fa-sign-in-alt mr-1 sm:mr-2" />
                  登入
                </button>
              </form>
            ) : (
              <form
                onSubmit={handleAdminLogin}
                className="space-y-2 sm:space-y-3 md:space-y-4"
              >
                <div>
                  <label className="block text-sm sm:text-base md:text-lg font-medium text-gray-700 mb-1.5 sm:mb-2">
                    主管密碼
                  </label>
                  <input
                    type="password"
                    required
                    value={adminLoginPassword}
                    onChange={e => setAdminLoginPassword(e.target.value)}
                    className="w-full px-3 sm:px-4 py-2.5 sm:py-3 border border-gray-300 rounded-lg sm:rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-sm sm:text-base md:text-lg"
                    placeholder="輸入主管密碼"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full band-gradient text-white py-2.5 sm:py-3 md:py-4 rounded-lg sm:rounded-xl hover:shadow-lg transition-all font-medium text-sm sm:text-base md:text-lg"
                >
                  <i className="fas fa-sign-in-alt mr-1 sm:mr-2" />
                  登入
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Register Modal */}
      {showRegisterModal && !currentUser && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[900] p-2 sm:p-4 backdrop-blur-sm overflow-y-auto">
          <div className="glass-panel rounded-lg sm:rounded-xl md:rounded-2xl w-full max-w-xs sm:max-w-sm md:max-w-md p-3 sm:p-4 md:p-6 modal-enter shadow-2xl my-2 sm:my-4 mx-auto max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-2 sm:mb-3 md:mb-5 sticky top-0 bg-white/90 backdrop-blur-sm -mx-3 sm:-mx-4 md:-mx-6 px-3 sm:px-4 md:px-6 py-2 sm:py-3">
              <h3 className="text-lg sm:text-xl md:text-2xl font-bold text-gray-800">
                新成員註冊
              </h3>
              <button
                onClick={() => {
                  setShowRegisterModal(false);
                  setShowLoginModal(true);
                }}
                className="text-gray-400 hover:text-gray-600 text-base sm:text-lg md:text-xl flex-shrink-0"
              >
                ✗
              </button>
            </div>
            <form
              onSubmit={handleRegister}
              className="space-y-2 sm:space-y-3 md:space-y-4 px-0.5"
            >
              <div>
                <label className="block text-sm sm:text-base md:text-lg font-medium text-gray-700 mb-1.5 sm:mb-2">
                  名稱 <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={regName}
                  aria-invalid={Boolean(formErrors.regName)}
                  aria-describedby="register-name-error"
                  onChange={e => {
                    setRegName(e.target.value);
                    setFormErrors(prev => ({ ...prev, regName: "" }));
                  }}
                  className="w-full px-3 sm:px-4 py-2 sm:py-2.5 md:py-3 border border-gray-300 rounded-lg sm:rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-sm sm:text-base md:text-lg"
                  placeholder="輸入名稱"
                />
                {formErrors.regName && <p id="register-name-error" className="mt-1 text-sm text-red-600">{formErrors.regName}</p>}
              </div>
              <div>
                <label className="block text-sm sm:text-base md:text-lg font-medium text-gray-700 mb-1.5 sm:mb-2">
                  職位/樂器
                </label>
                <input
                  type="text"
                  value={regInstrument}
                  onChange={e => setRegInstrument(e.target.value)}
                  className="w-full px-3 sm:px-4 py-2 sm:py-2.5 md:py-3 border border-gray-300 rounded-lg sm:rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-sm sm:text-base md:text-lg"
                  placeholder="例如：結他手、鼓手"
                />
              </div>
              <div>
                <label className="block text-sm sm:text-base md:text-lg font-medium text-gray-700 mb-1.5 sm:mb-2">
                  選擇頭像顏色
                </label>
                <div className="flex max-w-full flex-wrap gap-2 sm:gap-2.5">
                  {MEMBER_COLORS.map(color => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setSelectedRegColor(color)}
                      aria-label={`選擇${color}色`}
                      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full ${COLOR_MAP[color]} transition-all ${selectedRegColor === color ? "ring-2 ring-offset-1 sm:ring-offset-2 ring-amber-400" : ""}`}
                    />
                  ))}
                  <label className={`relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-2 border-dashed border-amber-500 bg-white text-amber-700 ${selectedRegColor.startsWith("#") ? "ring-2 ring-offset-1 ring-amber-400" : ""}`} title="自訂顏色（調色盤）">
                    <i className="fas fa-palette text-xs" />
                    <input
                      type="color"
                      value={selectedRegColor.startsWith("#") ? selectedRegColor : "#f59e0b"}
                      onChange={e => setSelectedRegColor(e.target.value)}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      aria-label="自訂顏色（調色盤）"
                    />
                  </label>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <div
                    className={`flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full text-lg font-bold text-white shadow-sm ${selectedRegAvatar ? "bg-gray-100" : (COLOR_MAP[selectedRegColor] || "bg-amber-500")}`}
                    style={!selectedRegAvatar && selectedRegColor.startsWith("#") ? { backgroundColor: selectedRegColor } : undefined}
                  >
                    {selectedRegAvatar ? <img src={selectedRegAvatar} alt="頭像預覽" className="h-full w-full object-cover" /> : (regName.trim().charAt(0) || "?")}
                  </div>
                  <label className="cursor-pointer rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100">
                    <i className="fas fa-image mr-1.5" />
                    {isAvatarProcessing ? "處理圖片中…" : "上傳自訂頭像圖片"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      disabled={isAvatarProcessing}
                      onChange={e => {
                        void handleRegisterAvatarChange(e.target.files?.[0]);
                        e.currentTarget.value = "";
                      }}
                      className="hidden"
                    />
                  </label>
                  {selectedRegAvatar && (
                    <button type="button" onClick={() => setSelectedRegAvatar(null)} className="text-sm text-red-600 underline underline-offset-2">
                      清除圖片
                    </button>
                  )}
                </div>
                <p className="mt-1 text-xs text-gray-500">圖片會自動置中裁切為 200×200px，並壓縮至 100KB 以內。</p>
              </div>
              <div>
                <label className="block text-sm sm:text-base md:text-lg font-medium text-gray-700 mb-1.5 sm:mb-2">
                  密碼 <span className="text-red-500">*</span>
                </label>
                <input
                  type="password"
                  required
                  value={regPassword}
                  aria-invalid={Boolean(formErrors.regPassword)}
                  aria-describedby="register-password-error"
                  onChange={e => {
                    setRegPassword(e.target.value);
                    setFormErrors(prev => ({ ...prev, regPassword: "" }));
                  }}
                  className="w-full px-3 sm:px-4 py-2 sm:py-2.5 md:py-3 border border-gray-300 rounded-lg sm:rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-sm sm:text-base md:text-lg"
                  placeholder="最少4個字元"
                  minLength={4}
                />
                {formErrors.regPassword && <p id="register-password-error" className="mt-1 text-sm text-red-600">{formErrors.regPassword}</p>}
              </div>
              <div>
                <label className="block text-sm sm:text-base md:text-lg font-medium text-gray-700 mb-1.5 sm:mb-2">
                  確認密碼 <span className="text-red-500">*</span>
                </label>
                <input
                  type="password"
                  required
                  value={regConfirm}
                  aria-invalid={Boolean(formErrors.regConfirm)}
                  aria-describedby="register-confirm-error"
                  onChange={e => {
                    setRegConfirm(e.target.value);
                    setFormErrors(prev => ({ ...prev, regConfirm: "" }));
                  }}
                  className="w-full px-3 sm:px-4 py-2 sm:py-2.5 md:py-3 border border-gray-300 rounded-lg sm:rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-sm sm:text-base md:text-lg"
                  placeholder="再次輸入密碼"
                />
                {formErrors.regConfirm && <p id="register-confirm-error" className="mt-1 text-sm text-red-600">{formErrors.regConfirm}</p>}
              </div>
              <button
                type="submit"
                className="w-full band-gradient text-white py-2.5 sm:py-3 md:py-4 rounded-lg sm:rounded-xl hover:shadow-lg transition-all font-medium text-sm sm:text-base md:text-lg mt-2 sm:mt-3 md:mt-4"
              >
                <i className="fas fa-user-plus mr-1 sm:mr-2" />
                完成註冊
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Event Modal */}
      {showEventModal && currentUser && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[900] p-2 sm:p-4 overflow-y-auto">
          <div className="glass-panel rounded-xl sm:rounded-2xl w-full max-w-xs sm:max-w-sm md:max-w-2xl lg:max-w-3xl p-3 sm:p-4 md:p-6 modal-enter shadow-2xl my-2 sm:my-4 md:my-8 max-h-[90vh] overflow-y-auto" style={{ paddingBottom: "calc(8rem + env(safe-area-inset-bottom))" }}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3 sm:mb-5">
              <h3 className="text-xl sm:text-2xl md:text-3xl font-bold text-gray-800 truncate min-w-0 flex-1">
                {eventModalMode === "add"
                  ? "新增活動"
                  : eventModalMode === "edit"
                    ? "編輯活動"
                    : "活動詳情"}
              </h3>
              <div className="flex items-center gap-2 ml-2 flex-shrink-0">
                {eventModalMode === "view" &&
                  hasPermission("events.edit") &&
                  selectedEvent &&
                  !hasEventStartTimePassed(selectedEvent) && (
                    <button
                      onClick={() =>
                        selectedEvent && openEventEditModal(selectedEvent.id)
                      }
                      className="text-sm sm:text-base bg-amber-50 text-amber-700 hover:bg-amber-100 px-3 py-2 rounded-lg transition-all font-medium flex items-center gap-1"
                    >
                      <i className="fas fa-edit text-xs" />
                      編輯
                    </button>
                  )}
                <button
                  onClick={() => setShowEventModal(false)}
                  className="text-gray-400 hover:text-gray-600 text-lg sm:text-xl"
                >
                  ✕
                </button>
              </div>
            </div>

            {eventModalMode === "view" &&
              hasPermission("notifications.send") &&
              selectedEvent && (
                <div className="mb-4 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-green-50 border-b border-green-200">
                  <p className="text-sm sm:text-base text-green-700 font-medium mb-2 flex items-center gap-1">
                    <i className="fab fa-whatsapp" />
                    發送 WhatsApp 通知
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      onClick={() => handleOpenWhatsAppNotification("reminder")}
                      className="flex-1 bg-green-500 text-white py-3 rounded-lg hover:bg-green-600 transition-all font-medium text-base flex items-center justify-center gap-1.5"
                    >
                      <i className="fas fa-bell text-xs" />
                      活動前提醒
                    </button>
                    <button
                      onClick={() => handleOpenWhatsAppNotification("summary")}
                      className="flex-1 bg-teal-500 text-white py-3 rounded-lg hover:bg-teal-600 transition-all font-medium text-base flex items-center justify-center gap-1.5"
                    >
                      <i className="fas fa-list-check text-xs" />
                      出席狀態摘要
                    </button>
                  </div>
                </div>
              )}

            {eventModalMode !== "view" ? (
              <form onSubmit={handleSaveEvent} className="space-y-4">
                <div>
                  <label className="block text-base sm:text-lg font-medium text-gray-700 mb-2">
                    活動名稱 <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={eventTitle}
                    aria-invalid={Boolean(formErrors.eventTitle)}
                    aria-describedby="event-title-error"
                    onChange={e => {
                      setEventTitle(e.target.value);
                      setFormErrors(prev => ({ ...prev, eventTitle: "" }));
                    }}
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-base sm:text-lg"
                  />
                  {formErrors.eventTitle && <p id="event-title-error" className="mt-1 text-sm text-red-600">{formErrors.eventTitle}</p>}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  <div>
                    <label className="block text-base sm:text-lg font-medium text-gray-700 mb-2">
                      日期 <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={eventDate}
                      aria-invalid={Boolean(formErrors.eventDate)}
                      aria-describedby="event-date-error"
                      onChange={e => {
                        setEventDate(e.target.value);
                        checkDateHolidayFor(e.target.value);
                        setFormErrors(prev => ({ ...prev, eventDate: "" }));
                      }}
                      className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-base sm:text-lg"
                    />
                    {formErrors.eventDate && <p id="event-date-error" className="mt-1 text-sm text-red-600">{formErrors.eventDate}</p>}
                    {dateHolidayWarning && (
                      <p className="text-sm sm:text-base text-amber-600 mt-1">
                        <i className="fas fa-exclamation-triangle mr-1" />
                        此日期為香港公眾假期：{dateHolidayWarning}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-base sm:text-lg font-medium text-gray-700 mb-2">
                      類型
                    </label>
                    <CustomPopoverDropdown
                      value={eventType}
                      onValueChange={value => setEventType(value as BandEvent["type"])}
                      options={[
                        { value: "rehearsal", label: "🎸 排練" },
                        { value: "performance", label: "🎤 演出" },
                        { value: "meeting", label: "📋 會議" },
                        { value: "other", label: "📌 其他" },
                      ]}
                      buttonClassName="w-full px-4 py-3 text-base sm:text-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  <div>
                    <label className="block text-sm sm:text-base md:text-lg font-medium text-gray-700 mb-2 sm:mb-3">
                      開始時間 <span className="text-red-500">*</span>
                    </label>
                    <div className="flex items-center gap-1 sm:gap-1.5 bg-gray-50 p-1.5 sm:p-2 rounded-lg sm:rounded-xl border border-gray-200 overflow-x-auto">
                      <div className="flex flex-col items-center flex-shrink-0">
                        <label className="text-xs text-gray-500 mb-0.5">
                          時
                        </label>
                        <CustomPopoverDropdown
                          value={startHour}
                          onValueChange={setStartHour}
                          options={[{ value: "", label: "--" }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(h => ({ value: String(h), label: String(h).padStart(2, "0") }))]}
                          buttonClassName="time-select w-14 sm:w-16 px-2 text-sm sm:text-base"
                        />
                      </div>
                      <span className="text-gray-400 pt-3 sm:pt-5 text-sm sm:text-lg flex-shrink-0">
                        :
                      </span>
                      <div className="flex flex-col items-center flex-shrink-0">
                        <label className="text-xs sm:text-sm text-gray-500 mb-0.5">
                          分
                        </label>
                        <CustomPopoverDropdown
                          value={startMinute}
                          onValueChange={setStartMinute}
                          options={[{ value: "", label: "--" }, ...minuteOptions.map(m => ({ value: m, label: m }))]}
                          buttonClassName="time-select w-14 sm:w-16 px-2 text-sm sm:text-base"
                        />
                      </div>
                      <div className="flex flex-col items-center flex-shrink-0">
                        <label className="text-xs sm:text-sm text-gray-500 mb-0.5">
                          時段
                        </label>
                        <CustomPopoverDropdown
                          value={startAmpm}
                          onValueChange={setStartAmpm}
                          options={[{ value: "pending", label: "待定" }, { value: "上午", label: "上午" }, { value: "下午", label: "下午" }, { value: "晚上", label: "晚上" }]}
                          buttonClassName="time-select w-16 sm:w-20 bg-amber-50 font-medium text-sm sm:text-base"
                        />
                      </div>
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm sm:text-base md:text-lg font-medium text-gray-700 mb-2 sm:mb-3">
                      結束時間 <span className="text-red-500">*</span>
                    </label>
                    <div className="flex items-center gap-1 sm:gap-1.5 bg-gray-50 p-1.5 sm:p-2 rounded-lg sm:rounded-xl border border-gray-200 overflow-x-auto">
                      <div className="flex flex-col items-center flex-shrink-0">
                        <label className="text-xs text-gray-500 mb-0.5">
                          時
                        </label>
                        <CustomPopoverDropdown
                          value={endHour}
                          onValueChange={setEndHour}
                          options={[{ value: "", label: "--" }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(h => ({ value: String(h), label: String(h).padStart(2, "0") }))]}
                          buttonClassName="time-select w-14 sm:w-16 px-2 text-sm sm:text-base"
                        />
                      </div>
                      <span className="text-gray-400 pt-3 sm:pt-5 text-sm sm:text-lg flex-shrink-0">
                        :
                      </span>
                      <div className="flex flex-col items-center flex-shrink-0">
                        <label className="text-xs sm:text-sm text-gray-500 mb-0.5">
                          分
                        </label>
                        <CustomPopoverDropdown
                          value={endMinute}
                          onValueChange={setEndMinute}
                          options={[{ value: "", label: "--" }, ...minuteOptions.map(m => ({ value: m, label: m }))]}
                          buttonClassName="time-select w-14 sm:w-16 px-2 text-sm sm:text-base"
                        />
                      </div>
                      <div className="flex flex-col items-center flex-shrink-0">
                        <label className="text-xs sm:text-sm text-gray-500 mb-0.5">
                          時段
                        </label>
                        <CustomPopoverDropdown
                          value={endAmpm}
                          onValueChange={setEndAmpm}
                          options={[{ value: "pending", label: "待定" }, { value: "上午", label: "上午" }, { value: "下午", label: "下午" }, { value: "晚上", label: "晚上" }]}
                          buttonClassName="time-select w-16 sm:w-20 bg-amber-50 font-medium text-sm sm:text-base"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-base sm:text-lg font-medium text-gray-700 mb-2">
                    地點 <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={eventLocation}
                    aria-invalid={Boolean(formErrors.eventLocation)}
                    aria-describedby="event-location-error"
                    onChange={e => {
                      setEventLocation(e.target.value);
                      setFormErrors(prev => ({ ...prev, eventLocation: "" }));
                    }}
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-base sm:text-lg"
                  />
                  {formErrors.eventLocation && <p id="event-location-error" className="mt-1 text-sm text-red-600">{formErrors.eventLocation}</p>}
                </div>
                <div>
                  <label className="block text-base sm:text-lg font-medium text-gray-700 mb-2">
                    備註
                  </label>
                  <textarea
                    rows={3}
                    value={eventNotes}
                    onChange={e => setEventNotes(e.target.value)}
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-base sm:text-lg resize-none"
                  />
                </div>
                {eventModalMode === "add" && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 sm:p-4 min-w-0">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                      <label className="text-base sm:text-lg font-medium text-amber-800">
                        <i className="fas fa-redo mr-2 text-amber-600" />
                        重複活動
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <span className="text-sm sm:text-base text-gray-600">
                          啟用重複
                        </span>
                        <div
                          onClick={() => {
                            const nextEnabled = !repeatEnabled;
                            setRepeatEnabled(nextEnabled);
                            setShowDatePicker(false);
                            if (!nextEnabled) {
                              setSelectedRepeatDates(new Set());
                              setExtraRepeatDates([]);
                            }
                          }}
                          className={`w-10 h-5 rounded-full transition-colors cursor-pointer relative ${
                            repeatEnabled ? "bg-amber-500" : "bg-gray-300"
                          }`}
                        >
                          <div
                            className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${
                              repeatEnabled
                                ? "translate-x-5"
                                : "translate-x-0.5"
                            }`}
                          />
                        </div>
                      </label>
                    </div>
                    {repeatEnabled && (
                      <div className="space-y-2">
                        <p className="text-sm sm:text-base text-amber-700 mb-2">
                          <i className="fas fa-info-circle mr-1" />
                          除上方日期外，選擇其他重複活動的日期
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            const initialDates = extraRepeatDates.filter(
                              d => d && d !== eventDate
                            );
                            setSelectedRepeatDates(new Set(initialDates));
                            const [year, month] = eventDate.split("-").map(Number);
                            if (year && month) {
                              setDatePickerYear(year);
                              setDatePickerMonth(month - 1);
                            }
                            setShowDatePicker(!showDatePicker);
                          }}
                          className="w-full px-3 py-2 border border-amber-200 rounded-lg bg-white text-amber-700 hover:bg-amber-50 transition-colors text-sm font-medium"
                        >
                          <i className="fas fa-calendar mr-2" />
                          {selectedRepeatDates.size > 0
                            ? `已選擇 ${selectedRepeatDates.size} 個日期`
                            : "點擊選擇日期"}
                        </button>
                        {extraRepeatDates.map((d, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <input
                              type="date"
                              value={d}
                              onChange={e => {
                                const updated = [...extraRepeatDates];
                                updated[idx] = e.target.value;
                                setExtraRepeatDates(updated);
                                setSelectedRepeatDates(
                                  new Set(updated.filter(d => d && d !== eventDate)),
                                );
                              }}
                              className="flex-1 px-3 py-1.5 border border-amber-200 rounded-lg focus:ring-2 focus:ring-amber-400 outline-none text-sm bg-white"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const updated = extraRepeatDates.filter(
                                  (_, i) => i !== idx
                                );
                                setExtraRepeatDates(
                                  updated.length > 0 ? updated : [""]
                                );
                                setSelectedRepeatDates(
                                  new Set(updated.filter(d => d && d !== eventDate)),
                                );
                              }}
                              className="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            >
                              <i className="fas fa-times" />
                            </button>
                          </div>
                        ))}

                      </div>
                    )}
                  </div>
                )}
                {showDatePicker && repeatEnabled && (
                  <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-[60] p-2 sm:p-4">
                    <div className="bg-white rounded-xl shadow-xl p-4 sm:p-6 max-w-sm w-full max-h-[80vh] overflow-y-auto">
                      <div className="flex items-center justify-between mb-4">
                        <h4 className="text-lg sm:text-xl font-bold text-gray-800">選擇重複日期</h4>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRepeatDates(
                              new Set(extraRepeatDates.filter(d => d && d !== eventDate)),
                            );
                            setShowDatePicker(false);
                          }}
                          className="text-gray-400 hover:text-gray-600 text-xl"
                        >
                          ✕
                        </button>
                      </div>
                      <div className="flex items-center justify-between mb-3">
                        <button
                          type="button"
                          onClick={() => {
                            if (datePickerMonth === 0) {
                              setDatePickerMonth(11);
                              setDatePickerYear(y => y - 1);
                            } else {
                              setDatePickerMonth(m => m - 1);
                            }
                          }}
                          className="px-2 py-1 text-gray-600 hover:bg-gray-100 rounded"
                        >
                          <i className="fas fa-chevron-left" />
                        </button>
                        <span className="text-sm font-medium text-gray-700">
                          {datePickerYear}年 {datePickerMonth + 1}月
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (datePickerMonth === 11) {
                              setDatePickerMonth(0);
                              setDatePickerYear(y => y + 1);
                            } else {
                              setDatePickerMonth(m => m + 1);
                            }
                          }}
                          className="px-2 py-1 text-gray-600 hover:bg-gray-100 rounded"
                        >
                          <i className="fas fa-chevron-right" />
                        </button>
                      </div>
                      <div className="grid grid-cols-7 gap-1 mb-4">
                        {['日', '一', '二', '三', '四', '五', '六'].map(day => (
                          <div key={day} className="text-center text-xs font-bold text-gray-600 py-1">
                            {day}
                          </div>
                        ))}
                        {Array.from(
                          {
                            length:
                              new Date(datePickerYear, datePickerMonth, 1).getDay() +
                              new Date(datePickerYear, datePickerMonth + 1, 0).getDate(),
                          },
                          (_, index) => {
                            const firstDay = new Date(datePickerYear, datePickerMonth, 1).getDay();
                            const day = index - firstDay + 1;
                            if (day < 1) {
                              return <div key={`empty-${index}`} className="aspect-square" />;
                            }
                            const dateStr = `${datePickerYear}-${String(datePickerMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                            const isSelected = selectedRepeatDates.has(dateStr);
                            const isMainDate = dateStr === eventDate;
                            return (
                              <button
                                key={dateStr}
                                type="button"
                                disabled={isMainDate}
                                onClick={() => {
                                  if (isMainDate) return;
                                  setSelectedRepeatDates(prev =>
                                    toggleRepeatDate(prev, dateStr, eventDate),
                                  );
                                }}
                                className={`aspect-square rounded text-sm font-medium transition-colors ${
                                  isMainDate
                                    ? "bg-gray-100 text-gray-400 cursor-not-allowed"
                                    : isSelected
                                      ? "bg-amber-500 text-white hover:bg-amber-600"
                                      : "bg-gray-50 text-gray-700 hover:bg-gray-100"
                                }`}
                              >
                                {day}
                              </button>
                            );
                          }
                        )}
                      </div>
                      <div className="flex gap-2 pt-3 border-t">
                        <button
                          type="button"
                          onClick={() => {
                            const dates = commitRepeatDates(
                              selectedRepeatDates,
                              eventDate,
                            );
                            setExtraRepeatDates(dates);
                            setShowDatePicker(false);
                          }}
                          className="flex-1 px-4 py-2 bg-amber-500 text-white rounded-lg hover:bg-amber-600 transition-colors font-medium text-sm"
                        >
                          確定
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRepeatDates(
                              new Set(extraRepeatDates.filter(d => d && d !== eventDate)),
                            );
                            setShowDatePicker(false);
                          }}
                          className="flex-1 px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors font-medium text-sm"
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  <button
                    type="submit"
                    className="flex-1 band-gradient text-white py-2.5 rounded-xl hover:shadow-lg transition-all font-medium text-sm"
                  >
                    <i className="fas fa-save mr-2" />
                    {eventModalMode === "add" &&
                    repeatEnabled &&
                    extraRepeatDates.filter(d => d && d !== eventDate).length >
                      0
                      ? `創建 ${1 + extraRepeatDates.filter(d => d && d !== eventDate).length} 個活動`
                      : "儲存活動"}
                  </button>
                  {eventModalMode === "edit" && hasPermission("events.delete") && (
                    <button
                      type="button"
                      onClick={handleDeleteEvent}
                      className="px-4 py-2.5 bg-red-50 text-red-600 rounded-xl hover:bg-red-100 transition-all font-medium text-sm border border-red-200"
                    >
                      <i className="fas fa-trash-alt mr-2" />
                      刪除
                    </button>
                  )}
                </div>
              </form>
            ) : (
              selectedEvent && (
                <div>
                  <div className="bg-gray-50 rounded-xl p-4 mb-5">
                    <div className="flex items-center gap-2 mb-3 flex-wrap">
                      <span
                        className={`px-3 py-1 rounded-full text-xs font-bold ${TYPE_CONFIG[selectedEvent.type].color}`}
                      >
                        {TYPE_CONFIG[selectedEvent.type].text}
                      </span>
                      {(() => {
                        const status = selectedEventEnded
                          ? "completed"
                          : getEventStatus(selectedEvent);
                        const statusLabels = {
                          upcoming: "即將開始",
                          ongoing: "進行中",
                          completed: "已完結",
                        };
                        const statusColors = {
                          upcoming: "bg-gray-100 text-gray-700",
                          ongoing: "bg-amber-100 text-amber-700",
                          completed: "bg-green-100 text-green-700",
                        };
                        return (
                          <span
                            className={`px-3 py-1 rounded-full text-xs font-bold ${statusColors[status]}`}
                          >
                            {statusLabels[status]}
                          </span>
                        );
                      })()}
                    </div>
                    <h4 className="text-xl font-bold text-gray-800 mb-3">
                      {selectedEvent.title}
                    </h4>
                    <p className="text-gray-600 text-sm mb-2 flex items-center gap-2">
                      <i className="far fa-calendar text-gray-400 w-4" />
                      {formatDate(selectedEvent.date)}
                    </p>
                    <p className="text-gray-600 text-sm mb-2 flex items-center gap-2">
                      <i className="far fa-clock text-gray-400 w-4" />
                      {typeof selectedEvent.startTime === "object"
                        ? formatTimeObjectTo12(selectedEvent.startTime)
                        : formatTime12Full(selectedEvent.startTime)}{" "}
                      -{" "}
                      {typeof selectedEvent.endTime === "object"
                        ? formatTimeObjectTo12(selectedEvent.endTime)
                        : formatTime12Full(selectedEvent.endTime)}
                    </p>
                    <p className="text-gray-600 text-sm mb-2 flex items-center gap-2">
                      <i className="fas fa-map-marker-alt text-gray-400 w-4" />
                      {selectedEvent.location}
                    </p>
                    {selectedEvent.notes && (
                      <p className="text-gray-600 text-sm bg-white p-3 rounded-lg border border-gray-200 mt-3">
                        {selectedEvent.notes}
                      </p>
                    )}
                  </div>

                  {/* Attendance Section */}
                  <div className="mt-5 pt-5 border-t border-gray-200">
                    {hasPermission("attendance.view") && (
                      <div className="flex justify-between items-center mb-4">
                        <h4 className="font-bold text-gray-800">出席狀態</h4>
                        <span className="text-sm text-gray-500">
                          出席: {visibleAttendanceCounts.going} | 缺席: {visibleAttendanceCounts.notGoing} | 待確認: {visibleAttendanceCounts.unknown}
                          {selectedEventEnded ? " (已完結)" : ""}
                        </span>
                      </div>
                    )}
                    {hasPermission("attendance.view") && currentUser?.role === "member" && (
                      <div className="mb-4">
                        <h4 className="font-bold text-gray-800 mb-2">
                          您的出席狀態
                        </h4>
                      </div>
                    )}

                    {hasPermission("attendance.view") && currentUser?.role === "member" && !selectedEventEnded && (
                      <div className="mb-5">
                        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-3">
                          <p className="text-amber-800 font-medium text-sm mb-0.5">
                            你好，
                            {
                              (membersQuery.data || []).find(
                                m => m.id === currentUser.id
                              )?.name
                            }
                            ！
                          </p>
                          <p className="text-amber-700 text-xs">
                            請選擇你的出席狀態：
                          </p>
                        </div>
                        {(() => {
                          const myStatus =
                            selectedEvent.attendance[String(currentUser.id)];
                          return (
                            <div className="flex gap-3 flex-wrap">
                              <button
                                onClick={() => handleSetAttendance("going")}
                                className={`attendance-btn flex-1 min-w-24 ${myStatus === "going" ? "going" : "pending"}`}
                              >
                                <i className="fas fa-check mr-2" />
                                出席
                              </button>
                              <button
                                onClick={() => handleSetAttendance("not-going")}
                                className={`attendance-btn flex-1 min-w-24 ${myStatus === "not-going" ? "not-going" : "pending"}`}
                              >
                                <i className="fas fa-times mr-2" />
                                不出席
                              </button>
                              <button
                                onClick={() => handleSetAttendance("unknown")}
                                className={`attendance-btn flex-1 min-w-24 ${myStatus === "unknown" ? "unknown" : "pending"}`}
                              >
                                <i className="fas fa-question mr-2" />
                                待確認
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {/* Attendance Status Summary Panel */}
                    {selectedEvent && (
                      <div className="mt-5 pt-5 border-t border-gray-200">
                        <h4 className="font-bold text-gray-800 mb-3">
                          成員出席狀態
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          {(() => {
                            const attendance = selectedEvent.attendance;
                            return (
                              <>
                                {/* Going */}
                                <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                                  <h5 className="font-semibold text-green-700 text-sm mb-2 flex items-center gap-1">
                                    <i className="fas fa-check" /> 出席 (
                                    {visibleAttendanceCounts.going}
                                    )
                                  </h5>
                                  <div className="space-y-1">
                                    {visibleAttendanceMembers.filter(
                                      m => attendance[String(m.id)] === "going"
                                    ).length === 0 ? (
                                      <p className="text-xs text-gray-500">
                                        暫無
                                      </p>
                                    ) : (
                                      visibleAttendanceMembers
                                        .filter(
                                          m =>
                                            attendance[String(m.id)] === "going"
                                        )
                                        .map(member => (
                                          <div key={member.id} className="flex items-center gap-1.5 text-xs text-green-700 font-medium">
                                            <MemberAvatar member={member} className="h-5 w-5 rounded-full text-[9px]" />
                                            <span>{member.name}</span>
                                          </div>
                                        ))
                                    )}
                                  </div>
                                </div>

                                {/* Not Going */}
                                <div className="bg-red-50 border border-red-200 rounded-lg p-3">
                                  <h5 className="font-semibold text-red-700 text-sm mb-2 flex items-center gap-1">
                                    <i className="fas fa-times" /> 不出席 (
                                    {visibleAttendanceCounts.notGoing}
                                    )
                                  </h5>
                                  <div className="space-y-1">
                                    {visibleAttendanceMembers.filter(
                                      m =>
                                        attendance[String(m.id)] === "not-going"
                                    ).length === 0 ? (
                                      <p className="text-xs text-gray-500">
                                        暫無
                                      </p>
                                    ) : (
                                      visibleAttendanceMembers
                                        .filter(
                                          m =>
                                            attendance[String(m.id)] ===
                                            "not-going"
                                        )
                                        .map(member => (
                                          <div key={member.id} className="flex items-center gap-1.5 text-xs text-red-700 font-medium">
                                            <MemberAvatar member={member} className="h-5 w-5 rounded-full text-[9px]" />
                                            <span>{member.name}</span>
                                          </div>
                                        ))
                                    )}
                                  </div>
                                </div>

                                {/* Unknown */}
                                <div className="bg-gray-100 border border-gray-300 rounded-lg p-3">
                                  <h5 className="font-semibold text-gray-700 text-sm mb-2 flex items-center gap-1">
                                    <i className="fas fa-question" /> 待確認 (
                                    {visibleAttendanceCounts.unknown}
                                    )
                                  </h5>
                                  <div className="space-y-1">
                                    {visibleAttendanceMembers.filter(
                                      m =>
                                        attendance[String(m.id)] === "unknown"
                                    ).length === 0 ? (
                                      <p className="text-xs text-gray-500">
                                        暫無
                                      </p>
                                    ) : (
                                      visibleAttendanceMembers
                                        .filter(
                                          m =>
                                            attendance[String(m.id)] ===
                                            "unknown"
                                        )
                                        .map(member => (
                                          <div key={member.id} className="flex items-center gap-1.5 text-xs text-gray-700 font-medium">
                                            <MemberAvatar member={member} className="h-5 w-5 rounded-full text-[9px]" />
                                            <span>{member.name}</span>
                                          </div>
                                        ))
                                    )}
                                  </div>
                                </div>
                              </>
                            );
                          })()}
                        </div>
                      </div>
                    )}

                    {/* Show all members with attendance buttons - permission controlled */}
                    {hasPermission("attendance.view") && (
                      <div className="space-y-2">
                        {visibleAttendanceMembers.length === 0 ? (
                          <p className="text-center text-gray-500 py-4 text-sm">
                            暫無成員
                          </p>
                        ) : (
                          visibleAttendanceMembers.map(member => {
                            const status =
                              selectedEvent.attendance[String(member.id)];
                            return (
                              <div
                                key={member.id}
                                className="flex min-w-0 flex-wrap items-center justify-between gap-3 p-3 bg-gray-50 rounded-lg"
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-2">
                                  <MemberAvatar member={member} className="h-8 w-8 rounded-full font-bold text-xs" />
                                  <div className="min-w-0 flex-1">
                                    <span className="break-words text-sm font-medium text-gray-800">
                                      {member.name}
                                    </span>
                                    <div className="text-xs mt-1">
                                      {status === "going" && (
                                        <span className="px-2 py-0.5 bg-green-100 text-green-700 rounded-full font-medium">
                                          ✓ 出席
                                        </span>
                                      )}
                                      {status === "not-going" && (
                                        <span className="px-2 py-0.5 bg-red-100 text-red-700 rounded-full font-medium">
                                          ✕ 不出席
                                        </span>
                                      )}
                                      {status === "unknown" && (
                                        <span className="px-2 py-0.5 bg-gray-300 text-gray-700 rounded-full font-medium">
                                          ? 待確認
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex shrink-0 flex-wrap justify-end gap-2">
                                  <button
                                    onClick={() =>
                                      handleAttendanceChangeForMember(
                                        selectedEvent.id,
                                        member.id,
                                        "going"
                                      )
                                    }
                                    disabled={!currentUser}
                                    className={`px-3 py-1 rounded-lg text-xs font-medium transition-all duration-75 active:scale-95 touch-manipulation ${
                                      !currentUser
                                        ? "opacity-50 cursor-not-allowed bg-gray-100 text-gray-400"
                                        : status === "going"
                                          ? "bg-green-100 text-green-700 border border-green-300"
                                          : "bg-gray-100 text-gray-600 hover:bg-green-50"
                                    }`}
                                    title={
                                      !currentUser ? "請登入以修改出席狀態" : ""
                                    }
                                  >
                                    <i className="fas fa-check mr-1" />
                                    出席
                                  </button>
                                  <button
                                    onClick={() =>
                                      handleAttendanceChangeForMember(
                                        selectedEvent.id,
                                        member.id,
                                        "not-going"
                                      )
                                    }
                                    disabled={!currentUser}
                                    className={`px-3 py-1 rounded-lg text-xs font-medium transition-all duration-75 active:scale-95 touch-manipulation ${
                                      !currentUser
                                        ? "opacity-50 cursor-not-allowed bg-gray-100 text-gray-400"
                                        : status === "not-going"
                                          ? "bg-red-100 text-red-700 border border-red-300"
                                          : "bg-gray-100 text-gray-600 hover:bg-red-50"
                                    }`}
                                    title={
                                      !currentUser ? "請登入以修改出席狀態" : ""
                                    }
                                  >
                                    <i className="fas fa-times mr-1" />
                                    不出席
                                  </button>
                                  <button
                                    onClick={() =>
                                      handleAttendanceChangeForMember(
                                        selectedEvent.id,
                                        member.id,
                                        "unknown"
                                      )
                                    }
                                    disabled={!currentUser}
                                    className={`px-3 py-1 rounded-lg text-xs font-medium transition-all duration-75 active:scale-95 touch-manipulation ${
                                      !currentUser
                                        ? "opacity-50 cursor-not-allowed bg-gray-100 text-gray-400"
                                        : status === "unknown"
                                          ? "bg-gray-400 text-white border border-gray-500"
                                          : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                                    }`}
                                    title={
                                      !currentUser ? "請登入以修改出席狀態" : ""
                                    }
                                  >
                                    <i className="fas fa-question mr-1" />
                                    待確認
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}

                    {/* WhatsApp Notification Button */}
                    {hasPermission("notifications.send") && (
                      <div className="mt-4 pt-4 border-t border-gray-200">
                        <p className="text-xs text-gray-500 font-medium mb-2 flex items-center gap-1">
                          <i className="fab fa-whatsapp text-green-500" />
                          發送 WhatsApp 通知
                        </p>
                        <div className="flex gap-2">
                          <button
                            onClick={() =>
                              handleOpenWhatsAppNotification("reminder")
                            }
                            className="flex-1 bg-green-50 text-green-700 border border-green-300 py-2.5 rounded-xl hover:bg-green-100 transition-all font-medium text-sm flex items-center justify-center gap-1.5"
                          >
                            <i className="fas fa-bell text-xs" />
                            活動前提醒
                          </button>
                          <button
                            onClick={() =>
                              handleOpenWhatsAppNotification("summary")
                            }
                            className="flex-1 bg-teal-50 text-teal-700 border border-teal-300 py-2.5 rounded-xl hover:bg-teal-100 transition-all font-medium text-sm flex items-center justify-center gap-1.5"
                          >
                            <i className="fas fa-list-check text-xs" />
                            出席狀態摘要
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 成員版本只保留查看，不需要儲存按鈕 */}
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* WhatsApp Notification Modal */}
      {showWhatsAppModal && currentUser && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[1000] p-2 sm:p-4 backdrop-blur-sm overflow-y-auto">
          <div className="glass-panel rounded-xl sm:rounded-2xl w-full max-w-sm sm:max-w-2xl p-4 sm:p-6 modal-enter shadow-2xl my-4 sm:my-8">
            <div className="flex items-center justify-between mb-4 sm:mb-5">
              <h3 className="text-lg sm:text-xl font-bold text-gray-800 flex items-center gap-2">
                <i className="fab fa-whatsapp text-green-500" />
                WhatsApp 通知
              </h3>
              <button
                onClick={() => setShowWhatsAppModal(false)}
                className="text-gray-400 hover:text-gray-600 text-lg sm:text-xl ml-2 flex-shrink-0"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              {/* Scene Label */}
              <div className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-2 rounded-lg bg-gray-50 border border-gray-200">
                {whatsAppScene === "reminder" ? (
                  <>
                    <i className="fas fa-bell text-green-500" />
                    <span className="text-sm font-medium text-gray-700">
                      活動前提醒
                    </span>
                    <span className="text-xs text-gray-500 ml-1">
                      — 發送給成員提醒出席
                    </span>
                  </>
                ) : (
                  <>
                    <i className="fas fa-list-check text-teal-500" />
                    <span className="text-sm font-medium text-gray-700">
                      出席狀態摘要
                    </span>
                    <span className="text-xs text-gray-500 ml-1">
                      — 將出席情況通知成員
                    </span>
                  </>
                )}
              </div>

              {/* Message Editor */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  信息內容（可自由編輯）
                </label>
                <textarea
                  rows={7}
                  value={whatsAppMessage}
                  onChange={e => setWhatsAppMessage(e.target.value)}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 outline-none text-sm resize-none font-mono"
                  placeholder="編輯你的 WhatsApp 通知信息..."
                />
              </div>

              {/* How-to hint */}
              <div className="flex items-start gap-3 bg-blue-50 border border-blue-200 rounded-lg p-4">
                <i className="fas fa-info-circle mt-0.5 flex-shrink-0" />
                <span>
                  點擊「開啟 WhatsApp」，信息會自動預填到 WhatsApp。手機
                  App、桌面版、網頁版均支持。
                </span>
              </div>

              {/* Action Buttons */}
              <div className="flex gap-3 pt-1">
                <button
                  onClick={() => {
                    const isMobile = /iPhone|iPad|iPod|Android/i.test(
                      navigator.userAgent
                    );
                    const params = new URLSearchParams();
                    params.set("text", whatsAppMessage);
                    const encodedText = params.toString().substring(5);

                    if (isMobile) {
                      // 手機版：直接開啟 APP
                      window.location.href = `whatsapp://send?text=${encodedText}`;
                      showToast("已開啟 WhatsApp APP", "success");
                    } else {
                      // 電腦版：直接開啟 WhatsApp Web，避免等待 Desktop App fallback
                      const webUrl = `https://wa.me/?text=${encodedText}`;
                      window.open(webUrl, "_blank", "noopener,noreferrer");
                      showToast(
                        "已開啟 WhatsApp Web，請選擇接收人或群組",
                        "success"
                      );
                    }
                  }}
                  className="flex-1 bg-green-500 text-white py-3 rounded-xl hover:bg-green-600 transition-all font-semibold text-sm flex items-center justify-center gap-2 shadow-sm"
                >
                  <i className="fab fa-whatsapp text-base" />
                  開啟 WhatsApp
                </button>
                <button
                  onClick={() => setShowWhatsAppModal(false)}
                  className="flex-1 bg-gray-100 text-gray-600 py-3 rounded-xl hover:bg-gray-200 transition-all font-medium text-sm"
                >
                  關閉
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Band Workspace Management Modal */}
      {showBandManagement && hasPermission("workspace.manage") && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-[900] p-2 sm:p-4 backdrop-blur-sm overflow-y-auto"
          onMouseDown={event => {
            if (event.target === event.currentTarget) setShowBandManagement(false);
          }}
          onClick={event => {
            if (event.target === event.currentTarget) setShowBandManagement(false);
          }}
        >
          <div
            className="glass-panel rounded-xl sm:rounded-2xl w-full max-w-3xl p-4 sm:p-6 modal-enter shadow-2xl my-2 sm:my-4 max-h-[92vh] overflow-y-auto"
            onMouseDown={event => event.stopPropagation()}
            onClick={event => event.stopPropagation()}
          >
            <div className="flex min-w-0 items-start justify-between gap-3 mb-4">
              <div className="min-w-0 flex-1">
                <h3 className="text-lg sm:text-xl font-bold leading-6 text-gray-800">Band 工作區管理</h3>
                <p className="mt-1 text-xs leading-5 text-gray-500">建立、改名、停用 Band，並設定副主席及會員可管理的 Band。</p>
              </div>
              <button type="button" onClick={() => setShowBandManagement(false)} className="shrink-0 rounded-lg px-2 py-1 text-xl leading-6 text-gray-400 hover:bg-amber-50 hover:text-gray-600">✕</button>
            </div>

            <form onSubmit={handleCreateWorkspace} className="rounded-xl border border-amber-200 bg-amber-50 p-3 mb-4">
              <h4 className="font-semibold text-amber-900 mb-2">建立新 Band</h4>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
                <input value={newBandName} onChange={event => setNewBandName(event.target.value)} placeholder="Band 名稱" className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-amber-300" />
                <button type="submit" disabled={workspacePendingKeys.has("create")} className="band-gradient rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{workspacePendingKeys.has("create") ? "建立中…" : "建立 Band"}</button>
              </div>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-[0.9fr_1.1fr] gap-4">
              <div className="rounded-xl border border-gray-200 bg-white p-3">
                <h4 className="font-semibold text-gray-800 mb-2">我的 Band</h4>
                <div className="space-y-2">
                  {(bandManagementQuery.data ?? []).map(workspace => {
                    const bandUrl = getBandWebUrl(workspace.slug);
                    return (
                      <div
                        key={workspace.id}
                        className={`rounded-lg border px-3 py-2 transition-all ${selectedManagementBandId === workspace.id ? "border-amber-400 bg-amber-50" : "border-gray-200"}`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedManagementBandId(workspace.id);
                            setRenameBandName(workspace.name);
                            setRenameBandSlug(workspace.slug);
                            setRenameBandLogoDataUrl(undefined);
                          }}
                          className="w-full min-w-0 text-left hover:text-amber-800"
                        >
                          <div className="flex min-w-0 items-center justify-between gap-2">
                            <span className="min-w-0 truncate font-medium text-gray-800">{workspace.name}</span>
                            <span className={`shrink-0 text-[11px] rounded-full px-2 py-0.5 ${workspace.isActive === 1 ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                              {workspace.isActive === 1 ? "使用中" : "已停用"}
                            </span>
                          </div>
                          <span className="block min-w-0 break-all text-xs leading-5 text-gray-500">
                            {workspace.role === "owner" ? "主管" : "副主席"} · {workspace.slug}
                          </span>
                        </button>
                        <div className="mt-2 flex flex-wrap gap-2 border-t border-gray-100 pt-2">
                          <button
                            type="button"
                            onClick={() => handleCopyToClipboard(bandUrl)}
                            className="rounded-md border border-amber-200 bg-white px-2 py-1 text-xs font-medium text-amber-800 hover:bg-amber-50"
                          >
                            複製網址
                          </button>
                          <button
                            type="button"
                            onClick={() => window.open(bandUrl, "_blank", "noopener,noreferrer")}
                            className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
                          >
                            開啟 Band 網頁
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {bandManagementQuery.isFetching && (bandManagementQuery.data ?? []).length === 0 && (
                    <p className="text-sm text-gray-500 py-4 text-center">載入中 Band…</p>
                  )}
                  {bandManagementQuery.isError && (
                    <p className="text-sm text-red-600 py-4 text-center">Band 列表載入失敗，請重新開啟管理視窗</p>
                  )}
                  {!bandManagementQuery.isFetching && !bandManagementQuery.isError && (bandManagementQuery.data ?? []).length === 0 && (
                    <p className="text-sm text-gray-500 py-4 text-center">尚未建立可管理的 Band</p>
                  )}
                </div>
              </div>

              <div className="space-y-4">
                <form onSubmit={handleRenameWorkspace} className="rounded-xl border border-gray-200 bg-white p-3">
                  <h4 className="font-semibold text-gray-800 mb-2">Band 設定</h4>
                  <div className="space-y-2">
                    <input value={renameBandName} onChange={event => setRenameBandName(event.target.value)} placeholder="選擇 Band 後改名" className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-amber-300" />
                    <input value={renameBandSlug} onChange={event => setRenameBandSlug(event.target.value.toLowerCase())} placeholder="網址代號（例如 band-a3f91c）" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-amber-300" />
                    {(() => {
                      const selectedWorkspace = bandManagementQuery.data?.find(workspace => workspace.id === selectedManagementBandId);
                      const previewLogo = renameBandLogoDataUrl ?? selectedWorkspace?.logoUrl ?? null;
                      return (
                        <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-white">
                              {previewLogo ? <img src={previewLogo} alt="Logo 預覽" className="h-full w-full object-cover" /> : <span className="text-2xl text-amber-500">♪</span>}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-gray-800">Band Logo</p>
                              <p className="text-xs leading-5 text-gray-500">直接從手機相簿或電腦選擇圖片，PNG、JPG、WEBP、GIF，最多 5MB。</p>
                            </div>
                          </div>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <label className="cursor-pointer rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-50">
                              選擇 Logo 圖片
                              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={handleBandLogoFileChange} className="sr-only" />
                            </label>
                            {(previewLogo || selectedWorkspace?.logoUrl) && (
                              <button type="button" onClick={() => setRenameBandLogoDataUrl(null)} className="rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50">移除 Logo</button>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                    <p className="text-xs leading-5 text-gray-500">主管或此 Band 副主席可加入／更換 Logo；按「移除 Logo」後儲存即可清除。</p>
                    <button type="submit" disabled={!selectedManagementBandId || workspacePendingKeys.has(`rename:${selectedManagementBandId ?? "none"}`)} className="rounded-lg bg-gray-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{workspacePendingKeys.has(`rename:${selectedManagementBandId ?? "none"}`) ? "儲存中…" : "儲存設定"}</button>
                  </div>
                  {selectedManagementBandId && (
                    <button type="button" onClick={() => {
                      const selected = bandManagementQuery.data?.find(workspace => workspace.id === selectedManagementBandId);
                      if (selected) handleToggleWorkspace(selected.id, selected.isActive !== 1);
                    }} className="mt-2 text-xs font-medium text-amber-700 hover:text-amber-900">
                      {bandManagementQuery.data?.find(workspace => workspace.id === selectedManagementBandId)?.isActive === 1 ? "停用此 Band" : "重新啟用此 Band"}
                    </button>
                  )}
                  {selectedManagementBandId && selectedManagementBandId !== 1 && (
                    <button
                      type="button"
                      disabled={workspacePendingKeys.has(`delete:${selectedManagementBandId}`)}
                      onClick={() => {
                        const selected = bandManagementQuery.data?.find(workspace => workspace.id === selectedManagementBandId);
                        if (selected) handleDeleteWorkspace(selected.id, selected.name);
                      }}
                      className="mt-2 block text-xs font-medium text-red-600 hover:text-red-800 disabled:opacity-50"
                    >
                      刪除 Band
                    </button>
                  )}
                </form>

                <form onSubmit={handleMoveMember} className="rounded-xl border border-blue-200 bg-blue-50 p-3">
                  <h4 className="font-semibold text-blue-900 mb-1">設定會員所屬 Band</h4>
                  <p className="text-xs text-blue-700 mb-2">直接選擇現有會員及目標 Band，完成後按套用。</p>
                  <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                    <CustomPopoverDropdown
                      ariaLabel="選擇會員"
                      value={selectedBandMemberId ? String(selectedBandMemberId) : ""}
                      onValueChange={value => setSelectedBandMemberId(value ? Number(value) : null)}
                      placeholder="選擇會員"
                      searchable
                      searchPlaceholder="搜尋會員…"
                      options={(memberDirectoryQuery.data ?? []).map(member => ({
                        value: String(member.id),
                        label: `${member.name}（${member.bandName}）`,
                      }))}
                      buttonClassName="border-blue-200 bg-white"
                    />
                    <CustomPopoverDropdown
                      ariaLabel="選擇目標 Band"
                      value={memberTargetBandId ? String(memberTargetBandId) : ""}
                      onValueChange={value => setMemberTargetBandId(value ? Number(value) : null)}
                      placeholder="選擇目標 Band"
                      options={(bandManagementQuery.data ?? []).filter(workspace => workspace.isActive === 1).map(workspace => ({
                        value: String(workspace.id),
                        label: workspace.name,
                      }))}
                      buttonClassName="border-blue-200 bg-white"
                    />
                    <button type="submit" disabled={!selectedBandMemberId || !memberTargetBandId || workspacePendingKeys.has(`move:${selectedBandMemberId ?? "none"}`)} className="min-h-10 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold leading-5 text-white disabled:opacity-50">{workspacePendingKeys.has(`move:${selectedBandMemberId ?? "none"}`) ? "處理中…" : "套用"}</button>
                  </div>
                  {(memberDirectoryQuery.data ?? []).length === 0 && <p className="mt-2 text-xs text-blue-700">目前沒有可管理的會員。</p>}
                </form>

                <section className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <div className="mb-2 flex min-w-0 items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="font-semibold text-amber-900">設定此 Band 的副主席</h4>
                      <p className="mt-1 text-xs leading-5 text-amber-800">請從此 Band 現有會員中選擇。副主席會使用該會員原有姓名及密碼登入；每隊最多一名。</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-amber-200 px-2 py-1 text-[11px] font-semibold text-amber-900">每隊 1 名</span>
                  </div>
                  <div className="space-y-2">
                    <CustomPopoverDropdown
                      ariaLabel="選擇副主席會員"
                      value={(selectedLocalViceChairMemberId ?? managementBand?.viceAdminMemberId ?? "") ? String(selectedLocalViceChairMemberId ?? managementBand?.viceAdminMemberId) : ""}
                      onValueChange={value => setSelectedLocalViceChairMemberId(value ? Number(value) : null)}
                      placeholder="選擇此 Band 的會員"
                      searchable
                      searchPlaceholder="搜尋會員姓名或樂器…"
                      options={localViceChairCandidates.map(member => ({
                        value: String(member.id),
                        label: `${member.name}${member.instrument ? `（${member.instrument}）` : ""}`,
                      }))}
                      buttonClassName="border-amber-200 bg-white"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={!selectedLocalViceChairMemberId || setLocalViceChairMutation.isPending}
                        onClick={() => {
                          if (!selectedLocalViceChairMemberId) return;
                          setLocalViceChairMutation.mutate({ bandId: managementMembershipBandId, memberId: selectedLocalViceChairMemberId });
                        }}
                        className="rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                      >
                        {setLocalViceChairMutation.isPending ? "儲存中…" : "設定為副主席"}
                      </button>
                      <button
                        type="button"
                        disabled={!managementBand?.viceAdminMemberId || setLocalViceChairMutation.isPending}
                        onClick={() => {
                          setSelectedLocalViceChairMemberId(null);
                          setLocalViceChairMutation.mutate({ bandId: managementMembershipBandId, memberId: null });
                        }}
                        className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                      >
                        解除副主席
                      </button>
                    </div>
                    {localViceChairCandidates.length === 0 && <p className="py-2 text-xs text-amber-800">此 Band 暫時沒有可設定的本地會員。</p>}
                  </div>
                </section>
                {currentUser?.role === "admin" && (
                  <section className="rounded-xl border border-purple-200 bg-purple-50 p-3">
                    <h4 className="font-semibold text-purple-900">資料還原點 Savepoint</h4>
                    <p className="mt-1 text-xs leading-5 text-purple-800">快照涵蓋會員、Band、活動、出席、設定及權限資料；還原前會自動建立緊急備份。</p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <input value={savepointName} onChange={event => setSavepointName(event.target.value)} placeholder="Savepoint 名稱" className="rounded-lg border border-purple-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-300" />
                      <input value={savepointNote} onChange={event => setSavepointNote(event.target.value)} placeholder="備註（可選）" className="rounded-lg border border-purple-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-300" />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" disabled={!savepointName.trim() || createSavepointMutation.isPending} onClick={() => createSavepointMutation.mutate({ name: savepointName.trim(), note: savepointNote.trim() || null })} className="rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{createSavepointMutation.isPending ? "建立中…" : "建立 Savepoint"}</button>
                      <button type="button" disabled={exportDataMutation.isPending} onClick={() => exportDataMutation.mutate({ format: "json" })} className="rounded-lg border border-purple-200 bg-white px-3 py-2 text-xs font-semibold text-purple-800 disabled:opacity-50">匯出 JSON</button>
                      <button type="button" disabled={exportDataMutation.isPending} onClick={() => exportDataMutation.mutate({ format: "csv" })} className="rounded-lg border border-purple-200 bg-white px-3 py-2 text-xs font-semibold text-purple-800 disabled:opacity-50">匯出 CSV</button>
                    </div>
                    <div className="mt-3 space-y-2">
                      {(savepointsQuery.data ?? []).map(savepoint => (
                        <div key={savepoint.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-purple-100 bg-white p-2">
                          <div className="min-w-0"><p className="truncate text-sm font-semibold text-gray-800">{savepoint.name}</p><p className="text-[11px] text-gray-500">{savepoint.note || "無備註"} · {new Date(savepoint.createdAt).toLocaleString("zh-HK")}</p></div>
                          <button type="button" disabled={restoreSavepointMutation.isPending} onClick={() => { if (window.confirm(`確定還原 Savepoint「${savepoint.name}」？目前資料會先建立緊急備份。`)) restoreSavepointMutation.mutate({ id: savepoint.id }); }} className="shrink-0 rounded-lg border border-purple-300 bg-white px-3 py-2 text-xs font-semibold text-purple-800 disabled:opacity-50">還原此還原點</button>
                        </div>
                      ))}
                      {!savepointsQuery.isFetching && (savepointsQuery.data ?? []).length === 0 && <p className="text-xs text-purple-700">尚未建立 Savepoint；系統會每日自動建立一個。</p>}
                    </div>
                  </section>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Push Notification Settings Modal */}
      {showPushNotificationSettings && currentUser && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[900] p-2 sm:p-4 backdrop-blur-sm overflow-y-auto">
          <div className="glass-panel rounded-xl sm:rounded-2xl w-full max-w-xs sm:max-w-sm md:max-w-2xl lg:max-w-3xl p-3 sm:p-4 md:p-6 modal-enter shadow-2xl my-2 sm:my-4 md:my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4 sm:mb-5">
              <h3 className="text-lg sm:text-xl font-bold text-gray-800 flex items-center gap-2">
                <i className="fas fa-bell text-blue-500" />
                推播通知設定
              </h3>
              <button
                onClick={() => setShowPushNotificationSettings(false)}
                className="text-gray-400 hover:text-gray-600 text-lg sm:text-xl ml-2 flex-shrink-0"
              >
                ✕
              </button>
            </div>

            <AdminPushSubscription autoEnable={autoEnableNotifications} />

            <button
              onClick={() => {
                setShowPushNotificationSettings(false);
                setAutoEnableNotifications(false);
              }}
              className="w-full mt-4 bg-blue-500 text-white py-2.5 rounded-xl hover:bg-blue-600 transition-all font-medium"
            >
              關閉
            </button>
          </div>
        </div>
      )}

      {/* WhatsApp Guide Modal */}
      {showWhatsAppGuide && currentUser && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[900] p-2 sm:p-4 backdrop-blur-sm overflow-y-auto">
          <div className="glass-panel rounded-xl sm:rounded-2xl w-full max-w-xs sm:max-w-sm md:max-w-2xl lg:max-w-3xl p-3 sm:p-4 md:p-6 modal-enter shadow-2xl my-2 sm:my-4 md:my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4 sm:mb-5">
              <h3 className="text-lg sm:text-xl font-bold text-gray-800 flex items-center gap-2">
                <i className="fab fa-whatsapp text-green-500" />
                WhatsApp 通知功能使用指南
              </h3>
              <button
                onClick={() => setShowWhatsAppGuide(false)}
                className="text-gray-400 hover:text-gray-600 text-lg sm:text-xl ml-2 flex-shrink-0"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4 text-sm sm:text-base">
              <div className="bg-amber-50 border-l-4 border-amber-400 p-3 rounded">
                <h4 className="font-bold text-amber-900 mb-2">📱 功能概述</h4>
                <p className="text-amber-800">
                  WhatsApp
                  通知功能只有主管可以使用。主管可以在活動詳情中發送通知給所有成員，無需企業帳號。
                </p>
              </div>

              <div className="space-y-3">
                <h4 className="font-bold text-gray-800">📋 使用步驟</h4>

                <div className="bg-gray-50 p-3 rounded-lg">
                  <p className="font-semibold text-gray-800 mb-2">
                    步驟 1：打開活動詳情
                  </p>
                  <p className="text-gray-700">
                    在月曆或活動清單中點擊任何活動，打開活動詳情模態框。
                  </p>
                </div>

                <div className="bg-gray-50 p-3 rounded-lg">
                  <p className="font-semibold text-gray-800 mb-2">
                    步驟 2：選擇發送類型
                  </p>
                  <p className="text-gray-700">
                    在活動詳情頂部選擇「活動前提醒」或「出席狀態摘要」。活動前發送提醒，活動後發送出席摘要。
                  </p>
                </div>

                <div className="bg-gray-50 p-3 rounded-lg">
                  <p className="font-semibold text-gray-800 mb-2">
                    步驟 3：編輯信息（可選）
                  </p>
                  <p className="text-gray-700">
                    系統會自動生成信息內容。你可以直接編輯，添加額外內容如「請務必準時到達」。
                  </p>
                </div>

                <div className="bg-gray-50 p-3 rounded-lg">
                  <p className="font-semibold text-gray-800 mb-2">
                    步驟 4：點擊「開啟 WhatsApp」
                  </p>
                  <p className="text-gray-700">
                    WhatsApp 會自動打開並預填好信息。你只需在 WhatsApp
                    裡選擇要發送的人或群組，按發送即可。手機
                    App、桌面版、網頁版均支持。
                  </p>
                </div>
              </div>

              <div className="bg-green-50 border-l-4 border-green-400 p-3 rounded">
                <h4 className="font-bold text-green-900 mb-2">✅ 提示</h4>
                <ul className="text-green-800 space-y-1 ml-4 list-disc">
                  <li>
                    不需要輸入任何電話號碼，點擊後在 WhatsApp 裡自由選擇發送對象
                  </li>
                  <li>可以發送給任何個人或群組，非常靈活</li>
                  <li>活動前發送「活動前提醒」，活動後發送「出席狀態摘要」</li>
                  <li>信息內容可自由編輯，添加任何額外內容</li>
                </ul>
              </div>
            </div>

            <button
              onClick={() => setShowWhatsAppGuide(false)}
              className="w-full mt-4 bg-green-500 text-white py-2.5 rounded-xl hover:bg-green-600 transition-all font-medium"
            >
              關閉
            </button>
          </div>
        </div>
      )}

      {/* Main Content: never render Band data until a user is authenticated. */}
      {currentUser && (
      <div className="responsive-page-shell responsive-surface" data-app-shell="true" style={{ paddingBottom: "calc(8rem + env(safe-area-inset-bottom))" }}>
        {/* Header */}
        <div className="glass-panel rounded-lg sm:rounded-xl md:rounded-2xl p-3 sm:p-4 md:p-5 shadow-lg mb-3 sm:mb-4 md:mb-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 w-full sm:w-auto">
              <div className="w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 flex-shrink-0 rounded-xl bg-amber-50 flex items-center justify-center overflow-hidden">
                {activeBandLogoUrl ? (
                  <img
                    src={activeBandLogoUrl}
                    alt={`${activeWorkspace?.name ?? "Band"} Logo`}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <i className="fas fa-music text-amber-500 text-2xl" aria-label="尚未設定 Logo" />
                )}
              </div>
              <div className="min-w-0 flex-1 sm:flex-none">
                <h1 className="text-lg sm:text-xl md:text-2xl font-bold text-gray-800 truncate">
                  Band 隊管理系統
                </h1>
                <p className="text-xs text-gray-500">
                  {roleLabel}
                </p>
              </div>
            </div>
            {currentUser ? (
              <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto justify-between sm:justify-end">
                {hasPermission("workspace.switch") && (workspacesQuery.data?.length ?? 0) > 1 && (
                  <BandWorkspaceSwitcher
                    workspaces={workspacesQuery.data ?? []}
                    activeBandId={activeBandId}
                    onChange={handleWorkspaceChange}
                    disabled={workspacePendingKeys.has(`switch:${activeBandId}`)}
                  />
                )}
                <span className="hidden min-w-0 max-w-48 md:inline-flex break-words rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold leading-5 text-amber-800">
                  {workspacesQuery.data?.find(workspace => workspace.id === activeBandId)?.name ?? "目前 Band"}
                </span>
                <div className="text-right hidden sm:block">
                  <p className="max-w-32 break-words text-xs sm:text-sm font-medium text-gray-800">
                    {currentUser.name}
                  </p>
                  <p className="text-xs text-gray-500">
                    {roleLabel}
                  </p>
                </div>
                <button
                  onClick={handleLogout}
                  className="bg-red-50 text-red-600 text-xs sm:text-sm px-2 sm:px-4 py-2 rounded-lg sm:rounded-xl hover:bg-red-100 transition-all font-medium whitespace-nowrap"
                >
                  <i className="fas fa-sign-out-alt mr-1" />
                  登出
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowLoginModal(true)}
                className="band-gradient text-white text-xs sm:text-sm px-2 sm:px-4 py-2 rounded-lg sm:rounded-xl hover:shadow-md transition-all font-medium whitespace-nowrap w-full sm:w-auto"
              >
                <i className="fas fa-sign-in-alt mr-1" />
                登入
              </button>
            )}
          </div>

          {/* Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 sm:gap-3 md:gap-4 mt-3 sm:mt-4 md:mt-5 pt-3 sm:pt-4 md:pt-5 border-t border-gray-100">
            {[
              {
                label: "本月活動",
                value: (eventsQuery.data || []).filter(e => {
                  const d = new Date(e.date);
                  return (
                    d.getMonth() === calendarMonth &&
                    d.getFullYear() === calendarYear
                  );
                }).length,
                icon: "fa-calendar-check",
                color: "text-amber-700",
              },
              {
                label: "本月假期",
                value: hkHolidays.filter(h => {
                  const d = new Date(h.date);
                  return (
                    d.getMonth() === calendarMonth &&
                    d.getFullYear() === calendarYear
                  );
                }).length,
                icon: "fa-umbrella-beach",
                color: "text-amber-600",
              },
              {
                label: "成員人數",
                value: (membersQuery.data || []).length,
                icon: "fa-users",
                color: "text-amber-700",
              },
            ].map((stat, i) => (
              <div key={i} className="text-center">
                <div
                  className={`text-base sm:text-lg md:text-2xl font-bold ${stat.color}`}
                >
                  {stat.value}
                </div>
                <div className="text-xs md:text-sm text-gray-500 mt-0.5 break-words leading-5">
                  {stat.label}
                </div>
              </div>
            ))}
          </div>

          {/* Navigation */}
          <div className="hidden" aria-hidden="true">
            {hasPermission("calendar.view") && <button
              onClick={() => setCurrentView("calendar")}
              onPointerEnter={() => prefetchViewData("calendar")}
              onFocus={() => prefetchViewData("calendar")}
              className={`nav-tab text-xs sm:text-sm px-2 sm:px-3 py-1.5 sm:py-2 ${currentView === "calendar" ? "active" : ""}`}
            >
              <i className="fas fa-calendar-alt" />
              <span>月曆</span>
            </button>}
            {hasPermission("events.view") && <button
              onClick={() => setCurrentView("list")}
              onPointerEnter={() => prefetchViewData("list")}
              onFocus={() => prefetchViewData("list")}
              className={`nav-tab text-xs sm:text-sm px-2 sm:px-3 py-1.5 sm:py-2 ${currentView === "list" ? "active" : ""}`}
            >
              <i className="fas fa-list" />
              <span>活動清單</span>
            </button>}
            {hasPermission("members.view") && (
              <button
                onClick={() => setCurrentView("members")}
                onPointerEnter={() => prefetchViewData("members")}
                onFocus={() => prefetchViewData("members")}
                className={`nav-tab text-xs sm:text-sm px-2 sm:px-3 py-1.5 sm:py-2 ${currentView === "members" ? "active" : ""}`}
              >
                <i className="fas fa-users" />
                <span>成員管理</span>
              </button>
            )}
            {hasPermission("workspace.manage") && (
              <button
                onClick={handleOpenBandManagement}
                className="nav-tab text-xs sm:text-sm px-2 sm:px-3 py-1.5 sm:py-2"
                title="管理 Band 工作區及 membership"
              >
                <i className="fas fa-layer-group" />
                <span>Band 管理</span>
              </button>
            )}
            {currentUser?.role === "admin" && (
              <button
                onClick={() => setShowPermissionSettings(true)}
                className="nav-tab text-xs sm:text-sm px-2 sm:px-3 py-1.5 sm:py-2"
                title="角色權限設定"
              >
                <i className="fas fa-user-shield" />
                <span>角色權限</span>
              </button>
            )}
            {hasPermission("equipment.view") && <a
              href={EQUIPMENT_LOAN_EMBED_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="nav-tab text-xs sm:text-sm px-2 sm:px-3 py-1.5 sm:py-2"
              title="器材借用平台（新分頁開啟）"
              aria-label="器材借用（新分頁開啟）"
            >
              <i className="fas fa-toolbox" />
              <span>器材借用</span>
            </a>}
            {hasPermission("push.manage") && (
              <button
                onClick={() => setShowPushNotificationSettings(true)}
                className="nav-tab text-xs sm:text-sm px-2 sm:px-3 py-1.5 sm:py-2"
                title="推播通知設定"
              >
                <i className="fas fa-bell" />
                <span>通知設定</span>
              </button>
            )}
            {hasPermission("help.view") && (
              <button
                onClick={() => setShowWhatsAppGuide(true)}
                className="nav-tab text-xs sm:text-sm px-2 sm:px-3 py-1.5 sm:py-2"
                title="WhatsApp 功能使用指南"
              >
                <i className="fas fa-question-circle" />
                <span>幫助</span>
              </button>
            )}
          </div>
        </div>


        {/* Calendar View */}
        {currentView === "calendar" && hasPermission("calendar.view") && (
          <div className="glass-panel rounded-lg sm:rounded-xl md:rounded-2xl p-2 sm:p-3 md:p-5 shadow-lg">
            <h2 className="text-lg sm:text-xl md:text-2xl font-bold text-gray-800 mb-3 sm:mb-4">
              樂隊月曆視圖
            </h2>
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 sm:gap-3 mb-3 sm:mb-5">
              <div className="flex items-center gap-1 sm:gap-2 md:gap-3 flex-wrap w-full sm:w-auto">
                <button
                  onClick={() =>
                    setCurrentDate(new Date(calendarYear, calendarMonth - 1, 1))
                  }
                  className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg sm:rounded-xl bg-gray-100 hover:bg-amber-100 hover:text-amber-700 transition-all text-gray-600 text-xs sm:text-sm flex-shrink-0"
                >
                  <i className="fas fa-chevron-left" />
                </button>
                <DatePicker
                  year={calendarYear}
                  month={calendarMonth}
                  yearOptions={yearOptions}
                  onYearChange={y =>
                    setCurrentDate(new Date(y, calendarMonth, 1))
                  }
                  onMonthChange={m =>
                    setCurrentDate(new Date(calendarYear, m, 1))
                  }
                />
                <button
                  onClick={() =>
                    setCurrentDate(new Date(calendarYear, calendarMonth + 1, 1))
                  }
                  className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg sm:rounded-xl bg-gray-100 hover:bg-amber-100 hover:text-amber-700 transition-all text-gray-600 text-xs sm:text-sm flex-shrink-0"
                >
                  <i className="fas fa-chevron-right" />
                </button>
                <button
                  onClick={() => setCurrentDate(new Date())}
                  className="text-xs sm:text-sm text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 px-2 sm:px-3 py-1.5 rounded-lg transition-all font-medium whitespace-nowrap"
                >
                  今天
                </button>
                {currentUser.role === "admin" && (
                  <button
                    type="button"
                    onClick={handleExportCalendarImage}
                    disabled={isExportingCalendar}
                    title="匯出目前月份月曆 JPG 圖片"
                    aria-label="匯出目前月份月曆 JPG 圖片"
                    className="text-xs sm:text-sm text-slate-700 hover:text-amber-800 bg-white hover:bg-amber-50 border border-amber-200 px-2 sm:px-3 py-1.5 rounded-lg transition-all font-medium whitespace-nowrap disabled:cursor-wait disabled:opacity-60"
                  >
                    <i className={`fas ${isExportingCalendar ? "fa-spinner fa-spin" : "fa-file-image"} mr-1`} aria-hidden="true" />
                    匯出圖片
                  </button>
                )}
              </div>
              {(hasPermission("notifications.send") || hasPermission("events.create")) && (
                <div className="flex items-center gap-1 sm:gap-2 w-full sm:w-auto">
                  {hasPermission("notifications.send") && <button
                    onClick={handleOpenMonthlyNotification}
                    title="發送本月活動 WhatsApp 通知"
                    className="text-green-600 hover:text-green-700 bg-green-50 hover:bg-green-100 text-xs px-2 py-2 rounded-lg transition-all font-medium flex items-center gap-1 whitespace-nowrap border border-green-200"
                  >
                    <i className="fab fa-whatsapp text-sm" />
                    <span>本月通知</span>
                  </button>}
                  {hasPermission("events.create") && <button
                    onClick={() => openAddEventModal()}
                    className="band-gradient text-white text-xs sm:text-sm px-2 sm:px-4 py-2 rounded-lg sm:rounded-xl hover:shadow-md transition-all font-medium flex items-center gap-1 sm:gap-2 whitespace-nowrap flex-1 sm:flex-none justify-center sm:justify-start"
                  >
                    <i className="fas fa-plus" />
                    <span>新增活動</span>
                  </button>}
                </div>
              )}
            </div>

            {/* Day headers */}
            <div className="grid grid-cols-7 gap-0.5 sm:gap-1 md:gap-1.5 mb-1 sm:mb-1.5">
              {[
                "\u65e5",
                "\u4e00",
                "\u4e8c",
                "\u4e09",
                "\u56db",
                "\u4e94",
                "\u516d",
              ].map((d, i) => (
                <div
                  key={d}
                  className={`text-center text-xs sm:text-sm font-semibold py-1 sm:py-2 ${i === 0 ? "text-red-500" : i === 6 ? "text-blue-500" : "text-gray-500"}`}
                >
                  {d}
                </div>
              ))}
            </div>

            {/* Calendar grid */}
            <div className="grid grid-cols-7 gap-1 sm:gap-2 md:gap-3 w-full">
              {renderCalendar()}
            </div>
          </div>
        )}

        {/* List View */}
        {currentView === "list" && hasPermission("events.view") && (
          <div className="glass-panel rounded-lg sm:rounded-xl md:rounded-2xl p-3 sm:p-4 md:p-5 shadow-lg">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 sm:gap-3 mb-3 sm:mb-5">
              <h2 className="text-lg sm:text-xl md:text-2xl font-bold text-gray-800">
                樂隊活動清單
              </h2>
              {hasPermission("events.create") && (
                <button
                  onClick={() => openAddEventModal()}
                  className="band-gradient text-white text-xs sm:text-sm px-2 sm:px-4 py-2 rounded-lg sm:rounded-xl hover:shadow-md transition-all font-medium flex items-center gap-1 sm:gap-2 whitespace-nowrap w-full sm:w-auto justify-center sm:justify-start"
                >
                  <i className="fas fa-plus" />
                  <span>新增活動</span>
                </button>
              )}
            </div>

            {/* Filters */}
            <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 mb-3 sm:mb-5 flex-wrap items-start sm:items-center">
              <input
                type="text"
                placeholder="搜尋活動..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="px-3 sm:px-4 py-2 border border-gray-300 rounded-lg sm:rounded-xl text-xs sm:text-sm outline-none focus:ring-2 focus:ring-amber-400 flex-1 min-w-0 w-full sm:w-auto"
              />
              <DatePicker
                year={listYear}
                month={listMonth}
                yearOptions={yearOptions}
                onYearChange={y => setListYear(y)}
                onMonthChange={m => setListMonth(m)}
              />
              {selectedDates.size > 0 && (
                <>
                  <span className="text-xs sm:text-sm text-gray-600 truncate">
                    篩選: {Array.from(selectedDates).length}日
                  </span>
                  <button
                    onClick={() => clearDateSelection()}
                    className="text-xs bg-gray-200 hover:bg-gray-300 text-gray-700 px-2 sm:px-3 py-1.5 rounded-lg whitespace-nowrap"
                  >
                    清除
                  </button>
                </>
              )}
            </div>

            {/* Tabs */}
            <div className="flex gap-1 sm:gap-2 mb-3 sm:mb-5">
              <button
                onClick={() => setCurrentListTab("incomplete")}
                className={`list-tab-btn flex-1 flex items-center justify-center gap-1 sm:gap-2 text-xs sm:text-sm py-2 sm:py-3`}
                style={currentListTab === "incomplete" ? {} : {}}
              >
                <i className="fas fa-clock" />
                <span>未完成</span>
                <span
                  className={`px-1.5 sm:px-2 py-0.5 rounded-full text-xs font-bold ${currentListTab === "incomplete" ? "bg-white/20" : "bg-gray-200 text-gray-600"}`}
                >
                  {incompleteEvents.length}
                </span>
              </button>
              <button
                onClick={() => setCurrentListTab("completed")}
                className={`list-tab-btn flex-1 flex items-center justify-center gap-1 sm:gap-2 text-xs sm:text-sm py-2 sm:py-3`}
              >
                <i className="fas fa-check-circle" />
                <span>已完成</span>
                <span
                  className={`px-1.5 sm:px-2 py-0.5 rounded-full text-xs font-bold ${currentListTab === "completed" ? "bg-white/20" : "bg-gray-200 text-gray-600"}`}
                >
                  {completedEvents.length}
                </span>
              </button>
            </div>

            {/* Batch Operations Toolbar */}
            {selectedEventIds.size > 0 && hasPermission("events.delete") && (
              <div className="bg-amber-50 border-2 border-amber-200 rounded-lg p-3 mb-4 flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-amber-700">
                  已選 {selectedEventIds.size} / {displayEvents.length} 個活動
                </span>
                <div className="flex gap-2 flex-wrap">
                  <button
                    onClick={() => {
                      const allIds = new Set(displayEvents.map(e => e.id));
                      setSelectedEventIds(allIds);
                    }}
                    className="text-xs bg-amber-50 text-amber-700 px-3 py-1.5 rounded-lg border border-amber-300 hover:bg-amber-100 transition-all font-medium"
                  >
                    全選
                  </button>
                  <button
                    onClick={() => setSelectedEventIds(new Set())}
                    className="text-xs bg-white text-gray-700 px-3 py-1.5 rounded-lg border border-gray-300 hover:bg-gray-50 transition-all"
                  >
                    取消全選
                  </button>
                  <button
                    onClick={() => {
                      const idsToDelete = Array.from(selectedEventIds);
                      const count = idsToDelete.length;
                      idsToDelete.forEach(id =>
                        deleteEventMutation.mutate({ id })
                      );
                      setSelectedEventIds(new Set());
                      showToast(`已刪除 ${count} 個活動`, "success");
                    }}
                    className="text-xs bg-red-500 text-white px-3 py-1.5 rounded-lg hover:bg-red-600 transition-all font-medium flex items-center gap-1"
                  >
                    <i className="fas fa-trash" />
                    刪除所選
                  </button>
                </div>
              </div>
            )}

            {/* Events */}
            <div className="space-y-3">
              {displayEvents.length === 0 ? (
                <div className="text-center text-gray-500 py-12">
                  <i className="fas fa-calendar-times text-4xl mb-3 text-gray-300 block" />
                  <p>
                    {searchQuery.trim()
                      ? `搜尋「${searchQuery}」無結果`
                      : `暫無活動`}
                  </p>
                  {currentListTab === "incomplete" &&
                    hasPermission("events.create") &&
                    !searchQuery.trim() && (
                      <button
                        onClick={() => openAddEventModal()}
                        className="mt-3 text-amber-700 hover:underline text-sm"
                      >
                        新增活動
                      </button>
                    )}
                </div>
              ) : (
                displayEvents.map(event => {
                  const isEnded = isEventEnded(event);
                  const status = isEnded ? "completed" : getEventStatus(event);
                  const isOngoing = status === "ongoing";
                  const typeConf = TYPE_CONFIG[event.type];
                  const goingCount = Object.values(event.attendance).filter(
                    v => v === "going"
                  ).length;
                  const myStatus =
                    currentUser?.role === "member"
                      ? event.attendance[String(currentUser.id)]
                      : null;

                  const isSelected = selectedEventIds.has(event.id);
                  const toggleEventSelection = (e: any) => {
                    e.stopPropagation();
                    const newSelected = new Set(selectedEventIds);
                    if (newSelected.has(event.id)) {
                      newSelected.delete(event.id);
                    } else {
                      newSelected.add(event.id);
                    }
                    setSelectedEventIds(newSelected);
                  };
                  const handleCardClick = () => {
                    if (hasPermission("events.delete")) {
                      // 主管和副主席點擊卡片只切換勾選狀態，完全不彈出詳情模態框
                      const newSelected = new Set(selectedEventIds);
                      if (newSelected.has(event.id)) {
                        newSelected.delete(event.id);
                      } else {
                        newSelected.add(event.id);
                      }
                      setSelectedEventIds(newSelected);
                    } else {
                      // 成员點擊卡片才彈出詳情
                      openEventModal(event.id);
                    }
                  };

                  return (
                    <div
                      key={event.id}
                      onClick={handleCardClick}
                      className={`event-card bg-white rounded-xl p-4 shadow-sm cursor-pointer ${typeConf.border} ${isOngoing ? "ongoing-card" : ""} ${isEnded ? "completed-card" : ""} ${isSelected ? "ring-2 ring-amber-500 bg-amber-50" : ""}`}
                    >
                      <div className="flex justify-between items-start gap-4">
                        {hasPermission("events.delete") && (
                          <div className="flex-shrink-0 pt-1">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e: any) => toggleEventSelection(e)}
                              className="w-5 h-5 text-amber-700 rounded cursor-pointer"
                            />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-2 flex-wrap">
                            <span
                              className={`text-xs px-2.5 py-1 rounded-full ${typeConf.color} font-medium flex items-center gap-1`}
                            >
                              <i className={`fas ${typeConf.icon} text-xs`} />
                              {typeConf.text}
                            </span>
                            {isOngoing && (
                              <span className="text-xs px-2 py-1 rounded-full bg-amber-100 text-amber-700 font-bold animate-pulse">
                                進行中
                              </span>
                            )}
                            {isEnded && (
                              <span className="text-xs px-2 py-1 rounded-full bg-green-100 text-green-700 font-bold">
                                已完結
                              </span>
                            )}
                            <span className="text-xs text-gray-500 flex items-center gap-1">
                              <i className="far fa-calendar" />
                              {formatDate(event.date)}
                            </span>
                          </div>
                          <h3 className="font-bold text-gray-800 mb-1 truncate">
                            {event.title}
                          </h3>
                          <p className="text-gray-600 text-sm mb-1 flex items-center gap-2">
                            <i className="far fa-clock text-gray-400 w-4" />
                            {typeof event.startTime === "object"
                              ? formatTimeObjectTo12(event.startTime)
                              : formatTime12Full(event.startTime)}{" "}
                            -{" "}
                            {typeof event.endTime === "object"
                              ? formatTimeObjectTo12(event.endTime)
                              : formatTime12Full(event.endTime)}
                          </p>
                          <p className="text-gray-600 text-sm flex items-center gap-2">
                            <i className="fas fa-map-marker-alt text-gray-400 w-4" />
                            <span className="truncate">{event.location}</span>
                          </p>
                          <div className="mt-2 pt-2 border-t border-gray-200 w-full">
                            <div className="text-xs text-gray-600 mb-1">
                              出席統計:
                            </div>
                            <div className="space-y-1">
                              {(() => {
                                const attendance = event.attendance;
                                return (
                                  <>
                                    {/* Going */}
                                    {(membersQuery.data || []).filter(
                                      m => attendance[String(m.id)] === "going"
                                    ).length > 0 && (
                                      <div className="text-xs">
                                        <span className="px-2 py-0.5 rounded bg-green-100 text-green-700 font-medium mr-1 inline-block">
                                          ✓ 出席
                                        </span>
                                        <span className="text-gray-700">
                                          {(membersQuery.data || [])
                                            .filter(
                                              m =>
                                                attendance[String(m.id)] ===
                                                "going"
                                            )
                                            .map(m => m.name)
                                            .join(", ")}
                                        </span>
                                      </div>
                                    )}
                                    {/* Not Going */}
                                    {(membersQuery.data || []).filter(
                                      m =>
                                        attendance[String(m.id)] === "not-going"
                                    ).length > 0 && (
                                      <div className="text-xs">
                                        <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 font-medium mr-1 inline-block">
                                          ✗ 不出席
                                        </span>
                                        <span className="text-gray-700">
                                          {(membersQuery.data || [])
                                            .filter(
                                              m =>
                                                attendance[String(m.id)] ===
                                                "not-going"
                                            )
                                            .map(m => m.name)
                                            .join(", ")}
                                        </span>
                                      </div>
                                    )}
                                    {/* Unknown */}
                                    {(membersQuery.data || []).filter(
                                      m =>
                                        attendance[String(m.id)] === "unknown"
                                    ).length > 0 && (
                                      <div className="text-xs">
                                        <span className="px-2 py-0.5 rounded bg-gray-200 text-gray-700 font-medium mr-1 inline-block">
                                          ? 待確認
                                        </span>
                                        <span className="text-gray-700">
                                          {(membersQuery.data || [])
                                            .filter(
                                              m =>
                                                attendance[String(m.id)] ===
                                                "unknown"
                                            )
                                            .map(m => m.name)
                                            .join(", ")}
                                        </span>
                                      </div>
                                    )}
                                  </>
                                );
                              })()}
                            </div>
                          </div>
                          {hasPermission("attendance.view") && (
                            <div className="mt-2 pt-2 border-t border-gray-200 w-full">
                              <div className="text-xs text-gray-600 mb-1">
                                出席狀態：
                              </div>
                              <div className="flex gap-1 flex-wrap">
                                {Object.entries(event.attendance).map(
                                  ([memberId, status]) => {
                                    const member = membersQuery.data?.find(
                                      m => m.id === parseInt(memberId)
                                    );
                                    if (!member) return null;
                                    return (
                                      <span
                                        key={memberId}
                                        className={`text-xs px-2 py-1 rounded ${
                                          status === "going"
                                            ? "bg-green-100 text-green-700"
                                            : status === "not-going"
                                              ? "bg-red-100 text-red-700"
                                              : "bg-gray-100 text-gray-600"
                                        }`}
                                      >
                                        {member.name}{" "}
                                        {status === "going"
                                          ? "✓"
                                          : status === "not-going"
                                            ? "✗"
                                            : "?"}
                                      </span>
                                    );
                                  }
                                )}
                                {membersQuery.data
                                  ?.filter(m => !event.attendance[String(m.id)])
                                  .map(member => (
                                    <span
                                      key={member.id}
                                      className="text-xs px-2 py-1 rounded bg-gray-100 text-gray-600"
                                    >
                                      {member.name} ?
                                    </span>
                                  ))}
                              </div>
                            </div>
                          )}
                          {currentUser?.role === "member" && (
                            <div className="mt-2 pt-2 border-t border-gray-200 w-full">
                              <div className="text-xs text-gray-600 mb-1">
                                您的出席狀態：
                              </div>
                              <div className="text-xs px-3 py-1 rounded inline-block bg-amber-50 text-amber-700 font-medium">
                                {myStatus === "going"
                                  ? "✓ 已確認出席"
                                  : myStatus === "not-going"
                                    ? "✗ 已確認不出席"
                                    : "? 待確認"}
                              </div>
                            </div>
                          )}
                          {event.notes && (
                            <div className="mt-2 pt-2 border-t border-gray-200 w-full">
                              <div className="text-xs text-gray-600 mb-1">
                                備註:
                              </div>
                              <div className="text-xs text-gray-700 bg-yellow-50 p-2 rounded border-l-2 border-yellow-300 whitespace-pre-wrap break-words">
                                {event.notes}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Members View (Admin only) */}
        {currentView === "members" && hasPermission("members.view") && (
          <div className="glass-panel rounded-2xl p-5 shadow-lg">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 mb-5">
              <h2 className="text-xl font-bold text-gray-800">樂隊成員管理</h2>
              <div className="flex gap-2 flex-wrap">
                {hasPermission("members.edit") && <button
                  onClick={handleResetAdminPassword}
                  className="bg-gray-100 text-gray-700 text-sm px-4 py-2 rounded-xl hover:bg-gray-200 transition-all flex items-center gap-2"
                >
                  <i className="fas fa-key" />
                  重設主管密碼
                </button>}
                {hasPermission("members.edit") && <button
                  onClick={handleResetViceAdminPassword}
                  className="bg-blue-50 text-blue-700 text-sm px-4 py-2 rounded-xl hover:bg-blue-100 transition-all flex items-center gap-2"
                >
                  <i className="fas fa-star" />
                  重設副主席密碼
                </button>}
              </div>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-5">
              <p className="text-amber-800 text-sm">
                <i className="fas fa-info-circle mr-2" />
                香港公眾假期已自動載入（2026年起）。
              </p>
            </div>

            {/* WhatsApp Number Settings */}

            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input type="search" value={memberSearch} onChange={event => setMemberSearch(event.target.value)} placeholder="搜尋姓名或樂器" aria-label="搜尋會員姓名或樂器" className="min-w-0 flex-1 rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-amber-400" />
                <select value={memberStatusFilter} onChange={event => setMemberStatusFilter(event.target.value as "all" | "needs-password")} aria-label="篩選會員狀態" className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-amber-400">
                  <option value="all">全部會員</option>
                  <option value="needs-password">未設定密碼</option>
                </select>
                <select value={memberPageSize} onChange={event => setMemberPageSize(Number(event.target.value))} aria-label="每頁顯示會員數量" className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-amber-400">
                  {[12, 24, 48].map(size => <option key={size} value={size}>每頁 {size} 人</option>)}
                </select>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-amber-900">
                <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={allVisibleMembersSelected} onChange={event => setSelectedMemberIds(previous => { const next = new Set(previous); visibleMemberIds.forEach(id => event.target.checked ? next.add(id) : next.delete(id)); return next; })} aria-label="選取目前頁面所有會員" />選取目前頁面 ({selectedMemberIds.size})</label>
                {hasPermission("members.delete") && <button type="button" disabled={selectedMemberIds.size === 0 || bulkDeleteMembersMutation.isPending} onClick={() => { const ids = [...selectedMemberIds]; if (window.confirm(`確定停用已選取的 ${ids.length} 位會員？資料會保留在垃圾桶，可稍後還原。`)) bulkDeleteMembersMutation.mutate({ ids, bandId: activeBandId }); }} className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{bulkDeleteMembersMutation.isPending ? "停用中…" : "批量停用選取會員"}</button>}
              </div>
            </div>
            {/* Month Filter for Attendance Statistics */}
            {/* Month Filter - Same as List View */}
            <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 mb-3 sm:mb-5 flex-wrap items-start sm:items-center">
              <DatePicker
                year={listYear}
                month={listMonth}
                yearOptions={yearOptions}
                onYearChange={y => setListYear(y)}
                onMonthChange={m => setListMonth(m)}
              />
            </div>

            {filteredMembers.length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                <i className="fas fa-users text-4xl mb-3 text-gray-300 block" />
                <p>{(membersQuery.data || []).length === 0 ? "暫無成員" : "找不到符合條件的會員"}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {visibleMembers.map(member => {
                  // Filter events by selected month
                  const monthEvents = (eventsQuery.data || []).filter(
                    (e: BandEvent) => {
                      const [year, month] = e.date.split("-");
                      const yearMatch = parseInt(year) === listYear;
                      const monthMatch =
                        parseInt(month) === listMonth + 1;
                      return yearMatch && monthMatch;
                    }
                  );
                  const eventCount = monthEvents.filter((e: BandEvent) => {
                    const att = e.attendance;
                    return att[String(member.id)] === "going";
                  }).length;
                  const notAttendingCount = monthEvents.filter(
                    (e: BandEvent) => {
                      const att = e.attendance;
                      return att[String(member.id)] === "not-going";
                    }
                  ).length;
                  const pendingCount = monthEvents.filter((e: BandEvent) => {
                    const att = e.attendance;
                    return att[String(member.id)] === "unknown"; // 只計真正按了「待確認」的，未回應的不計
                  }).length;
                  return (
                    <div
                      key={member.id}
                      className="bg-white rounded-xl p-4 shadow-sm border border-gray-200 hover:border-amber-200 transition-all"
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-3 min-w-0">
                          <input type="checkbox" checked={selectedMemberIds.has(member.id)} onChange={event => setSelectedMemberIds(previous => { const next = new Set(previous); if (event.target.checked) next.add(member.id); else next.delete(member.id); return next; })} aria-label={`選取會員 ${member.name}`} />
                          <MemberAvatar member={member} className="h-12 w-12 rounded-xl font-bold text-lg shadow-sm" />
                          <div>
                            <h4 className="font-bold text-gray-800">
                              {member.name}
                            </h4>
                            <p className="text-sm text-gray-500">
                              {member.instrument || "未設定職位"}
                            </p>
                            <p className={`mt-1 text-xs font-medium ${member.hasPassword ? "text-green-700" : "text-amber-700"}`}>
                              <i className={`fas ${member.hasPassword ? "fa-lock" : "fa-lock-open"} mr-1`} />
                              {member.hasPassword ? "密碼已設定" : "尚未設定密碼"}
                            </p>
                          </div>
                        </div>
                        <div className="flex gap-1.5">
                          {hasPermission("members.edit") && <button
                            onClick={() => handleResetMemberPassword(member.id)}
                            className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100 flex items-center justify-center transition-colors"
                            title="重設密碼"
                          >
                            <i className="fas fa-key text-xs" />
                          </button>}
                          {hasPermission("members.delete") && <button
                            onClick={() => handleDeleteMember(member.id)}
                            className="w-8 h-8 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 flex items-center justify-center transition-colors"
                            title="刪除成員"
                          >
                            <i className="fas fa-trash-alt text-xs" />
                          </button>}
                        </div>
                      </div>
                      <div className="mt-3 pt-3 border-t border-gray-200">
                        <div className="grid grid-cols-3 gap-2">
                          <div className="text-center">
                            <p className="text-xs text-green-600 font-bold">
                              {eventCount}
                            </p>
                            <p className="text-xs text-gray-500">出席</p>
                          </div>
                          <div className="text-center">
                            <p className="text-xs text-red-600 font-bold">
                              {notAttendingCount}
                            </p>
                            <p className="text-xs text-gray-500">不出席</p>
                          </div>
                          <div className="text-center">
                            <p className="text-xs text-gray-600 font-bold">
                              {pendingCount}
                            </p>
                            <p className="text-xs text-gray-500">待確認</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {filteredMembers.length > 0 && <div className="mt-5 flex items-center justify-center gap-3 text-sm text-gray-600">
              <button type="button" disabled={memberPage <= 1} onClick={() => setMemberPage(page => Math.max(1, page - 1))} className="rounded-lg border border-gray-200 bg-white px-3 py-2 disabled:opacity-40">上一頁</button>
              <span>第 {memberPage} / {memberTotalPages} 頁，共 {filteredMembers.length} 位</span>
              <button type="button" disabled={memberPage >= memberTotalPages} onClick={() => setMemberPage(page => Math.min(memberTotalPages, page + 1))} className="rounded-lg border border-gray-200 bg-white px-3 py-2 disabled:opacity-40">下一頁</button>
            </div>}
            {hasPermission("members.delete") && (
              <section className="mt-6 rounded-xl border border-red-200 bg-red-50/60 p-4">
                <div className="mb-3 flex min-w-0 items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-bold text-red-900">已刪除會員／垃圾桶</h3>
                    <p className="mt-1 text-xs leading-5 text-red-700">軟刪除會員會保留原 ID、Band 及出席紀錄。</p>
                  </div>
                  <button type="button" onClick={() => void deletedMembersQuery.refetch()} className="shrink-0 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100">重新整理</button>
                </div>
                {deletedMembersQuery.isFetching ? <p className="text-sm text-red-700">載入中…</p> : (deletedMembersQuery.data ?? []).length === 0 ? <p className="text-sm text-red-700">垃圾桶目前沒有會員。</p> : (
                  <div className="space-y-2">
                    {(deletedMembersQuery.data ?? []).map(member => (
                      <div key={member.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-red-100 bg-white p-3">
                        <div className="min-w-0"><p className="truncate font-semibold text-gray-800">{member.name}</p><p className="text-xs text-gray-500">{member.instrument || "未設定職位"} · {member.bandName ?? `Band #${member.bandId}`} · 刪除於 {member.deletedAt ? new Date(member.deletedAt).toLocaleString("zh-HK") : "—"}</p></div>
                        <div className="flex shrink-0 gap-2"><button type="button" disabled={restoreMemberMutation.isPending} onClick={() => restoreMemberMutation.mutate({ id: member.id, bandId: activeBandId })} className="rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">還原</button><button type="button" disabled={permanentlyDeleteMemberMutation.isPending} onClick={() => { if (window.confirm(`確定永久刪除會員「${member.name}」？此操作不可還原。`)) permanentlyDeleteMemberMutation.mutate({ id: member.id, bandId: activeBandId }); }} className="rounded-lg border border-red-300 bg-white px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-50">永久刪除</button></div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>
      )}

      {currentUser && (
        <>
          <nav
            aria-label="手機主導航"
            className={`unified-mobile-nav fixed inset-x-0 bottom-0 z-[950] grid grid-cols-4 gap-1 border-t border-amber-200 bg-[#fffaf0]/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-8px_24px_rgba(91,65,32,0.12)] backdrop-blur transition-[transform,opacity] duration-[250ms] ease-in-out will-change-transform ${isMobileNavVisible ? "translate-y-0 opacity-100" : "translate-y-full opacity-0 pointer-events-none"}`}
          >
            {hasPermission("calendar.view") && <button
              type="button"
              onClick={() => handleMobileViewChange("calendar")}
              className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold leading-4 ${currentView === "calendar" ? "bg-amber-200 text-amber-950" : "text-gray-600 hover:bg-amber-100"}`}
              aria-current={currentView === "calendar" ? "page" : undefined}
            >
              <i className="fas fa-calendar-alt text-base" aria-hidden="true" />
              <span>月曆</span>
            </button>}
            {hasPermission("events.view") && <button
              type="button"
              onClick={() => handleMobileViewChange("list")}
              className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold leading-4 ${currentView === "list" ? "bg-amber-200 text-amber-950" : "text-gray-600 hover:bg-amber-100"}`}
              aria-current={currentView === "list" ? "page" : undefined}
            >
              <i className="fas fa-list text-base" aria-hidden="true" />
              <span>活動</span>
            </button>}
            {hasPermission("members.view") && (
              <button
                type="button"
                onClick={() => handleMobileViewChange("members")}
                className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold leading-4 ${currentView === "members" ? "bg-amber-200 text-amber-950" : "text-gray-600 hover:bg-amber-100"}`}
                aria-current={currentView === "members" ? "page" : undefined}
              >
                <i className="fas fa-users text-base" aria-hidden="true" />
                <span>成員</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowBandManagement(false);
                setShowMobileMore(previous => !previous);
              }}
              className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-semibold leading-4 ${showMobileMore ? "bg-amber-200 text-amber-950" : "text-gray-600 hover:bg-amber-100"}`}
              aria-expanded={showMobileMore}
              aria-controls="mobile-more-panel"
            >
              <i className="fas fa-ellipsis-h text-base" aria-hidden="true" />
              <span>更多</span>
            </button>
          </nav>

          {showMobileMore && (
            <div
              className="fixed inset-0 z-[1100] bg-black/30"
              onClick={() => setShowMobileMore(false)}
              role="presentation"
            >
              <div
                id="mobile-more-panel"
                role="dialog"
                aria-label="更多功能"
                className="absolute inset-x-0 bottom-0 max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain rounded-t-3xl border border-amber-200 bg-[#fffaf0] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-12px_35px_rgba(91,65,32,0.2)]"
                onClick={event => event.stopPropagation()}
              >
                <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-amber-300" />
                <div className="mb-3 flex min-w-0 items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-gray-800">更多功能</h2>
                    <p className="break-words text-xs leading-5 text-gray-500">
                      {workspacesQuery.data?.find(workspace => workspace.id === activeBandId)?.name ?? "目前 Band"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMobileMore(false)}
                    className="shrink-0 rounded-lg px-2 py-1 text-gray-500 hover:bg-amber-100"
                    aria-label="關閉更多功能"
                  >
                    ✕
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {hasPermission("workspace.manage") && (
                    <button
                      type="button"
                      onClick={() => { setShowMobileMore(false); handleOpenBandManagement(); }}
                      className="flex min-h-12 items-center gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2 text-left text-sm font-medium text-gray-700 hover:bg-amber-100"
                    >
                      <i className="fas fa-layer-group w-5 text-center text-amber-700" aria-hidden="true" />
                      Band 管理
                    </button>
                  )}
                  {currentUser.role === "admin" && (
                    <button
                      type="button"
                      onClick={() => { setShowMobileMore(false); setShowPermissionSettings(true); }}
                      className="flex min-h-12 items-center gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2 text-left text-sm font-medium text-gray-700 hover:bg-amber-100"
                    >
                      <i className="fas fa-user-shield w-5 text-center text-amber-700" aria-hidden="true" />
                      角色權限設定
                    </button>
                  )}
                  {hasPermission("push.manage") && (
                    <button
                      type="button"
                      onClick={() => { setShowMobileMore(false); setShowPushNotificationSettings(true); }}
                      className="flex min-h-12 items-center gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2 text-left text-sm font-medium text-gray-700 hover:bg-amber-100"
                    >
                      <i className="fas fa-bell w-5 text-center text-amber-700" aria-hidden="true" />
                      通知設定
                    </button>
                  )}
                  {hasPermission("equipment.view") && <a
                    href={EQUIPMENT_LOAN_EMBED_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setShowMobileMore(false)}
                    className="flex min-h-12 items-center gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2 text-left text-sm font-medium text-gray-700 hover:bg-amber-100"
                  >
                    <i className="fas fa-toolbox w-5 text-center text-amber-700" aria-hidden="true" />
                    器材借用
                  </a>}
                  {hasPermission("help.view") && <button
                    type="button"
                    onClick={() => { setShowMobileMore(false); setShowWhatsAppGuide(true); }}
                    className="flex min-h-12 items-center gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2 text-left text-sm font-medium text-gray-700 hover:bg-amber-100"
                  >
                    <i className="fas fa-question-circle w-5 text-center text-amber-700" aria-hidden="true" />
                    幫助
                  </button>}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {currentUser && (
        <div
          ref={calendarExportRef}
          aria-hidden="true"
          data-calendar-export="true"
          style={{
            position: "fixed",
            left: "-10000px",
            top: 0,
            width: 960,
            height: 540,
            boxSizing: "border-box",
            padding: 24,
            overflow: "hidden",
            pointerEvents: "none",
            background: "#fffef5",
            color: "#374151",
            fontFamily: '"Noto Sans HK", "PingFang HK", "Microsoft JhengHei", sans-serif',
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 58, marginBottom: 10 }}>
            <div style={{ display: "flex", alignItems: "center", minWidth: 0, gap: 14 }}>
              <div style={{ width: 54, height: 54, flex: "0 0 auto", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", borderRadius: 10, background: "#fff7d6" }}>
                {activeBandLogoUrl ? (
                  <img
                    src={activeBandLogoUrl}
                    alt=""
                    crossOrigin="anonymous"
                    style={{ width: "100%", height: "100%", objectFit: "contain" }}
                  />
                ) : (
                  <span style={{ color: "#d4a017", fontSize: 30, lineHeight: 1 }}>♫</span>
                )}
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 24, lineHeight: 1.15, fontWeight: 800, color: "#3f2d13", overflowWrap: "anywhere" }}>
                  {activeWorkspace?.name || "目前 Band"}
                </div>
                <div style={{ marginTop: 4, fontSize: 18, lineHeight: 1.15, fontWeight: 700, color: "#6b4f20" }}>
                  {calendarYear}年 {exportMonthNames[calendarMonth]}
                </div>
              </div>
            </div>
            <div style={{ flex: "0 0 auto", color: "#8b6b2e", fontSize: 13, fontWeight: 600 }}>
              月曆
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 5, height: 24, marginBottom: 5, textAlign: "center", fontSize: 13, lineHeight: "24px", fontWeight: 700 }}>
            {["日", "一", "二", "三", "四", "五", "六"].map((weekday, index) => (
              <div key={weekday} style={{ color: index === 0 ? "#dc2626" : index === 6 ? "#2563eb" : "#6b7280" }}>{weekday}</div>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gridTemplateRows: `repeat(${Math.ceil((getFirstDayOfMonth(calendarYear, calendarMonth) + getDaysInMonth(calendarYear, calendarMonth)) / 7)}, minmax(0, 1fr))`, gap: 5, height: 395 }}>
            {renderCalendarExport()}
          </div>
        </div>
      )}

      {showPermissionSettings && currentUser?.role === "admin" && (
        <div
          className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/45 p-3 backdrop-blur-sm sm:p-5"
          role="presentation"
          onClick={() => setShowPermissionSettings(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="permission-settings-title"
            className="max-h-[90dvh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-amber-200 bg-[#fffaf0] p-4 shadow-2xl sm:p-6"
            onClick={event => event.stopPropagation()}
          >
            <div className="mb-4 flex min-w-0 items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id="permission-settings-title" className="break-words text-lg font-bold text-amber-950 sm:text-xl">
                  角色權限設定
                </h2>
                <p className="mt-1 break-words text-sm leading-5 text-gray-600">
                  目前 Band：{workspacesQuery.data?.find(workspace => workspace.id === activeBandId)?.name ?? "目前 Band"}
                </p>
                <p className="mt-1 text-xs leading-5 text-gray-500">主管擁有全部權限；以下設定只套用於目前 Band。</p>
              </div>
              <button
                type="button"
                onClick={() => setShowPermissionSettings(false)}
                className="shrink-0 rounded-lg px-3 py-2 text-gray-500 hover:bg-amber-100"
                aria-label="關閉角色權限設定"
              >
                ✕
              </button>
            </div>

            {permissionsQuery.isLoading ? (
              <div className="rounded-xl border border-amber-100 bg-white p-6 text-center text-sm text-gray-500">正在載入權限設定…</div>
            ) : (
              <div className="space-y-4">
                {ROLE_PERMISSION_DEFINITIONS.map(([category, definitions]) => (
                  <section key={category} className="overflow-hidden rounded-xl border border-amber-100 bg-white">
                    <div className="border-b border-amber-100 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900">{category}</div>
                    <div className="divide-y divide-amber-50">
                      {definitions.map(([key, label]) => {
                        const row = permissionsQuery.data?.find(permission => permission.key === key);
                        const toggle = (role: "vice_admin" | "member") => {
                          const enabled = role === "vice_admin" ? Boolean(row?.viceAdmin) : Boolean(row?.member);
                          setPermissionMutation.mutate({
                            bandId: activeBandId,
                            role,
                            permissionKey: key,
                            enabled: !enabled,
                          });
                        };
                        return (
                          <div key={key} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 px-3 py-2 sm:gap-4">
                            <span className="min-w-0 break-words text-sm leading-5 text-gray-700">{label}</span>
                            {(["vice_admin", "member"] as const).map(role => {
                              const enabled = role === "vice_admin" ? Boolean(row?.viceAdmin) : Boolean(row?.member);
                              const pending = permissionPendingKey.has(`${role}:${key}`);
                              return (
                                <button
                                  key={role}
                                  type="button"
                                  role="switch"
                                  aria-checked={enabled}
                                  disabled={pending}
                                  onClick={() => toggle(role)}
                                  className={`flex min-h-9 items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-left text-[11px] font-semibold transition sm:min-w-28 sm:px-3 sm:text-xs ${enabled ? "border-amber-300 bg-amber-100 text-amber-950" : "border-gray-200 bg-gray-50 text-gray-500"} ${pending ? "opacity-60" : ""}`}
                                >
                                  <span>{role === "vice_admin" ? "副主席" : "成員"}</span>
                                  <span aria-hidden="true" className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 ${enabled ? "bg-amber-500" : "bg-gray-300"}`}>
                                    <span className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${enabled ? "translate-x-4" : "translate-x-0"}`} />
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Toast */}
      {toast.visible && (
        <div
          style={{ zIndex: 99999 }}
          className={`pointer-events-none fixed bottom-6 left-1/2 -translate-x-1/2 sm:left-auto sm:translate-x-0 sm:right-6 px-6 py-4 rounded-2xl text-white text-sm font-semibold shadow-2xl toast-${toast.type} animate-in fade-in slide-in-from-bottom-4 flex items-center gap-2 min-w-[220px] max-w-[90vw] sm:max-w-sm`}
        >
          {toast.type === "success" && (
            <i className="fas fa-check-circle text-lg flex-shrink-0" />
          )}
          {toast.type === "error" && (
            <i className="fas fa-exclamation-circle text-lg flex-shrink-0" />
          )}
          {toast.type === "info" && (
            <i className="fas fa-info-circle text-lg flex-shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetPasswordState && currentUser && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[900] p-2 sm:p-4 backdrop-blur-sm overflow-y-auto">
          <div className="glass-panel rounded-xl sm:rounded-2xl w-full max-w-xs sm:max-w-sm md:max-w-md p-3 sm:p-4 md:p-6 modal-enter shadow-2xl my-2 sm:my-4 mx-auto max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-800">
                {resetPasswordState.type === "admin"
                  ? "重設主管密碼"
                  : resetPasswordState.type === "vice-admin"
                    ? "重設副主席密碼"
                    : `重設 ${resetPasswordState.memberName} 的密碼`}
              </h3>
              <button
                onClick={() => setResetPasswordState(null)}
                className="text-gray-400 hover:text-gray-600 text-xl"
              >
                ✗
              </button>
            </div>
            <div className="space-y-3">
              {(resetPasswordState.type === "admin" || resetPasswordState.type === "vice-admin") &&
              resetPasswordState.step === "current" ? (
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      現有主管密碼
                    </label>
                    <input
                      type="password"
                      autoFocus
                      value={resetPasswordState.currentPassword}
                      onChange={e =>
                        setResetPasswordState(prev =>
                          prev
                            ? { ...prev, currentPassword: e.target.value }
                            : null
                        )
                      }
                      onKeyDown={e =>
                        e.key === "Enter" && handleResetPasswordSubmit()
                      }
                      className="w-full px-3 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-sm"
                      placeholder="輸入現有密碼"
                    />
                  </div>
                  <button
                    onClick={handleResetPasswordSubmit}
                    className="w-full band-gradient text-white py-2.5 rounded-xl hover:shadow-lg transition-all font-medium text-sm"
                  >
                    <i className="fas fa-arrow-right mr-2" />
                    下一步
                  </button>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      新密碼（最少4個字元）
                    </label>
                    <input
                      type="password"
                      autoFocus
                      value={resetPasswordState.newPassword}
                      onChange={e =>
                        setResetPasswordState(prev =>
                          prev ? { ...prev, newPassword: e.target.value } : null
                        )
                      }
                      className="w-full px-3 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-sm"
                      placeholder="設定新密碼"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      確認新密碼
                    </label>
                    <input
                      type="password"
                      value={resetPasswordState.confirmPassword}
                      onChange={e =>
                        setResetPasswordState(prev =>
                          prev
                            ? { ...prev, confirmPassword: e.target.value }
                            : null
                        )
                      }
                      onKeyDown={e =>
                        e.key === "Enter" && handleResetPasswordSubmit()
                      }
                      className="w-full px-3 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-amber-400 outline-none text-sm"
                      placeholder="再次輸入新密碼"
                    />
                  </div>
                  <button
                    onClick={handleResetPasswordSubmit}
                    className="w-full band-gradient text-white py-2.5 rounded-xl hover:shadow-lg transition-all font-medium text-sm"
                  >
                    <i className="fas fa-check mr-2" />
                    確認重設
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Styles */}
      <style>{`
        .glass-panel {
          background: rgba(255, 255, 255, 0.95);
          backdrop-filter: blur(10px);
          border: 1px solid rgba(255, 255, 255, 0.3);
        }

        .band-gradient {
          background: linear-gradient(135deg, #F4D03F 0%, #D4A017 100%);
        }

        .modal-enter {
          animation: none;
        }

        @keyframes slideUp {
          from {
            opacity: 0;
            transform: translateY(20px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        .password-strength-bar {
          transition: all 0.3s ease;
        }

        .strength-weak {
          width: 33%;
          background: linear-gradient(90deg, #ef4444, #f87171);
        }

        .strength-medium {
          width: 66%;
          background: linear-gradient(90deg, #f59e0b, #fbbf24);
        }

        .strength-strong {
          width: 100%;
          background: linear-gradient(90deg, #10b981, #34d399);
        }

        .calendar-day {
          min-height: auto;
          background: white;
          border: 1px solid #e5e7eb;
          transition: all 0.2s ease;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          word-break: break-word;
        }

        @media (max-width: 768px) {
          .calendar-day {
            min-height: auto;
            padding: 0.75rem !important;
            font-size: 0.8rem;
            gap: 0.25rem;
          }
          .calendar-day .text-sm {
            font-size: 0.75rem !important;
          }
          .calendar-day .text-xs {
            font-size: 0.65rem !important;
          }
        }

        @media (max-width: 640px) {
          .calendar-day {
            min-height: auto;
            padding: 0.5rem !important;
            font-size: 0.75rem;
            gap: 0.2rem;
          }
          .calendar-day .text-sm {
            font-size: 0.7rem !important;
          }
          .calendar-day .text-xs {
            font-size: 0.6rem !important;
          }
          .calendar-day .space-y-0\.5 {
            gap: 0.125rem !important;
          }
        }

        @media (max-width: 480px) {
          .calendar-day {
            min-height: auto;
            padding: 0.375rem !important;
            font-size: 0.65rem;
            gap: 0.15rem;
          }
          .calendar-day .text-sm {
            font-size: 0.65rem !important;
          }
          .calendar-day .text-xs {
            font-size: 0.55rem !important;
          }
          .calendar-day .space-y-0\.5 {
            gap: 0.1rem !important;
          }
          .calendar-day .py-0\.5 {
            padding-top: 0.2rem !important;
            padding-bottom: 0.2rem !important;
          }
        }

        .calendar-day:hover {
          border-color: #a78bfa;
          background: #f3f0ff;
        }

        .completed-day {
          background: #f9fafb !important;
          border-color: #e5e7eb !important;
        }

        .today {
          border-color: #a78bfa;
          background: rgba(167, 139, 250, 0.1);
        }

        .nav-tab {
          flex: 1;
          padding: 0.75rem;
          border-radius: 0.75rem;
          background: transparent;
          color: #6b7280;
          font-size: 0.875rem;
          font-weight: 500;
          transition: all 0.2s ease;
          border: none;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 0.5rem;
        }

        .nav-tab.active {
          background: linear-gradient(135deg, #F4D03F 0%, #D4A017 100%);
          color: #5D3A00;
          box-shadow: 0 4px 6px rgba(212, 160, 23, 0.3);
        }

        .nav-tab:hover:not(.active) {
          background: #f3f4f6;
          color: #374151;
        }

        .list-tab-btn {
          padding: 0.75rem 1rem;
          border-radius: 0.75rem;
          background: linear-gradient(135deg, #F4D03F 0%, #D4A017 100%);
          color: #5D3A00;
          font-weight: 500;
          border: none;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .list-tab-btn:not(:has(.active)) {
          background: #f3f4f6;
          color: #6b7280;
        }

        .event-card {
          transition: all 0.2s ease;
          border-left: 4px solid;
        }

        .event-card:hover {
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
          transform: translateY(-2px);
        }

        .ongoing-card {
          background: linear-gradient(135deg, rgba(251, 191, 36, 0.05), rgba(251, 146, 60, 0.05));
          border-left-color: #f59e0b;
        }

        .completed-card {
          opacity: 0.7;
          background: #f9fafb;
        }

        .attendance-btn {
          padding: 0.75rem;
          border-radius: 0.75rem;
          border: 2px solid #e5e7eb;
          background: white;
          color: #6b7280;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.001s linear !important;
          display: flex;
          align-items: center;
          justify-content: center;
          touch-action: manipulation;
          -webkit-tap-highlight-color: transparent;
          user-select: none;
          -webkit-user-select: none;
          will-change: transform, background-color, border-color;
        }

        .attendance-btn:active {
          transform: scale(0.93);
          transition: all 0.001s linear !important;
        }

        .attendance-btn.going {
          background: #dcfce7;
          border-color: #22c55e;
          color: #16a34a;
        }

        .attendance-btn.not-going {
          background: #fee2e2;
          border-color: #ef4444;
          color: #dc2626;
        }

        .attendance-btn.pending:hover {
          border-color: #a78bfa;
          background: #f3f0ff;
        }

        .time-select {
          padding: 0.5rem;
          border: none;
          background: transparent;
          font-size: 0.875rem;
          font-weight: 500;
          outline: none;
          cursor: pointer;
        }

        .toast-success {
          background: linear-gradient(135deg, #10b981 0%, #059669 100%);
        }

        .toast-error {
          background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%);
        }

        .toast-info {
          background: linear-gradient(135deg, #F4D03F 0%, #D4A017 100%);
          color: #5D3A00;
        }

        @keyframes fadeIn {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }

        @keyframes slideInFromBottom {
          from {
            transform: translateY(20px);
            opacity: 0;
          }
          to {
            transform: translateY(0);
            opacity: 1;
          }
        }

        .animate-in,
        .fade-in,
        .slide-in-from-bottom-4 {
          animation: none;
        }
      `}</style>
    </div>
  );
}
