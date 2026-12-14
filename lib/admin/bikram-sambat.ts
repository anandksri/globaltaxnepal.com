import { ADToBS, BSToAD } from "bikram-sambat-js";

export function isValidBsDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  try {
    const ad = BSToAD(value);
    return /^\d{4}-\d{2}-\d{2}$/.test(ad) && ADToBS(ad) === value;
  } catch {
    return false;
  }
}

export function bsDateToAdDate(value: string) {
  if (!value) return "";
  return isValidBsDate(value) ? BSToAD(value) : "";
}

// Dates typed by users are always BS. A value that is not a valid BS date is marked invalid
// rather than being passed on as AD, so the two calendars can never be mixed up silently.
export const invalidDateInput = "invalid-date";

export function normalizeDateInput(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return isValidBsDate(trimmed) ? bsDateToAdDate(trimmed) : invalidDateInput;
}

// Keeps a BS text field in YYYY-MM-DD shape while the user types digits.
export function formatBsDateInput(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}

export function adDateToBsDate(value: Date | string | null | undefined) {
  if (!value) return "";
  const ad = value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ad)) return "";
  try {
    return ADToBS(ad);
  } catch {
    return "";
  }
}

export function formatBsDate(value: Date | string | null | undefined) {
  const bs = adDateToBsDate(value);
  return bs ? `${bs} BS` : "—";
}

export function formatBsDateTime(value: Date | null | undefined) {
  if (!value) return "—";
  const date = formatBsDate(value);
  const time = value.toLocaleTimeString("en-NP", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kathmandu",
  });
  return `${date} ${time}`;
}

const nepalOffsetMs = (5 * 60 + 45) * 60 * 1000;

// Nepal is UTC+05:45, so the UTC date is a day behind for the first hours of each local day.
export function todayAdDate() {
  return new Date(Date.now() + nepalOffsetMs).toISOString().slice(0, 10);
}

export function todayBsDate() {
  return adDateToBsDate(todayAdDate());
}

export function dateOrToday(value: string) {
  return normalizeDateInput(value) || todayAdDate();
}
