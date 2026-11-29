import { APP_CONFIG } from "../config.js";

export function getTodayIST() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_CONFIG.TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  return formatter.format(new Date());
}

export function getCurrentMonthIST() {
  return getTodayIST().slice(0, 7);
}

export function formatDateDMY(dateStr) {
  if (!dateStr) return "-";
  const clean = String(dateStr).split("T")[0];
  const parts = clean.split("-");
  if (parts.length !== 3) return clean;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

export function formatCurrency(amount) {
  const num = Number(amount || 0);
  return `${APP_CONFIG.CURRENCY_SYMBOL}${num.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

export function roundMoney(val) {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

export function parseQuantityBreakdown(input) {
  if (input === null || input === undefined) {
    return { total: 0, raw: "", packets: [] };
  }
  const str = String(input).trim();
  if (!str) return { total: 0, raw: "", packets: [] };

  const packets = str
    .split("+")
    .map((part) => parseInt(part.trim(), 10))
    .filter((num) => !isNaN(num) && num > 0);

  const total = packets.reduce((acc, n) => acc + n, 0);
  return {
    total,
    raw: packets.length > 0 ? packets.join("+") : "",
    packets
  };
}

export function generateIdempotencyKey(prefix = "txn") {
  const uid =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${uid}`;
}

export function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  const icons = {
    success: "fa-circle-check",
    error: "fa-circle-exclamation",
    warning: "fa-triangle-exclamation",
    info: "fa-circle-info"
  };
  toast.innerHTML = `<i class="fa-solid ${icons[type] || icons.info}"></i><span>${escapeHTML(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("fade-out");
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

export function escapeHTML(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function exportToCSV(filename, headers, rows) {
  const csvLines = [
    headers.join(","),
    ...rows.map((row) =>
      row
        .map((cell) => {
          const val = cell === null || cell === undefined ? "" : String(cell);
          return `"${val.replace(/"/g, '""')}"`;
        })
        .join(",")
    )
  ];
  const blob = new Blob(["\uFEFF" + csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filename}_${getTodayIST()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
