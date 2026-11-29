import { APP_CONFIG } from "./config.js";
import { supabase, isOnline } from "./js/supabase.js";
import { getTodayIST, getCurrentMonthIST, showToast } from "./js/utils.js";
import { initAuth, enforceRolePermissions } from "./js/auth.js";
import { initDashboard, refreshDashboard } from "./js/dashboard.js";
import { initStoresModule, loadStoresAndProducts } from "./js/stores.js";
import { initOrdersModule, loadOrdersData } from "./js/orders.js";
import { initPaymentsModule, loadPaymentsData } from "./js/payments.js";
import { initLedgerModule, refreshLedgerIfSelected } from "./js/ledger.js";
import { initReportsModule, generateActiveReport } from "./js/reports.js";

const TAB_TITLES = {
  "tab-dashboard": "Dashboard",
  "tab-bulk-orders": "Bulk Order Entry",
  "tab-single-order": "Single Order Entry",
  "tab-orders-list": "Order History & Billing",
  "tab-production": "Production & Packaging",
  "tab-delivery": "Daily Delivery Sheet",
  "tab-payments": "Payment Collection",
  "tab-ledger": "Shop Account Ledger",
  "tab-calendar": "Monthly Calendar",
  "tab-reports": "Financial Reports",
  "tab-stores": "Stores Directory"
};

let realtimeChannel = null;

document.addEventListener("DOMContentLoaded", () => {
  setupNetworkListeners();
  setupNavigation();
  setupModals();
  setDefaultDates();

  initAuth(async (session, profile) => {
    document.getElementById("auth-screen").style.display = "none";
    document.getElementById("app-screen").style.display = "flex";
    document.getElementById("sidebar-user-info").innerHTML =
      `<i class="fa-solid fa-user-shield"></i> ${profile.full_name} (${profile.role.toUpperCase()})`;

    enforceRolePermissions(profile.role);

    initDashboard();
    initStoresModule();
    initOrdersModule();
    initPaymentsModule();
    initLedgerModule();
    initReportsModule();

    await fullDataSync();
    subscribeToRealtimeUpdates();
  });

  document.getElementById("global-refresh-btn")?.addEventListener("click", async () => {
    const icon = document.getElementById("refresh-icon");
    icon?.classList.add("fa-spin");
    await fullDataSync();
    icon?.classList.remove("fa-spin");
    showToast("Database synchronized", "success");
  });
});

export async function fullDataSync() {
  await loadStoresAndProducts();
  await Promise.all([
    loadOrdersData(),
    loadPaymentsData(),
    refreshDashboard()
  ]);
  refreshLedgerIfSelected();
}

function setupNetworkListeners() {
  const banner = document.getElementById("network-banner");
  const updateStatus = () => {
    if (!banner) return;
    banner.style.display = isOnline() ? "none" : "block";
  };
  window.addEventListener("online", () => {
    updateStatus();
    showToast("Back online. Syncing latest records...", "success");
    fullDataSync();
  });
  window.addEventListener("offline", updateStatus);
  updateStatus();
}

function setupNavigation() {
  const switchTab = (tabId) => {
    document.querySelectorAll(".section-view").forEach((sec) => sec.classList.remove("active"));
    document.querySelectorAll(".nav-link").forEach((link) => {
      link.classList.toggle("active", link.dataset.tab === tabId);
    });

    const target = document.getElementById(tabId);
    if (target) target.classList.add("active");
    document.getElementById("page-title").innerText = TAB_TITLES[tabId] || "Dashboard";

    if (tabId === "tab-dashboard") refreshDashboard();
    if (tabId === "tab-reports") generateActiveReport();
  };

  document.querySelectorAll(".nav-link").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      switchTab(link.dataset.tab);
    });
  });

  document.querySelectorAll("[data-jump]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.jump));
  });
}

function setupModals() {
  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.getElementById(btn.dataset.closeModal)?.classList.remove("active");
    });
  });
}

function setDefaultDates() {
  const today = getTodayIST();
  const month = getCurrentMonthIST();

  [
    "bulk-order-date",
    "single-order-date",
    "single-delivery-date",
    "history-date-filter",
    "production-date-filter",
    "delivery-date-filter",
    "payment-date",
    "report-date-from",
    "report-date-to",
    "dash-date-from",
    "dash-date-to"
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (el && !el.value) el.value = today;
  });

  const calPicker = document.getElementById("calendar-month-picker");
  if (calPicker && !calPicker.value) calPicker.value = month;

  const routeSelectIds = [
    "bulk-route-filter",
    "single-order-route",
    "production-route-filter",
    "delivery-route-filter",
    "reg-route",
    "edit-route"
  ];
  routeSelectIds.forEach((id) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    APP_CONFIG.ROUTES.forEach((r) => {
      const opt = document.createElement("option");
      opt.value = r;
      opt.textContent = r;
      sel.appendChild(opt);
    });
  });
}

function subscribeToRealtimeUpdates() {
  if (realtimeChannel) supabase.removeChannel(realtimeChannel);

  realtimeChannel = supabase
    .channel("malabar-erp-realtime")
    .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => {
      loadOrdersData();
      refreshDashboard();
      refreshLedgerIfSelected();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "payments" }, () => {
      loadPaymentsData();
      refreshDashboard();
      refreshLedgerIfSelected();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "stores" }, () => {
      loadStoresAndProducts();
      refreshDashboard();
    })
    .subscribe();

  window.addEventListener("beforeunload", () => {
    if (realtimeChannel) supabase.removeChannel(realtimeChannel);
  });
}
