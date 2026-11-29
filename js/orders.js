import { supabase } from "./supabase.js";
import { APP_CONFIG } from "../config.js";
import {
  getTodayIST,
  formatDateDMY,
  formatCurrency,
  roundMoney,
  parseQuantityBreakdown,
  generateIdempotencyKey,
  showToast,
  escapeHTML,
  exportToCSV
} from "./utils.js";
import { validateOrderInput } from "./validation.js";
import { getStoresCache, getProductsCache, getRateForStoreProduct } from "./stores.js";
import { getCurrentProfile } from "./auth.js";
import { printOrderBill, printDeliveryManifest, printProductionSheet } from "./printing.js";

let ordersCache = [];

export function getOrdersCache() {
  return ordersCache;
}

export function initOrdersModule() {
  document.getElementById("bulk-order-date")?.addEventListener("change", renderBulkOrderGrid);
  document.getElementById("bulk-route-filter")?.addEventListener("change", renderBulkOrderGrid);
  document.getElementById("bulk-store-search")?.addEventListener("input", renderBulkOrderGrid);
  document.getElementById("bulk-reload-btn")?.addEventListener("click", async () => {
    await loadOrdersData();
    showToast("Bulk sheet reloaded", "info");
  });
  document.getElementById("bulk-save-top-btn")?.addEventListener("click", handleSaveBulkOrders);
  document.getElementById("bulk-save-bottom-btn")?.addEventListener("click", handleSaveBulkOrders);
  document.getElementById("bulk-clear-inputs-btn")?.addEventListener("click", () => {
    if (confirm("Clear unsaved changes and reload saved quantities?")) renderBulkOrderGrid();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.classList.contains("bulk-qty-field")) {
      e.preventDefault();
      const inputs = Array.from(document.querySelectorAll(".bulk-qty-field"));
      const idx = inputs.indexOf(e.target);
      if (idx > -1 && inputs[idx + 1]) {
        inputs[idx + 1].focus();
        inputs[idx + 1].select();
      }
    }
  });

  const searchInput = document.getElementById("single-store-search");
  searchInput?.addEventListener("input", handleSingleStoreSuggest);
  searchInput?.addEventListener("focus", handleSingleStoreSuggest);
  document.getElementById("single-order-discount")?.addEventListener("input", updateSingleOrderLiveTotal);
  document.getElementById("single-order-form")?.addEventListener("submit", handleSingleOrderSubmit);

  document.getElementById("history-date-filter")?.addEventListener("change", renderOrderHistoryTable);
  document.getElementById("history-status-filter")?.addEventListener("change", renderOrderHistoryTable);
  document.getElementById("history-search-input")?.addEventListener("input", renderOrderHistoryTable);
  document.getElementById("export-orders-csv-btn")?.addEventListener("click", exportOrdersHistoryCSV);

  document.getElementById("production-date-filter")?.addEventListener("change", renderProductionMetrics);
  document.getElementById("production-route-filter")?.addEventListener("change", renderProductionMetrics);
  document.getElementById("share-prod-wa-btn")?.addEventListener("click", shareProductionWhatsApp);
  document.getElementById("print-prod-btn")?.addEventListener("click", () => {
    const metrics = computeProductionData();
    printProductionSheet(metrics);
  });

  document.getElementById("delivery-date-filter")?.addEventListener("change", renderDeliveryManifest);
  document.getElementById("delivery-route-filter")?.addEventListener("change", renderDeliveryManifest);
  document.getElementById("share-delivery-wa-btn")?.addEventListener("click", shareDeliveryWhatsApp);
  document.getElementById("print-delivery-btn")?.addEventListener("click", () => {
    const date = document.getElementById("delivery-date-filter").value;
    const route = document.getElementById("delivery-route-filter").value;
    const rows = getFilteredDeliveryOrders();
    printDeliveryManifest(date, route, rows);
  });

  document.getElementById("calendar-month-picker")?.addEventListener("change", renderMonthlyCalendar);
}

