import { supabase } from "./supabase.js";
import { APP_CONFIG } from "../config.js";
import { getTodayIST, formatDateDMY, formatCurrency, showToast, escapeHTML } from "./utils.js";
import { validatePaymentInput } from "./validation.js";
import { getStoresCache, loadStoresAndProducts } from "./stores.js";
import { getCurrentProfile } from "./auth.js";
import { printPaymentReceipt } from "./printing.js";

let paymentsCache = [];

export function getPaymentsCache() {
  return paymentsCache;
}

export function initPaymentsModule() {
  document.getElementById("payment-store-select")?.addEventListener("change", updatePaymentShopBalanceBox);
  document.getElementById("payment-form")?.addEventListener("submit", handleRecordPayment);
  document.getElementById("payment-method-filter")?.addEventListener("change", renderPaymentsTable);
  document.getElementById("payment-search-input")?.addEventListener("input", renderPaymentsTable);
}

export async function loadPaymentsData() {
  try {
    const { data, error } = await supabase
      .from("payments")
      .select(`*, stores ( id, store_code, name, area, phone )`)
      .order("payment_date", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) throw error;
    paymentsCache = data || [];
    renderPaymentsTable();
  } catch (err) {
    console.error("Error loading payments:", err);
    showToast("Failed to load payments: " + err.message, "error");
  }
}

function updatePaymentShopBalanceBox() {
  const storeId = document.getElementById("payment-store-select")?.value;
  const box = document.getElementById("payment-shop-balance-box");
  const valEl = document.getElementById("payment-shop-current-due");
  if (!box || !valEl) return;

  if (!storeId) {
    box.style.display = "none";
    return;
  }

  const store = getStoresCache().find((s) => s.store_id === storeId);
  const due = Number(store?.current_balance || 0);
  valEl.textContent = formatCurrency(due);
  valEl.className = due > 0 ? "text-danger" : "text-success";
  box.style.display = "block";
}

async function handleRecordPayment(e) {
  e.preventDefault();
  const submitBtn = document.getElementById("payment-submit-btn");

  const payload = {
    storeId: document.getElementById("payment-store-select").value,
    paymentDate: document.getElementById("payment-date").value,
    amount: Number(document.getElementById("payment-amount").value),
    paymentMethod: document.getElementById("payment-method").value,
    reference: document.getElementById("payment-reference").value.trim(),
    notes: document.getElementById("payment-notes").value.trim()
  };

  const errors = validatePaymentInput(payload);
  if (errors.length > 0) {
    showToast(errors[0], "error");
    return;
  }

  submitBtn.disabled = true;
  submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Saving...`;

  try {
    const { data: receiptNum, error } = await supabase.rpc("record_payment_atomic", {
      p_store_id: payload.storeId,
      p_payment_date: payload.paymentDate,
      p_amount: payload.amount,
      p_payment_method: payload.paymentMethod,
      p_reference_no: payload.reference || null,
      p_notes: payload.notes || null
    });

    if (error) throw error;

    showToast(`Payment recorded! Receipt: ${receiptNum}`, "success");
    document.getElementById("payment-form").reset();
    document.getElementById("payment-date").value = getTodayIST();
    document.getElementById("payment-shop-balance-box").style.display = "none";

    await Promise.all([loadPaymentsData(), loadStoresAndProducts()]);
  } catch (err) {
    showToast("Payment error: " + err.message, "error");
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = `<i class="fa-solid fa-check-circle"></i> Save & Generate Receipt`;
  }
}

function renderPaymentsTable() {
  const tbody = document.getElementById("payments-history-tbody");
  if (!tbody) return;

  const methodFilter = document.getElementById("payment-method-filter")?.value || "ALL";
  const query = (document.getElementById("payment-search-input")?.value || "").toLowerCase().trim();
  const profile = getCurrentProfile();
  const isAdmin = profile && profile.role === "admin";

  const filtered = paymentsCache.filter((p) => {
    const matchMethod = methodFilter === "ALL" || p.payment_method === methodFilter;
    const shopName = (p.stores?.name || "").toLowerCase();
    const matchQ =
      !query ||
      (p.receipt_number || "").toLowerCase().includes(query) ||
      shopName.includes(query);
    return matchMethod && matchQ;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted">No payments found.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((p) => {
      const isVoid = p.status === "voided";
      return `
        <tr>
          <td><strong>${escapeHTML(p.receipt_number || "-")}</strong></td>
          <td>${formatDateDMY(p.payment_date)}</td>
          <td><strong>${escapeHTML(p.stores?.name || "-")}</strong></td>
          <td>${escapeHTML(p.payment_method)}</td>
          <td><strong class="${isVoid ? "text-muted" : "text-success"}">${formatCurrency(p.amount)}</strong></td>
          <td><span class="badge ${isVoid ? "badge-danger" : "badge-success"}">${p.status.toUpperCase()}</span></td>
          <td style="white-space:nowrap;">
            <button type="button" class="btn btn-secondary btn-pill btn-xs btn-print-rcpt" data-id="${p.id}" title="Print Receipt">
              <i class="fa-solid fa-print"></i> Receipt
            </button>
            ${
              isAdmin && !isVoid
                ? `<button type="button" class="btn btn-danger-soft btn-pill btn-xs btn-void-pmt" data-id="${p.id}" data-rcpt="${escapeHTML(p.receipt_number || "")}" title="Void Payment">
                     <i class="fa-solid fa-ban"></i>
                   </button>`
                : ""
            }
          </td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll(".btn-print-rcpt").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pmt = paymentsCache.find((x) => x.id === btn.dataset.id);
      if (pmt) printPaymentReceipt(pmt);
    });
  });

  tbody.querySelectorAll(".btn-void-pmt").forEach((btn) => {
    btn.addEventListener("click", () => handleVoidPayment(btn.dataset.id, btn.dataset.rcpt));
  });
}

async function handleVoidPayment(paymentId, receiptNum) {
  const reason = prompt(`Void payment receipt ${receiptNum}? This will reverse the credit in the shop ledger.\nEnter reason:`, "Entered by mistake");
  if (reason === null) return;

  try {
    const { error } = await supabase.rpc("void_payment_atomic", {
      p_payment_id: paymentId,
      p_reason: reason
    });
    if (error) throw error;
    showToast("Payment voided & ledger adjusted!", "success");
    await Promise.all([loadPaymentsData(), loadStoresAndProducts()]);
  } catch (err) {
    showToast("Void failed: " + err.message, "error");
  }
}
