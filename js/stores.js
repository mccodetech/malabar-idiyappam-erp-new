import { supabase } from "./supabase.js";
import { APP_CONFIG } from "../config.js";
import { formatCurrency, showToast, escapeHTML } from "./utils.js";
import { validateStoreInput } from "./validation.js";
import { getCurrentProfile } from "./auth.js";

let storesCache = [];
let productsCache = [];
let storeRatesMap = {};
let draggedRow = null;

export function getStoresCache() {
  return storesCache;
}

export function getProductsCache() {
  return productsCache;
}

export function getRateForStoreProduct(storeId, productId) {
  if (storeRatesMap[storeId] && storeRatesMap[storeId][productId] !== undefined) {
    return Number(storeRatesMap[storeId][productId]);
  }
  const prod = productsCache.find((p) => p.id === productId);
  return prod ? Number(prod.default_rate) : 5.0;
}

export function initStoresModule() {
  const regForm = document.getElementById("register-store-form");
  const searchInput = document.getElementById("stores-search-input");
  const openImportBtn = document.getElementById("open-import-modal-btn");
  const processImportBtn = document.getElementById("process-import-btn");
  const submitEditBtn = document.getElementById("submit-edit-store-btn");

  regForm?.addEventListener("submit", handleRegisterStore);
  searchInput?.addEventListener("input", renderStoresTable);

  openImportBtn?.addEventListener("click", () => {
    document.getElementById("import-modal")?.classList.add("active");
  });

  processImportBtn?.addEventListener("click", handleBulkSheetImport);
  submitEditBtn?.addEventListener("click", handleUpdateStore);
}

export async function loadStoresAndProducts() {
  try {
    const [prodRes, storesRes, ratesRes] = await Promise.all([
      supabase.from("products").select("*").eq("is_active", true).order("sort_order", { ascending: true }),
      supabase.from("v_store_balances").select("*").order("sort_order", { ascending: true }),
      supabase.from("store_product_rates").select("*")
    ]);

    if (prodRes.error) throw prodRes.error;
    if (storesRes.error) throw storesRes.error;

    productsCache = prodRes.data || [];
    storesCache = storesRes.data || [];

    storeRatesMap = {};
    (ratesRes.data || []).forEach((r) => {
      if (!storeRatesMap[r.store_id]) storeRatesMap[r.store_id] = {};
      storeRatesMap[r.store_id][r.product_id] = Number(r.custom_rate);
    });

    renderDynamicProductRateInputs("reg-product-rates-container", null);
    suggestNextStoreCode();
    populateStoreDropdowns();
    renderStoresTable();
  } catch (err) {
    console.error("Failed loading stores/products:", err);
    showToast("Failed to load shops: " + err.message, "error");
  }
}

function suggestNextStoreCode() {
  const codeInput = document.getElementById("reg-store-code");
  if (!codeInput) return;

  let maxNum = 0;
  storesCache.forEach((s) => {
    const num = parseInt(String(s.store_code).replace(/\D/g, ""), 10);
    if (!isNaN(num) && num > maxNum) maxNum = num;
  });
  codeInput.value = String(maxNum + 1);
}

function renderDynamicProductRateInputs(containerId, storeId) {
  const container = document.getElementById(containerId);
  if (!container) return;

  container.innerHTML = productsCache
    .map((p) => {
      const rateVal = storeId ? getRateForStoreProduct(storeId, p.id) : Number(p.default_rate);
      return `
        <div class="form-group mb-0">
          <label>${escapeHTML(p.name_ml)} Rate (₹)</label>
          <input type="number" step="0.01" min="0" class="form-control product-rate-input"
                 data-product-id="${p.id}" value="${rateVal.toFixed(2)}" required>
        </div>
      `;
    })
    .join("");
}