export async function loadOrdersData() {
  try {
    const pastDate = new Date();
    pastDate.setDate(pastDate.getDate() - 90);
    const minDateStr = pastDate.toISOString().slice(0, 10);

    const { data, error } = await supabase
      .from("orders")
      .select(`
        *,
        stores ( id, store_code, name, area, phone, whatsapp, sort_order ),
        order_items (
          id, product_id, quantity, raw_breakdown, packets, rate, total,
          products ( id, code, name, name_ml )
        )
      `)
      .gte("delivery_date", minDateStr)
      .order("delivery_date", { ascending: false });

    if (error) throw error;

    ordersCache = data || [];

    renderSingleOrderProductFields();
    renderBulkOrderGrid();
    renderOrderHistoryTable();
    renderProductionMetrics();
    renderDeliveryManifest();
    renderMonthlyCalendar();
  } catch (err) {
    console.error("Error loading orders:", err);
    showToast("Failed to load orders: " + err.message, "error");
  }
}

export function renderBulkOrderGrid() {
  const container = document.getElementById("bulk-cards-container");
  if (!container) return;

  const selectedDate = document.getElementById("bulk-order-date")?.value || getTodayIST();
  const selectedRoute = document.getElementById("bulk-route-filter")?.value || "ALL";
  const query = (document.getElementById("bulk-store-search")?.value || "").toLowerCase().trim();

  const stores = getStoresCache().filter((s) => s.is_active);
  const products = getProductsCache();

  const filtered = stores.filter((s) => {
    const matchRoute = selectedRoute === "ALL" || s.area === selectedRoute;
    const matchQuery =
      !query ||
      s.name.toLowerCase().includes(query) ||
      String(s.store_code).toLowerCase().includes(query);
    return matchRoute && matchQuery;
  });

  if (filtered.length === 0) {
    container.innerHTML = `<div class="text-center text-muted" style="padding:24px;">No active shops match the selected route/search.</div>`;
    return;
  }

  container.innerHTML = filtered
    .map((store, idx) => {
      const existingOrder = ordersCache.find(
        (o) => o.store_id === store.store_id && o.delivery_date === selectedDate && o.status !== "cancelled"
      );

      const inputsHTML = products
        .map((prod) => {
          const item = existingOrder?.order_items?.find((i) => i.product_id === prod.id);
          const displayVal = item ? item.raw_breakdown || item.quantity : "";
          return `
            <div class="bulk-input-col">
              <label>${escapeHTML(prod.name_ml)}</label>
              <input type="text" placeholder="0" class="bulk-qty-field"
                     data-product-id="${prod.id}"
                     value="${escapeHTML(displayVal)}">
            </div>
          `;
        })
        .join("");

      const cancelBtnHTML = existingOrder
        ? `<button type="button" class="btn btn-danger-soft btn-pill btn-xs btn-cancel-bulk-order"
                   data-order-id="${existingOrder.id}" data-store-name="${escapeHTML(store.name)}" title="Cancel Order">
             <i class="fa-solid fa-trash"></i>
           </button>`
        : "";

      return `
        <div class="bulk-store-card" data-store-id="${store.store_id}" data-route="${escapeHTML(store.area)}">
          <div class="bulk-store-header">
            <div class="store-badge-title">
              <span class="store-id-tag">#${idx + 1} (${escapeHTML(store.store_code)})</span>
              <span>${escapeHTML(store.name)}</span>
            </div>
            <div class="action-group">
              <small class="text-muted">${escapeHTML(store.area)}</small>
              ${cancelBtnHTML}
            </div>
          </div>
          <div class="bulk-inputs-row">
            ${inputsHTML}
          </div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll(".bulk-qty-field").forEach((inp) => {
    inp.addEventListener("focus", () => inp.select());
  });

  container.querySelectorAll(".btn-cancel-bulk-order").forEach((btn) => {
    btn.addEventListener("click", () => handleCancelOrder(btn.dataset.orderId, btn.dataset.storeName));
  });
}

async function handleSaveBulkOrders() {
  const selectedDate = document.getElementById("bulk-order-date").value;
  const cards = Array.from(document.querySelectorAll("#bulk-cards-container .bulk-store-card"));
  const topBtn = document.getElementById("bulk-save-top-btn");
  const botBtn = document.getElementById("bulk-save-bottom-btn");

  if (!selectedDate || cards.length === 0) return;

  const ordersToSave = [];

  for (const card of cards) {
    const storeId = card.dataset.storeId;
    const route = card.dataset.route;
    const qtyInputs = Array.from(card.querySelectorAll(".bulk-qty-field"));

    const items = [];
    let hasPositiveQty = false;

    for (const inp of qtyInputs) {
      const parsed = parseQuantityBreakdown(inp.value);
      if (parsed.total > 0) hasPositiveQty = true;
      items.push({
        product_id: inp.dataset.productId,
        quantity: parsed.total,
        raw_breakdown: parsed.raw,
        packets: parsed.packets,
        rate: getRateForStoreProduct(storeId, inp.dataset.productId)
      });
    }

    if (hasPositiveQty) {
      ordersToSave.push({ storeId, route, items });
    }
  }

  if (ordersToSave.length === 0) {
    showToast("Enter quantities for at least one shop before saving.", "warning");
    return;
  }

  [topBtn, botBtn].forEach((b) => {
    if (b) {
      b.disabled = true;
      b.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Saving...`;
    }
  });

  try {
    let savedCount = 0;
    for (const entry of ordersToSave) {
      const { error } = await supabase.rpc("save_order_atomic", {
        p_store_id: entry.storeId,
        p_order_date: getTodayIST(),
        p_delivery_date: selectedDate,
        p_route: entry.route,
        p_discount: 0,
        p_notes: null,
        p_idempotency_key: generateIdempotencyKey(`bulk_${entry.storeId}_${selectedDate}`),
        p_items: entry.items
      });
      if (error) throw error;
      savedCount++;
    }

    showToast(`${savedCount} shop orders saved & posted to ledger!`, "success");
    await loadOrdersData();
  } catch (err) {
    showToast("Bulk save error: " + err.message, "error");
  } finally {
    [topBtn, botBtn].forEach((b) => {
      if (b) {
        b.disabled = false;
        b.innerHTML = `<i class="fa-solid fa-floppy-disk"></i> Save All Orders`;
      }
    });
  }
}

