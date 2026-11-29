import { supabase } from "./supabase.js";
import { getTodayIST, formatDateDMY, formatCurrency, roundMoney, showToast, escapeHTML, exportToCSV } from "./utils.js";
import { getStoresCache } from "./stores.js";
import { printShopStatement } from "./printing.js";

let currentStatementData = null;

export function initLedgerModule() {
  document.getElementById("ledger-store-select")?.addEventListener("change", () => refreshLedgerIfSelected());
  document.getElementById("ledger-period-filter")?.addEventListener("change", () => {
    const period = document.getElementById("ledger-period-filter").value;
    const showCustom = period === "custom";
    document.getElementById("ledger-from-group").style.display = showCustom ? "block" : "none";
    document.getElementById("ledger-to-group").style.display = showCustom ? "block" : "none";
    if (!showCustom) refreshLedgerIfSelected();
  });
  document.getElementById("ledger-date-from")?.addEventListener("change", () => refreshLedgerIfSelected());
  document.getElementById("ledger-date-to")?.addEventListener("change", () => refreshLedgerIfSelected());

  document.getElementById("print-statement-btn")?.addEventListener("click", () => {
    if (currentStatementData) printShopStatement(currentStatementData);
  });

  document.getElementById("export-ledger-csv-btn")?.addEventListener("click", () => {
    if (!currentStatementData) return;
    const headers = ["Date", "Reference", "Description", "Debit", "Credit", "Running Balance"];
    const rows = currentStatementData.rows.map((r) => [
      r.entry_date,
      r.ref_no,
      r.description,
      r.debit,
      r.credit,
      r.running_balance
    ]);
    exportToCSV(`ledger_${currentStatementData.store.store_code}`, headers, rows);
  });
}

function getLedgerDateBounds() {
  const period = document.getElementById("ledger-period-filter")?.value || "month";
  const today = getTodayIST();
  const base = new Date(`${today}T00:00:00+05:30`);

  if (period === "all") return { fromDate: null, toDate: null };
  if (period === "today") return { fromDate: today, toDate: today };
  if (period === "week") {
    const w = new Date(base);
    w.setDate(w.getDate() - w.getDay());
    return { fromDate: w.toISOString().slice(0, 10), toDate: today };
  }
  if (period === "month") {
    return { fromDate: `${today.slice(0, 7)}-01`, toDate: today };
  }
  if (period === "prev_month") {
    const firstCur = new Date(base.getFullYear(), base.getMonth(), 1);
    const lastPrev = new Date(firstCur - 1);
    const firstPrev = new Date(lastPrev.getFullYear(), lastPrev.getMonth(), 1);
    return {
      fromDate: firstPrev.toISOString().slice(0, 10),
      toDate: lastPrev.toISOString().slice(0, 10)
    };
  }
  return {
    fromDate: document.getElementById("ledger-date-from")?.value || null,
    toDate: document.getElementById("ledger-date-to")?.value || null
  };
}

export async function refreshLedgerIfSelected() {
  const storeId = document.getElementById("ledger-store-select")?.value;
  const tbody = document.getElementById("ledger-entries-tbody");
  const summaryCards = document.getElementById("ledger-summary-cards");
  const printBtn = document.getElementById("print-statement-btn");
  const csvBtn = document.getElementById("export-ledger-csv-btn");

  if (!storeId) {
    if (summaryCards) summaryCards.style.display = "none";
    if (printBtn) printBtn.disabled = true;
    if (csvBtn) csvBtn.disabled = true;
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted">Select a shop above to view its account statement.</td></tr>`;
    }
    return;
  }

  const { fromDate, toDate } = getLedgerDateBounds();

  try {
    const { data: entries, error } = await supabase
      .from("ledger_entries")
      .select("*")
      .eq("store_id", storeId)
      .order("entry_date", { ascending: true })
      .order("created_at", { ascending: true });

    if (error) throw error;

    const allEntries = entries || [];
    let openingBalance = 0;
    const periodEntries = [];

    for (const e of allEntries) {
      const delta = roundMoney(Number(e.debit || 0) - Number(e.credit || 0));
      if (fromDate && e.entry_date < fromDate) {
        openingBalance = roundMoney(openingBalance + delta);
      } else if (toDate && e.entry_date > toDate) {
        continue;
      } else {
        periodEntries.push(e);
      }
    }

    let running = openingBalance;
    let totalDebits = 0;
    let totalCredits = 0;

    const rows = periodEntries.map((e) => {
      const deb = roundMoney(e.debit || 0);
      const cred = roundMoney(e.credit || 0);
      totalDebits = roundMoney(totalDebits + deb);
      totalCredits = roundMoney(totalCredits + cred);
      running = roundMoney(running + deb - cred);

      return {
        entry_date: e.entry_date,
        ref_no: e.ref_no || "-",
        description: e.description,
        debit: deb,
        credit: cred,
        running_balance: running
      };
    });

    const closingBalance = running;
    const store = getStoresCache().find((s) => s.store_id === storeId) || { name: "Shop", store_code: "" };

    currentStatementData = {
      store,
      fromDate,
      toDate,
      openingBalance,
      totalDebits,
      totalCredits,
      closingBalance,
      rows
    };

    document.getElementById("stmt-opening-bal").textContent = formatCurrency(openingBalance);
    document.getElementById("stmt-total-debits").textContent = formatCurrency(totalDebits);
    document.getElementById("stmt-total-credits").textContent = formatCurrency(totalCredits);
    document.getElementById("stmt-closing-bal").textContent = formatCurrency(closingBalance);
    summaryCards.style.display = "grid";
    printBtn.disabled = false;
    csvBtn.disabled = false;

    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted">No transactions in selected period. Opening balance: ${formatCurrency(openingBalance)}</td></tr>`;
    } else {
      tbody.innerHTML = rows
        .map(
          (r) => `
          <tr>
            <td>${formatDateDMY(r.entry_date)}</td>
            <td><small>${escapeHTML(r.ref_no)}</small></td>
            <td>${escapeHTML(r.description)}</td>
            <td>${r.debit > 0 ? `<strong class="text-danger">${formatCurrency(r.debit)}</strong>` : "-"}</td>
            <td>${r.credit > 0 ? `<strong class="text-success">${formatCurrency(r.credit)}</strong>` : "-"}</td>
            <td><strong>${formatCurrency(r.running_balance)}</strong></td>
          </tr>
        `
        )
        .join("");
    }
  } catch (err) {
    console.error("Ledger load error:", err);
    showToast("Failed to load shop ledger: " + err.message, "error");
  }
}
