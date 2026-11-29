import { supabase } from "./supabase.js";
import { getTodayIST, formatDateDMY, formatCurrency, roundMoney, escapeHTML, exportToCSV } from "./utils.js";
import { printGenericReport } from "./printing.js";

let lastReportPayload = null;

export function initReportsModule() {
  document.getElementById("generate-report-btn")?.addEventListener("click", generateActiveReport);
  document.getElementById("print-report-btn")?.addEventListener("click", () => {
    if (lastReportPayload) printGenericReport(lastReportPayload);
  });
  document.getElementById("export-report-csv-btn")?.addEventListener("click", () => {
    if (!lastReportPayload) return;
    exportToCSV(`malabar_${lastReportPayload.type}`, lastReportPayload.headers, lastReportPayload.rows);
  });
}

export async function generateActiveReport() {
  const type = document.getElementById("report-type-select")?.value || "outstanding";
  const fromDate = document.getElementById("report-date-from")?.value || getTodayIST();
  const toDate = document.getElementById("report-date-to")?.value || getTodayIST();
  const container = document.getElementById("report-output-container");
  if (!container) return;

  container.innerHTML = `<div class="text-center text-muted" style="padding:20px;">Generating report...</div>`;

  try {
    let headers = [];
    let rows = [];
    let title = "";

    if (type === "outstanding") {
      title = "Outstanding Balances Report";
      const { data } = await supabase.from("v_store_balances").select("*").order("sort_order", { ascending: true });
      headers = ["Code", "Shop Name", "Route", "Phone", "Opening Bal", "Total Billed", "Total Paid", "Current Due"];
      rows = (data || []).map((s) => [
        s.store_code,
        s.name,
        s.area,
        s.phone || "-",
        roundMoney(s.opening_balance),
        roundMoney(s.total_billed),
        roundMoney(s.total_paid),
        roundMoney(s.current_balance)
      ]);
    } else if (type === "daily_sales") {
      title = `Daily Sales Report (${formatDateDMY(fromDate)} to ${formatDateDMY(toDate)})`;
      const { data } = await supabase
        .from("orders")
        .select("delivery_date, total_amount")
        .gte("delivery_date", fromDate)
        .lte("delivery_date", toDate)
        .neq("status", "cancelled");

      const grouped = {};
      (data || []).forEach((o) => {
        if (!grouped[o.delivery_date]) grouped[o.delivery_date] = { count: 0, total: 0 };
        grouped[o.delivery_date].count += 1;
        grouped[o.delivery_date].total = roundMoney(grouped[o.delivery_date].total + Number(o.total_amount || 0));
      });

      headers = ["Date", "Orders Count", "Total Sales (₹)"];
      rows = Object.keys(grouped)
        .sort()
        .map((d) => [formatDateDMY(d), grouped[d].count, grouped[d].total.toFixed(2)]);
    } else if (type === "payment_collection") {
      title = `Payment Collection Report (${formatDateDMY(fromDate)} to ${formatDateDMY(toDate)})`;
      const { data } = await supabase
        .from("payments")
        .select("receipt_number, payment_date, payment_method, amount, stores(name)")
        .gte("payment_date", fromDate)
        .lte("payment_date", toDate)
        .eq("status", "completed")
        .order("payment_date", { ascending: false });

      headers = ["Receipt #", "Date", "Shop", "Method", "Amount (₹)"];
      rows = (data || []).map((p) => [
        p.receipt_number,
        formatDateDMY(p.payment_date),
        p.stores?.name || "-",
        p.payment_method,
        Number(p.amount || 0).toFixed(2)
      ]);
    } else if (type === "shop_summary") {
      title = `Shop-wise Sales & Collection (${formatDateDMY(fromDate)} to ${formatDateDMY(toDate)})`;
      const [storesRes, ordersRes, pmtsRes] = await Promise.all([
        supabase.from("stores").select("id, store_code, name, area").order("sort_order", { ascending: true }),
        supabase.from("orders").select("store_id, total_amount").gte("delivery_date", fromDate).lte("delivery_date", toDate).neq("status", "cancelled"),
        supabase.from("payments").select("store_id, amount").gte("payment_date", fromDate).lte("payment_date", toDate).eq("status", "completed")
      ]);

      const salesMap = {};
      (ordersRes.data || []).forEach((o) => {
        salesMap[o.store_id] = roundMoney((salesMap[o.store_id] || 0) + Number(o.total_amount || 0));
      });

      const paidMap = {};
      (pmtsRes.data || []).forEach((p) => {
        paidMap[p.store_id] = roundMoney((paidMap[p.store_id] || 0) + Number(p.amount || 0));
      });

      headers = ["Code", "Shop Name", "Route", "Period Sales (₹)", "Period Collected (₹)"];
      rows = (storesRes.data || []).map((s) => [
        s.store_code,
        s.name,
        s.area,
        (salesMap[s.id] || 0).toFixed(2),
        (paidMap[s.id] || 0).toFixed(2)
      ]);
    } else if (type === "product_summary") {
      title = `Product-wise Sales Report (${formatDateDMY(fromDate)} to ${formatDateDMY(toDate)})`;
      const { data } = await supabase
        .from("order_items")
        .select("quantity, total, products(name_ml), orders!inner(delivery_date, status)")
        .gte("orders.delivery_date", fromDate)
        .lte("orders.delivery_date", toDate)
        .neq("orders.status", "cancelled");

      const prodMap = {};
      (data || []).forEach((row) => {
        const name = row.products?.name_ml || "Item";
        if (!prodMap[name]) prodMap[name] = { qty: 0, amt: 0 };
        prodMap[name].qty += Number(row.quantity || 0);
        prodMap[name].amt = roundMoney(prodMap[name].amt + Number(row.total || 0));
      });

      headers = ["Product", "Total Quantity", "Total Value (₹)"];
      rows = Object.keys(prodMap).map((k) => [k, prodMap[k].qty, prodMap[k].amt.toFixed(2)]);
    }

    lastReportPayload = { type, title, headers, rows };

    if (rows.length === 0) {
      container.innerHTML = `<div class="text-center text-muted" style="padding:20px;">No records found for this report.</div>`;
      return;
    }

    container.innerHTML = `
      <table>
        <thead>
          <tr>${headers.map((h) => `<th>${escapeHTML(h)}</th>`).join("")}</tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (r) =>
                `<tr>${r
                  .map((cell, idx) => {
                    const text = typeof cell === "number" ? formatCurrency(cell) : String(cell);
                    return `<td>${idx === r.length - 1 ? `<strong>${escapeHTML(text)}</strong>` : escapeHTML(text)}</td>`;
                  })
                  .join("")}</tr>`
            )
            .join("")}
        </tbody>
      </table>
    `;
  } catch (err) {
    console.error("Report error:", err);
    container.innerHTML = `<div class="text-danger text-center" style="padding:20px;">Error generating report: ${escapeHTML(err.message)}</div>`;
  }
}