function renderSingleOrderProductFields() {
  const container = document.getElementById("single-products-container");
  if (!container) return;

  const products = getProductsCache();
  container.innerHTML = products
    .map(
      (p) => `
      <div class="form-group mb-0">
        <label>${escapeHTML(p.name_ml)} (Qty / Breakdown)</label>
        <input type="text" class="form-control single-prod-qty" data-product-id="${p.id}" placeholder="e.g. 50+50">
        <small class="text-muted single-prod-rate-hint" data-product-id="${p.id}">Rate: ₹${Number(p.default_rate).toFixed(2)}</small>
      </div>
    `
    )
    .join("");

  container.querySelectorAll(".single-prod-qty").forEach((inp) => {
    inp.addEventListener("input", updateSingleOrderLiveTotal);
  });
}

function handleSingleStoreSuggest() {
  const input = document.getElementById("single-store-search");
  const box = document.getElementById("single-suggest-box");
  const q = (input?.value || "").toLowerCase().trim();

  if (!q) {
    box.style.display = "none";
    return;
  }

  const matches = getStoresCache().filter(
    (s) =>
      s.is_active &&
      (s.name.toLowerCase().includes(q) ||
        String(s.store_code).toLowerCase().includes(q) ||
        (s.phone && s.phone.includes(q)))
  );

  if (matches.length === 0) {
    box.innerHTML = `<div class="suggest-item text-muted">No matching shop found</div>`;
    box.style.display = "block";
    return;
  }

  box.innerHTML = matches
    .slice(0, 12)
    .map(
      (s) =>
        `<div class="suggest-item" data-id="${s.store_id}" data-name="${escapeHTML(s.name)}" data-route="${escapeHTML(s.area)}">
          <strong>#${escapeHTML(s.store_code)}</strong> - ${escapeHTML(s.name)} <small class="text-muted">(${escapeHTML(s.area)})</small>
        </div>`
    )
    .join("");

  box.querySelectorAll(".suggest-item[data-id]").forEach((el) => {
    el.addEventListener("click", () => {
      document.getElementById("single-store-search").value = el.dataset.name;
      document.getElementById("single-selected-store-id").value = el.dataset.id;
      document.getElementById("single-order-route").value = el.dataset.route;
      box.style.display = "none";
      updateSingleOrderLiveTotal();
    });
  });

  box.style.display = "block";
}

