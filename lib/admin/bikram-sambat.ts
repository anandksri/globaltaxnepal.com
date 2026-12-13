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

export function normalizeDateInput(value: string) {
  if (!value) return "";
  return isValidBsDate(value) ? bsDateToAdDate(value) : value;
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

export function todayBsDate() {
  return adDateToBsDate(new Date());
}