function populateStoreDropdowns() {
  const activeStores = storesCache.filter((s) => s.is_active);
  const optionsHTML =
    `<option value="">-- Choose Shop --</option>` +
    activeStores
      .map(
        (s) =>
          `<option value="${s.store_id}">#${escapeHTML(s.store_code)} - ${escapeHTML(s.name)} (${escapeHTML(s.area)})</option>`
      )
      .join("");

  const paymentSel = document.getElementById("payment-store-select");
  const ledgerSel = document.getElementById("ledger-store-select");

  if (paymentSel) {
    const prev = paymentSel.value;
    paymentSel.innerHTML = optionsHTML;
    if (prev) paymentSel.value = prev;
  }

  if (ledgerSel) {
    const prev = ledgerSel.value;
    ledgerSel.innerHTML =
      `<option value="">-- Select Shop --</option>` +
      storesCache
        .map(
          (s) =>
            `<option value="${s.store_id}">#${escapeHTML(s.store_code)} - ${escapeHTML(s.name)}${s.is_active ? "" : " [Inactive]"}</option>`
        )
        .join("");
    if (prev) ledgerSel.value = prev;
  }
}

async function handleRegisterStore(e) {
  e.preventDefault();
  const submitBtn = document.getElementById("reg-store-submit-btn");

  const payload = {
    store_code: document.getElementById("reg-store-code").value.trim(),
    name: document.getElementById("reg-store-name").value.trim(),
    owner_name: document.getElementById("reg-owner-name").value.trim(),
    phone: document.getElementById("reg-mobile").value.trim(),
    whatsapp: document.getElementById("reg-whatsapp").value.trim(),
    address: document.getElementById("reg-address").value.trim(),
    area: document.getElementById("reg-route").value,
    opening_balance: Number(document.getElementById("reg-opening-balance").value || 0),
    notes: document.getElementById("reg-notes").value.trim()
  };

  const errors = validateStoreInput(payload);
  if (errors.length > 0) {
    showToast(errors[0], "error");
    return;
  }

  const rates = Array.from(document.querySelectorAll("#reg-product-rates-container .product-rate-input")).map(
    (inp) => ({
      product_id: inp.dataset.productId,
      rate: Number(inp.value || 0)
    })
  );

  submitBtn.disabled = true;
  submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Saving...`;

  try {
    const { error } = await supabase.rpc("upsert_store_with_ledger", {
      p_store_id: null,
      p_store_code: payload.store_code,
      p_name: payload.name,
      p_owner_name: payload.owner_name,
      p_phone: payload.phone,
      p_whatsapp: payload.whatsapp || payload.phone,
      p_address: payload.address,
      p_area: payload.area,
      p_opening_balance: payload.opening_balance,
      p_notes: payload.notes,
      p_rates: rates
    });

    if (error) throw error;

    showToast(`Shop "${payload.name}" registered successfully!`, "success");
    document.getElementById("register-store-form").reset();
    await loadStoresAndProducts();
  } catch (err) {
    showToast(err.message || "Error saving shop", "error");
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = `<i class="fa-solid fa-user-plus"></i> Save Shop`;
  }
}

function renderStoresTable() {
  const tbody = document.getElementById("sortable-store-tbody");
  const badge = document.getElementById("store-count-badge");
  const query = (document.getElementById("stores-search-input")?.value || "").toLowerCase().trim();
  const profile = getCurrentProfile();
  const canEdit = profile && profile.role !== "viewer";

  if (!tbody) return;

  const filtered = storesCache.filter(
    (s) =>
      s.name.toLowerCase().includes(query) ||
      String(s.store_code).toLowerCase().includes(query) ||
      (s.phone && s.phone.includes(query)) ||
      (s.area && s.area.toLowerCase().includes(query))
  );

  if (badge) badge.innerText = `${filtered.length} Shops`;

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted">No shops found.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((s, idx) => {
      const waNum = (s.whatsapp || s.phone || "").replace(/\D/g, "");
      const waLink = waNum
        ? `<a href="https://wa.me/91${waNum.slice(-10)}" target="_blank" class="btn btn-whatsapp btn-pill btn-xs" title="WhatsApp"><i class="fa-brands fa-whatsapp"></i></a>`
        : "";
      const bal = Number(s.current_balance || 0);
      const balClass = bal > 0 ? "text-danger" : "text-success";

      return `
        <tr draggable="${canEdit}" class="${canEdit ? "draggable-row" : ""}" data-store-uuid="${s.store_id}">
          <td><strong>${idx + 1}</strong></td>
          <td><span class="store-id-tag">#${escapeHTML(s.store_code)}</span></td>
          <td><strong>${escapeHTML(s.name)}</strong>${s.owner_name ? `<br><small class="text-muted">${escapeHTML(s.owner_name)}</small>` : ""}</td>
          <td><small>${escapeHTML(s.area)}</small></td>
          <td>${escapeHTML(s.phone || "-")}</td>
          <td><strong class="${balClass}">${formatCurrency(bal)}</strong></td>
          <td>
            <span class="badge ${s.is_active ? "badge-success" : "badge-danger"}">
              ${s.is_active ? "Active" : "Inactive"}
            </span>
          </td>
          <td style="white-space: nowrap;">
            ${waLink}
            ${
              canEdit
                ? `<button type="button" class="btn btn-edit btn-pill btn-xs btn-edit-store" data-id="${s.store_id}" title="Edit"><i class="fa-solid fa-pen-to-square"></i></button>
                   <button type="button" class="btn ${s.is_active ? "btn-danger-soft" : "btn-secondary"} btn-pill btn-xs btn-toggle-store" data-id="${s.store_id}" data-active="${s.is_active}" title="${s.is_active ? "Deactivate" : "Activate"}">
                     <i class="fa-solid ${s.is_active ? "fa-ban" : "fa-rotate-left"}"></i>
                   </button>`
                : ""
            }
          </td>
        </tr>
      `;
    })
    .join("");

  tbody.querySelectorAll(".btn-edit-store").forEach((btn) => {
    btn.addEventListener("click", () => openEditStoreModal(btn.dataset.id));
  });

  tbody.querySelectorAll(".btn-toggle-store").forEach((btn) => {
    btn.addEventListener("click", () => toggleStoreActiveStatus(btn.dataset.id, btn.dataset.active === "true"));
  });

  if (canEdit) {
    attachDragAndDropHandlers(tbody);
  }
}

function attachDragAndDropHandlers(tbody) {
  tbody.querySelectorAll("tr.draggable-row").forEach((row) => {
    row.addEventListener("dragstart", (e) => {
      draggedRow = row;
      row.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
    });

    row.addEventListener("dragover", (e) => {
      e.preventDefault();
      const targetRow = e.target.closest("tr");
      if (targetRow && targetRow !== draggedRow) {
        const rect = targetRow.getBoundingClientRect();
        const after = (e.clientY - rect.top) / (rect.bottom - rect.top) > 0.5;
        tbody.insertBefore(draggedRow, after ? targetRow.nextSibling : targetRow);
      }
    });

    row.addEventListener("dragend", async () => {
      row.classList.remove("dragging");
      draggedRow = null;
      await persistNewSortOrder(tbody);
    });
  });
}

async function persistNewSortOrder(tbody) {
  const rows = Array.from(tbody.querySelectorAll("tr[data-store-uuid]"));
  try {
    const updates = rows.map((tr, index) =>
      supabase.from("stores").update({ sort_order: index + 1 }).eq("id", tr.dataset.storeUuid)
    );
    await Promise.all(updates);
    showToast("Delivery route sequence updated", "success");
    await loadStoresAndProducts();
  } catch (err) {
    showToast("Failed to save sequence: " + err.message, "error");
  }
}

function openEditStoreModal(storeUuid) {
  const store = storesCache.find((s) => s.store_id === storeUuid);
  if (!store) return;

  document.getElementById("edit-store-uuid").value = store.store_id;
  document.getElementById("edit-store-code").value = store.store_code;
  document.getElementById("edit-store-name").value = store.name;
  document.getElementById("edit-owner-name").value = store.owner_name || "";
  document.getElementById("edit-mobile").value = store.phone || "";
  document.getElementById("edit-whatsapp").value = store.whatsapp || "";
  document.getElementById("edit-route").value = store.area || APP_CONFIG.ROUTES[0];
  document.getElementById("edit-address").value = store.address || "";
  document.getElementById("edit-opening-balance").value = Number(store.opening_balance || 0).toFixed(2);

  renderDynamicProductRateInputs("edit-product-rates-container", store.store_id);
  document.getElementById("edit-store-modal")?.classList.add("active");
}

async function handleUpdateStore() {
  const storeUuid = document.getElementById("edit-store-uuid").value;
  const storeCode = document.getElementById("edit-store-code").value;

  const payload = {
    store_code: storeCode,
    name: document.getElementById("edit-store-name").value.trim(),
    owner_name: document.getElementById("edit-owner-name").value.trim(),
    phone: document.getElementById("edit-mobile").value.trim(),
    whatsapp: document.getElementById("edit-whatsapp").value.trim(),
    address: document.getElementById("edit-address").value.trim(),
    area: document.getElementById("edit-route").value,
    opening_balance: Number(document.getElementById("edit-opening-balance").value || 0),
    notes: ""
  };

  const errors = validateStoreInput(payload);
  if (errors.length > 0) {
    showToast(errors[0], "error");
    return;
  }

  const rates = Array.from(document.querySelectorAll("#edit-product-rates-container .product-rate-input")).map(
    (inp) => ({
      product_id: inp.dataset.productId,
      rate: Number(inp.value || 0)
    })
  );

  try {
    const { error } = await supabase.rpc("upsert_store_with_ledger", {
      p_store_id: storeUuid,
      p_store_code: payload.store_code,
      p_name: payload.name,
      p_owner_name: payload.owner_name,
      p_phone: payload.phone,
      p_whatsapp: payload.whatsapp,
      p_address: payload.address,
      p_area: payload.area,
      p_opening_balance: payload.opening_balance,
      p_notes: payload.notes,
      p_rates: rates
    });

    if (error) throw error;

    document.getElementById("edit-store-modal")?.classList.remove("active");
    showToast("Shop details updated!", "success");
    await loadStoresAndProducts();
  } catch (err) {
    showToast("Update failed: " + err.message, "error");
  }
}

async function toggleStoreActiveStatus(storeUuid, currentlyActive) {
  const actionWord = currentlyActive ? "deactivate" : "reactivate";
  if (!confirm(`Are you sure you want to ${actionWord} this shop? Financial history will be safely preserved.`)) {
    return;
  }

  const { error } = await supabase
    .from("stores")
    .update({ is_active: !currentlyActive, updated_at: new Date().toISOString() })
    .eq("id", storeUuid);

  if (error) {
    showToast(error.message, "error");
  } else {
    showToast(`Shop ${currentlyActive ? "deactivated" : "activated"} successfully`, "success");
    await loadStoresAndProducts();
  }
}

async function handleBulkSheetImport() {
  const raw = document.getElementById("import-sheet-data").value.trim();
  if (!raw) return;

  const lines = raw.split("\n");
  let importedCount = 0;

  const idiProd = productsCache.find((p) => p.code === "IDIYAPPAM");
  const velProd = productsCache.find((p) => p.code === "VELLAYAPPAM");
  const idlProd = productsCache.find((p) => p.code === "IDLI");

  for (const line of lines) {
    const cols = line.split("\t").map((c) => c.trim());
    if (cols.length < 2 || cols[0].toLowerCase().includes("store")) continue;

    const storeCode = cols[0];
    const storeName = cols[1];
    if (!storeCode || !storeName) continue;

    const rates = [];
    if (idiProd) rates.push({ product_id: idiProd.id, rate: parseFloat(cols[7]) || 5.0 });
    if (velProd) rates.push({ product_id: velProd.id, rate: parseFloat(cols[8]) || 5.0 });
    if (idlProd) rates.push({ product_id: idlProd.id, rate: parseFloat(cols[9]) || 5.0 });

    const { error } = await supabase.rpc("upsert_store_with_ledger", {
      p_store_id: null,
      p_store_code: storeCode,
      p_name: storeName,
      p_owner_name: cols[3] || storeName,
      p_phone: cols[4] || "",
      p_whatsapp: cols[5] || cols[4] || "",
      p_address: cols[2] || "",
      p_area: cols[6] || APP_CONFIG.ROUTES[0],
      p_opening_balance: 0,
      p_notes: "Imported from Sheet",
      p_rates: rates
    });

    if (!error) importedCount++;
  }

  document.getElementById("import-modal")?.classList.remove("active");
  document.getElementById("import-sheet-data").value = "";
  showToast(`${importedCount} shops imported successfully!`, "success");
  await loadStoresAndProducts();
}