function updateSingleOrderLiveTotal() {
  const storeId = document.getElementById("single-selected-store-id")?.value;
  const discount = Number(document.getElementById("single-order-discount")?.value || 0);
  let subtotal = 0;

  document.querySelectorAll(".single-prod-qty").forEach((inp) => {
    const prodId = inp.dataset.productId;
    const rate = storeId ? getRateForStoreProduct(storeId, prodId) : 5.0;
    const hint = document.querySelector(`.single-prod-rate-hint[data-product-id="${prodId}"]`);
    if (hint) hint.textContent = `Rate: ₹${rate.toFixed(2)}`;

    const parsed = parseQuantityBreakdown(inp.value);
    subtotal += parsed.total * rate;
  });

  const netTotal = roundMoney(Math.max(0, subtotal - discount));
  const totalEl = document.getElementById("single-order-live-total");
  if (totalEl) totalEl.textContent = formatCurrency(netTotal);
}

async function handleSingleOrderSubmit(e) {
  e.preventDefault();
  const submitBtn = document.getElementById("single-order-submit-btn");
  const storeId = document.getElementById("single-selected-store-id").value;
  const orderDate = document.getElementById("single-order-date").value;
  const deliveryDate = document.getElementById("single-delivery-date").value;
  const route = document.getElementById("single-order-route").value;
  const discount = Number(document.getElementById("single-order-discount").value || 0);
  const notes = document.getElementById("single-order-notes").value.trim();

  const items = Array.from(document.querySelectorAll(".single-prod-qty")).map((inp) => {
    const parsed = parseQuantityBreakdown(inp.value);
    return {
      product_id: inp.dataset.productId,
      quantity: parsed.total,
      raw_breakdown: parsed.raw,
      packets: parsed.packets,
      rate: getRateForStoreProduct(storeId, inp.dataset.productId)
    };
  });

  const errors = validateOrderInput({ storeId, deliveryDate, items });
  if (errors.length > 0) {
    showToast(errors[0], "error");
    return;
  }

  submitBtn.disabled = true;
  submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Saving Order...`;

  try {
    const { error } = await supabase.rpc("save_order_atomic", {
      p_store_id: storeId,
      p_order_date: orderDate,
      p_delivery_date: deliveryDate,
      p_route: route,
      p_discount: discount,
      p_notes: notes || null,
      p_idempotency_key: generateIdempotencyKey(`single_${storeId}_${deliveryDate}`),
      p_items: items
    });

    if (error) throw error;

    showToast("Order saved and added to shop ledger!", "success");
    document.getElementById("single-order-form").reset();
    document.getElementById("single-selected-store-id").value = "";
    document.getElementById("single-order-date").value = getTodayIST();
    document.getElementById("single-delivery-date").value = getTodayIST();
    updateSingleOrderLiveTotal();
    await loadOrdersData();
  } catch (err) {
    showToast("Failed to save order: " + err.message, "error");
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = `<i class="fa-solid fa-paper-plane"></i> Save & Post to Ledger`;
  }
}

function renderOrderHistoryTable() {
  const tbody = document.getElementById("orders-history-tbody");
  if (!tbody) return;

  const dateFilter = document.getElementById("history-date-filter")?.value || "";
  const statusFilter = document.getElementById("history-status-filter")?.value || "ALL";
  const query = (document.getElementById("history-search-input")?.value || "").toLowerCase().trim();
  const profile = getCurrentProfile();
  const canEdit = profile && profile.role !== "viewer";

  const filtered = ordersCache.filter((o) => {
    const matchDate = !dateFilter || o.delivery_date === dateFilter;
    const matchStatus = statusFilter === "ALL" || o.status === statusFilter;
    const shopName = (o.stores?.name || "").toLowerCase();
    const matchQ = !query || o.order_number.toLowerCase().includes(query) || shopName.includes(query);
    return matchDate && matchStatus && matchQ;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted">No orders found for selected filters.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((o) => {
      const itemsText = (o.order_items || [])
        .map((i) => `${i.products?.name_ml || "Item"}: ${i.quantity}${i.raw_breakdown ? ` (${i.raw_breakdown})` : ""}`)
        .join(", ");

      const statusBadge = {
        confirmed: "badge-primary",
        delivered: "badge-success",
        pending: "badge-warning",
        cancelled: "badge-danger"
      }[o.status] || "badge-primary";

      return `
        <tr>
          <td><strong>${escapeHTML(o.order_number)}</strong></td>
          <td>${formatDateDMY(o.delivery_date)}</td>
          <td><strong>${escapeHTML(o.stores?.name || "-")}</strong></td>
          <td><small>${escapeHTML(o.route)}</small></td>
          <td><small>${escapeHTML(itemsText || "-")}</small></td>
          <td><strong>${formatCurrency(o.total_amount)}</strong></td>
          <td><span class="badge ${statusBadge}">${o.status.toUpperCase()}</span></td>
          <td style="white-space:nowrap;">
            <button type="button" class="btn btn-secondary btn-pill btn-xs btn-print-bill" data-id="${o.id}" title="Print Bill">
              <i class="fa-solid fa-print"></i> Bill
            </button>
            ${
              canEdit && o.status !== "cancelled"
                ? `<button type="button" class="btn btn-danger-soft btn-pill btn-xs btn-cancel-order" data-id="${o.id}" data-shop="${escapeHTML(o.stores?.name || "")}" title="Cancel Order">
                     <i class="fa-solid fa-ban"></i>
                   </button>`
                : ""
            }
          </td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll(".btn-print-bill").forEach((btn) => {
    btn.addEventListener("click", () => {
      const order = ordersCache.find((x) => x.id === btn.dataset.id);
      if (order) printOrderBill(order);
    });
  });

  tbody.querySelectorAll(".btn-cancel-order").forEach((btn) => {
    btn.addEventListener("click", () => handleCancelOrder(btn.dataset.id, btn.dataset.shop));
  });
}

