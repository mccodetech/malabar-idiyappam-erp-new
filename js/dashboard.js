import { supabase } from "./supabase.js";
import { getTodayIST, formatCurrency, roundMoney } from "./utils.js";

export function initDashboard() {
  const periodSelect = document.getElementById("dash-period-filter");
  const customBox = document.getElementById("dash-custom-dates");
  const applyBtn = document.getElementById("dash-apply-custom");

  periodSelect?.addEventListener("change", () => {
    if (periodSelect.value === "custom") {
      customBox.style.display = "flex";
    } else {
      customBox.style.display = "none";
      refreshDashboard();
    }
  });

  applyBtn?.addEventListener("click", () => refreshDashboard());
}

function getDateRangeFromFilter() {
  const today = getTodayIST();
  const period = document.getElementById("dash-period-filter")?.value || "today";
  const baseDate = new Date(`${today}T00:00:00+05:30`);

  if (period === "today") {
    return { from: today, to: today };
  }
  if (period === "yesterday") {
    const y = new Date(baseDate);
    y.setDate(y.getDate() - 1);
    const yStr = y.toISOString().slice(0, 10);
    return { from: yStr, to: yStr };
  }
  if (period === "week") {
    const w = new Date(baseDate);
    w.setDate(w.getDate() - w.getDay());
    return { from: w.toISOString().slice(0, 10), to: today };
  }
  if (period === "month") {
    return { from: `${today.slice(0, 7)}-01`, to: today };
  }
  return {
    from: document.getElementById("dash-date-from")?.value || today,
    to: document.getElementById("dash-date-to")?.value || today
  };
}

export async function refreshDashboard() {
  const { from, to } = getDateRangeFromFilter();

  try {
    const [ordersRes, paymentsRes, balancesRes] = await Promise.all([
      supabase
        .from("orders")
        .select("id, status, total_amount, delivery_date")
        .gte("delivery_date", from)
        .lte("delivery_date", to)
        .neq("status", "cancelled"),
      supabase
        .from("payments")
        .select("id, amount, status, payment_date")
        .gte("payment_date", from)
        .lte("payment_date", to)
        .eq("status", "completed"),
      supabase
        .from("v_store_balances")
        .select("store_id, is_active, current_balance")
    ]);

    const orders = ordersRes.data || [];
    const payments = paymentsRes.data || [];
    const balances = balancesRes.data || [];

    const periodSales = roundMoney(orders.reduce((sum, o) => sum + Number(o.total_amount || 0), 0));
    const periodOrdersCount = orders.length;
    const deliveredCount = orders.filter((o) => o.status === "delivered").length;
    const periodCollected = roundMoney(payments.reduce((sum, p) => sum + Number(p.amount || 0), 0));
    const periodNetDue = roundMoney(Math.max(0, periodSales - periodCollected));

    const activeShops = balances.filter((b) => b.is_active).length;
    const totalOutstanding = roundMoney(
      balances.reduce((sum, b) => sum + Math.max(0, Number(b.current_balance || 0)), 0)
    );
    const shopsWithDue = balances.filter((b) => Number(b.current_balance || 0) > 0).length;

    document.getElementById("kpi-period-sales").innerText = formatCurrency(periodSales);
    document.getElementById("kpi-period-orders").innerText = periodOrdersCount;
    document.getElementById("kpi-period-collected").innerText = formatCurrency(periodCollected);
    document.getElementById("kpi-period-due").innerText = formatCurrency(periodNetDue);
    document.getElementById("kpi-total-outstanding").innerText = formatCurrency(totalOutstanding);
    document.getElementById("kpi-active-shops").innerText = activeShops;
    document.getElementById("kpi-delivered-count").innerText = deliveredCount;
    document.getElementById("kpi-pending-shops").innerText = shopsWithDue;
  } catch (err) {
    console.error("Dashboard KPI error:", err);
  }
}