async function handleCancelOrder(orderId, shopName) {
  const reason = prompt(`Cancel order for "${shopName}"? This will reverse the charge in the shop ledger.\nEnter reason:`, "Cancelled by shop");
  if (reason === null) return;

  try {
    const { error } = await supabase.rpc("cancel_order_atomic", {
      p_order_id: orderId,
      p_reason: reason
    });
    if (error) throw error;
    showToast("Order cancelled & ledger balance reversed!", "success");
    await loadOrdersData();
  } catch (err) {
    showToast("Cancellation failed: " + err.message, "error");
  }
}

function exportOrdersHistoryCSV() {
  const headers = ["Order Number", "Delivery Date", "Shop", "Route", "Subtotal", "Discount", "Total", "Status"];
  const rows = ordersCache.map((o) => [
    o.order_number,
    o.delivery_date,
    o.stores?.name || "",
    o.route,
    o.subtotal,
    o.discount,
    o.total_amount,
    o.status
  ]);
  exportToCSV("malabar_orders", headers, rows);
}

function computeProductionData() {
  const selectedDate = document.getElementById("production-date-filter")?.value || getTodayIST();
  const selectedRoute = document.getElementById("production-route-filter")?.value || "ALL";
  const products = getProductsCache();

  const dayOrders = ordersCache.filter(
    (o) =>
      o.delivery_date === selectedDate &&
      o.status !== "cancelled" &&
      (selectedRoute === "ALL" || o.route === selectedRoute)
  );

  const productTotals = {};
  products.forEach((p) => {
    productTotals[p.code] = { code: p.code, name_ml: p.name_ml, total: 0, packetsMap: {} };
  });

  const routeSummary = {};

  dayOrders.forEach((order) => {
    if (!routeSummary[order.route]) {
      routeSummary[order.route] = { IDIYAPPAM: 0, VELLAYAPPAM: 0, IDLI: 0 };
    }

    (order.order_items || []).forEach((item) => {
      const code = item.products?.code;
      if (!code || !productTotals[code]) return;

      const qty = Number(item.quantity || 0);
      productTotals[code].total += qty;
      routeSummary[order.route][code] = (routeSummary[order.route][code] || 0) + qty;

      const pkts = Array.isArray(item.packets) && item.packets.length > 0 ? item.packets : qty > 0 ? [qty] : [];
      pkts.forEach((pktSize) => {
        productTotals[code].packetsMap[pktSize] = (productTotals[code].packetsMap[pktSize] || 0) + 1;
      });
    });
  });

  return { selectedDate, selectedRoute, productTotals, routeSummary };
}

function renderProductionMetrics() {
  const cardsEl = document.getElementById("production-totals-cards");
  const pkgEl = document.getElementById("packaging-breakdown-container");
  const routeTbody = document.getElementById("production-route-tbody");
  if (!cardsEl || !pkgEl || !routeTbody) return;

  const { productTotals, routeSummary } = computeProductionData();

  cardsEl.innerHTML = Object.values(productTotals)
    .map(
      (pt) => `
      <div class="stat-card border-primary">
        <h4>${escapeHTML(pt.name_ml)} (Total)</h4>
        <div class="val">${pt.total}</div>
      </div>
    `
    )
    .join("");

  pkgEl.innerHTML = Object.values(productTotals)
    .map((pt) => {
      const sizes = Object.keys(pt.packetsMap).sort((a, b) => Number(a) - Number(b));
      const pills =
        sizes.length > 0
          ? sizes.map((sz) => `<div class="packet-badge">${sz} &times; ${pt.packetsMap[sz]}</div>`).join("")
          : `<span class="text-muted" style="font-size:0.82rem;">No orders</span>`;

      return `
        <div style="margin-top: 12px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong>${escapeHTML(pt.name_ml)} പാക്കിംഗ്:</strong>
            <button type="button" class="btn btn-whatsapp btn-pill btn-xs btn-wa-item" data-code="${pt.code}">
              <i class="fa-brands fa-whatsapp"></i> Share
            </button>
          </div>
          <div class="packet-pill-box">${pills}</div>
        </div>
      `;
    })
    .join("");

  pkgEl.querySelectorAll(".btn-wa-item").forEach((btn) => {
    btn.addEventListener("click", () => shareSingleItemWhatsApp(btn.dataset.code));
  });

  const routeNames = Object.keys(routeSummary);
  if (routeNames.length === 0) {
    routeTbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted">No production data for this date.</td></tr>`;
  } else {
    routeTbody.innerHTML = routeNames
      .map((r) => {
        const row = routeSummary[r];
        const sum = (row.IDIYAPPAM || 0) + (row.VELLAYAPPAM || 0) + (row.IDLI || 0);
        return `
          <tr>
            <td><strong>${escapeHTML(r)}</strong></td>
            <td>${row.IDIYAPPAM || 0}</td>
            <td>${row.VELLAYAPPAM || 0}</td>
            <td>${row.IDLI || 0}</td>
            <td><strong>${sum}</strong></td>
          </tr>
        `;
      })
      .join("");
  }
}

function shareSingleItemWhatsApp(code) {
  const { selectedDate, productTotals } = computeProductionData();
  const pt = productTotals[code];
  if (!pt) return;

  let msg = `*${APP_CONFIG.COMPANY_NAME}*\n*${pt.name_ml} പാക്കിംഗ് വിവരങ്ങൾ*\n*തിയ്യതി: ${formatDateDMY(selectedDate)}*\n------------------------------------\n*ആകെ ആവശ്യമുള്ളത്: ${pt.total} എണ്ണം*\n\n\`\`\`\nQty   | പാക്കറ്റ് എണ്ണം\n---------------------\n`;
  const sizes = Object.keys(pt.packetsMap).sort((a, b) => Number(a) - Number(b));
  if (sizes.length === 0) {
    msg += "ഓർഡറുകൾ ഇല്ല\n";
  } else {
    sizes.forEach((sz) => {
      msg += `${String(sz).padEnd(5)} | ${pt.packetsMap[sz]}\n`;
    });
  }
  msg += "```";
  window.open(`[https://wa.me/?text=$](https://wa.me/?text=$){encodeURIComponent(msg)}`, "_blank");
}

function shareProductionWhatsApp() {
  const { selectedDate, productTotals, routeSummary } = computeProductionData();
  let msg = `*${APP_CONFIG.COMPANY_NAME}*\n*പ്രൊഡക്ഷൻ & പാക്കിംഗ് വിവരങ്ങൾ*\n*തിയ്യതി: ${formatDateDMY(selectedDate)}*\n------------------------------------\n`;
  Object.values(productTotals).forEach((pt) => {
    msg += `• ${pt.name_ml}: ${pt.total}\n`;
  });
  msg += `\n\`\`\`\nറൂട്ട്        | ഇടി | വെള്ള | ഇഡ്ഡ\n---------------------------------\n`;
  for (const r in routeSummary) {
    const shortR = r.replace("Route ", "R").replace(" - Morning", "M").replace(" - Evening", "E");
    msg += `${shortR.padEnd(12)} | ${String(routeSummary[r].IDIYAPPAM || 0).padEnd(3)} | ${String(routeSummary[r].VELLAYAPPAM || 0).padEnd(5)} | ${routeSummary[r].IDLI || 0}\n`;
  }
  msg += "```";
  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank");
}

function getFilteredDeliveryOrders() {
  const selectedDate = document.getElementById("delivery-date-filter")?.value || getTodayIST();
  const selectedRoute = document.getElementById("delivery-route-filter")?.value || "ALL";

  return ordersCache
    .filter(
      (o) =>
        o.delivery_date === selectedDate &&
        o.status !== "cancelled" &&
        (selectedRoute === "ALL" || o.route === selectedRoute)
    )
    .sort((a, b) => (a.stores?.sort_order || 9999) - (b.stores?.sort_order || 9999));
}

function renderDeliveryManifest() {
  const tbody = document.getElementById("delivery-manifest-tbody");
  if (!tbody) return;

  const list = getFilteredDeliveryOrders();
  const storesMap = {};
  getStoresCache().forEach((s) => (storesMap[s.store_id] = s));

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" class="text-center text-muted">No deliveries scheduled for this date/route.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map((o, idx) => {
      const getItemDisplay = (code) => {
        const it = (o.order_items || []).find((i) => i.products?.code === code);
        if (!it || !it.quantity) return "0";
        return it.raw_breakdown && it.raw_breakdown !== String(it.quantity)
          ? `${it.quantity} <small class="text-muted">(${it.raw_breakdown})</small>`
          : `${it.quantity}`;
      };

      const shopBal = Number(storesMap[o.store_id]?.current_balance || 0);

      return `
        <tr>
          <td><input type="checkbox" class="delivery-done-chk" data-id="${o.id}" ${o.status === "delivered" ? "checked" : ""}></td>
          <td><strong>${idx + 1}</strong></td>
          <td><strong>${escapeHTML(o.stores?.name || "-")}</strong></td>
          <td><small>${escapeHTML(o.route)}</small></td>
          <td>${getItemDisplay("IDIYAPPAM")}</td>
          <td>${getItemDisplay("VELLAYAPPAM")}</td>
          <td>${getItemDisplay("IDLI")}</td>
          <td><strong>${formatCurrency(o.total_amount)}</strong></td>
          <td class="${shopBal > 0 ? "text-danger" : "text-success"}">${formatCurrency(shopBal)}</td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll(".delivery-done-chk").forEach((chk) => {
    chk.addEventListener("change", async () => {
      const newStatus = chk.checked ? "delivered" : "confirmed";
      const { error } = await supabase
        .from("orders")
        .update({ status: newStatus, updated_at: new Date().toISOString() })
        .eq("id", chk.dataset.id);

      if (error) {
        showToast("Failed to update delivery status", "error");
        chk.checked = !chk.checked;
      } else {
        showToast(`Marked as ${newStatus}`, "success");
      }
    });
  });
}

function shareDeliveryWhatsApp() {
  const date = document.getElementById("delivery-date-filter")?.value || getTodayIST();
  const list = getFilteredDeliveryOrders();

  let msg = `*${APP_CONFIG.COMPANY_NAME}*\n*ഡെലിവറി ഷീറ്റ്*\n*തിയ്യതി: ${formatDateDMY(date)}*\n------------------------------------\n`;
  if (list.length === 0) {
    msg += "ഓർഡറുകൾ ഇല്ല.\n";
  } else {
    msg += "```\nSl | കടയുടെ പേര്      | ഇടി | വെള്ള | ഇഡ്ഡ | തുക\n--------------------------------------------\n";
    list.forEach((o, idx) => {
      const getQ = (code) => (o.order_items || []).find((i) => i.products?.code === code)?.quantity || 0;
      const name = (o.stores?.name || "").slice(0, 12).padEnd(12);
      msg += `${String(idx + 1).padEnd(2)} | ${name} | ${String(getQ("IDIYAPPAM")).padEnd(3)} | ${String(getQ("VELLAYAPPAM")).padEnd(5)} | ${String(getQ("IDLI")).padEnd(4)} | ₹${o.total_amount}\n`;
    });
    msg += "```";
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank");
}

function renderMonthlyCalendar() {
  const picker = document.getElementById("calendar-month-picker");
  const container = document.getElementById("calendar-days-container");
  if (!picker || !container || !picker.value) return;

  const [year, month] = picker.value.split("-").map(Number);
  const firstDay = new Date(year, month - 1, 1).getDay();
  const totalDays = new Date(year, month, 0).getDate();

  const dayMap = {};
  ordersCache
    .filter((o) => o.status !== "cancelled")
    .forEach((o) => {
      if (!dayMap[o.delivery_date]) dayMap[o.delivery_date] = { idi: 0, vel: 0, idl: 0, orders: [] };
      dayMap[o.delivery_date].orders.push(o);
      (o.order_items || []).forEach((i) => {
        if (i.products?.code === "IDIYAPPAM") dayMap[o.delivery_date].idi += Number(i.quantity || 0);
        if (i.products?.code === "VELLAYAPPAM") dayMap[o.delivery_date].vel += Number(i.quantity || 0);
        if (i.products?.code === "IDLI") dayMap[o.delivery_date].idl += Number(i.quantity || 0);
      });
    });

  let html = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    .map((d) => `<div class="calendar-header">${d}</div>`)
    .join("");

  for (let i = 0; i < firstDay; i++) {
    html += `<div></div>`;
  }

  for (let day = 1; day <= totalDays; day++) {
    const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const info = dayMap[dateStr] || { idi: 0, vel: 0, idl: 0, orders: [] };
    const hasOrders = info.orders.length > 0;

    html += `
      <div class="calendar-day-card ${hasOrders ? "active" : ""}" data-date="${dateStr}">
        <div class="calendar-day-number">${day}</div>
        <div class="calendar-day-pills">
          ${info.idi > 0 ? `<span style="color:#1e3c72;">ഇ: ${info.idi}</span><br>` : ""}
          ${info.vel > 0 ? `<span style="color:#059669;">വെ: ${info.vel}</span><br>` : ""}
          ${info.idl > 0 ? `<span style="color:#2563eb;">ഇഡ്ഡ: ${info.idl}</span>` : ""}
          ${!hasOrders ? `<span class="text-muted">-</span>` : ""}
        </div>
      </div>
    `;
  }

  container.innerHTML = html;

  container.querySelectorAll(".calendar-day-card").forEach((card) => {
    card.addEventListener("click", () => {
      const d = card.dataset.date;
      const info = dayMap[d] || { idi: 0, vel: 0, idl: 0, orders: [] };
      const panel = document.getElementById("cal-day-detail-box");
      const title = document.getElementById("cal-selected-date-text");
      const listEl = document.getElementById("cal-day-orders-list");

      panel.style.display = "block";
      title.textContent = `Orders on ${formatDateDMY(d)} (ഇടിയപ്പം: ${info.idi}, വെള്ളയപ്പം: ${info.vel}, ഇഡ്ഡലി: ${info.idl})`;

      if (info.orders.length === 0) {
        listEl.innerHTML = `<div class="text-muted text-center" style="padding:12px;">No orders on this date.</div>`;
      } else {
        listEl.innerHTML = info.orders
          .map(
            (o) => `
            <div class="bulk-store-card">
              <div class="bulk-store-header">
                <strong>${escapeHTML(o.stores?.name || "-")}</strong>
                <small class="text-muted">${escapeHTML(o.route)} | ${formatCurrency(o.total_amount)}</small>
              </div>
              <small>${(o.order_items || []).map((i) => `${i.products?.name_ml}: ${i.raw_breakdown || i.quantity}`).join(" | ")}</small>
            </div>
          `
          )
          .join("");
      }
      panel.scrollIntoView({ behavior: "smooth" });
    });
  });
}
