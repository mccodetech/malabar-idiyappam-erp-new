import { APP_CONFIG } from "../config.js";
import { formatDateDMY, formatCurrency, escapeHTML } from "./utils.js";

function triggerPrint(htmlContent) {
  const area = document.getElementById("print-area");
  if (!area) return;
  area.innerHTML = htmlContent;
  window.print();
}

function docHeader(title, subtitle = "") {
  return `
    <div class="print-doc-header">
      <h2>${escapeHTML(APP_CONFIG.COMPANY_NAME)}</h2>
      <div style="font-size:0.9rem;">${escapeHTML(APP_CONFIG.COMPANY_NAME_EN)} - ${escapeHTML(APP_CONFIG.COMPANY_SUBTITLE)}</div>
      <h3 style="margin-top:8px;">${escapeHTML(title)}</h3>
      ${subtitle ? `<div style="font-size:0.85rem; color:#333;">${escapeHTML(subtitle)}</div>` : ""}
    </div>
  `;
}

export function printOrderBill(order) {
  const itemsRows = (order.order_items || [])
    .map(
      (i) => `
      <tr>
        <td>${escapeHTML(i.products?.name_ml || "Item")}</td>
        <td>${i.quantity}${i.raw_breakdown ? ` (${escapeHTML(i.raw_breakdown)})` : ""}</td>
        <td>${formatCurrency(i.rate)}</td>
        <td>${formatCurrency(i.total)}</td>
      </tr>
    `
    )
    .join("");

  const html = `
    ${docHeader("TAX / SUPPLY INVOICE", `Bill #: ${order.order_number} | Date: ${formatDateDMY(order.delivery_date)}`)}
    <div style="margin-bottom:10px; font-size:0.9rem;">
      <strong>Shop:</strong> ${escapeHTML(order.stores?.name || "-")} (${escapeHTML(order.stores?.store_code || "")})<br>
      <strong>Route:</strong> ${escapeHTML(order.route)} | <strong>Phone:</strong> ${escapeHTML(order.stores?.phone || "-")}
    </div>
    <table class="print-table">
      <thead>
        <tr><th>Item</th><th>Qty</th><th>Rate</th><th>Amount</th></tr>
      </thead>
      <tbody>${itemsRows}</tbody>
    </table>
    <div style="margin-top:12px; text-align:right; font-size:0.95rem;">
      <div>Subtotal: ${formatCurrency(order.subtotal)}</div>
      <div>Discount: -${formatCurrency(order.discount)}</div>
      <div style="font-size:1.1rem; margin-top:4px;"><strong>Net Total: ${formatCurrency(order.total_amount)}</strong></div>
    </div>
    <div class="print-footer-sign">
      <span>Receiver Signature</span>
      <span>For ${escapeHTML(APP_CONFIG.COMPANY_NAME_EN)}</span>
    </div>
  `;
  triggerPrint(html);
}

export function printPaymentReceipt(pmt) {
  const html = `
    ${docHeader("PAYMENT RECEIPT", `Receipt #: ${pmt.receipt_number || "-"} | Date: ${formatDateDMY(pmt.payment_date)}`)}
    <table class="print-table">
      <tbody>
        <tr><th>Shop Name</th><td>${escapeHTML(pmt.stores?.name || "-")}</td></tr>
        <tr><th>Payment Method</th><td>${escapeHTML(pmt.payment_method)}</td></tr>
        <tr><th>Reference</th><td>${escapeHTML(pmt.reference_no || "-")}</td></tr>
        <tr><th>Amount Received</th><td><strong>${formatCurrency(pmt.amount)}</strong></td></tr>
        <tr><th>Notes</th><td>${escapeHTML(pmt.notes || "-")}</td></tr>
      </tbody>
    </table>
    <div class="print-footer-sign">
      <span>Customer Copy</span>
      <span>Authorized Signatory</span>
    </div>
  `;
  triggerPrint(html);
}

export function printDeliveryManifest(date, route, rows) {
  const trs = rows
    .map((o, idx) => {
      const q = (code) => (o.order_items || []).find((i) => i.products?.code === code)?.quantity || 0;
      return `
        <tr>
          <td>${idx + 1}</td>
          <td>${escapeHTML(o.stores?.name || "-")}</td>
          <td>${escapeHTML(o.route)}</td>
          <td>${q("IDIYAPPAM")}</td>
          <td>${q("VELLAYAPPAM")}</td>
          <td>${q("IDLI")}</td>
          <td>${formatCurrency(o.total_amount)}</td>
          <td></td>
        </tr>
      `;
    })
    .join("");

  const html = `
    ${docHeader("DAILY DELIVERY MANIFEST", `Delivery Date: ${formatDateDMY(date)} | Route: ${route}`)}
    <table class="print-table">
      <thead>
        <tr><th>Sl</th><th>Shop</th><th>Route</th><th>ഇടിയപ്പം</th><th>വെള്ളയപ്പം</th><th>ഇഡ്ഡലി</th><th>Bill</th><th>Sign</th></tr>
      </thead>
      <tbody>${trs}</tbody>
    </table>
  `;
  triggerPrint(html);
}

export function printProductionSheet(metrics) {
  const prodRows = Object.values(metrics.productTotals || {})
    .map((pt) => {
      const breakdown = Object.keys(pt.packetsMap)
        .sort((a, b) => Number(a) - Number(b))
        .map((sz) => `${sz}×${pt.packetsMap[sz]}`)
        .join(", ");
      return `
        <tr>
          <td>${escapeHTML(pt.name_ml)}</td>
          <td><strong>${pt.total}</strong></td>
          <td>${escapeHTML(breakdown || "-")}</td>
        </tr>
      `;
    })
    .join("");

  const html = `
    ${docHeader("KITCHEN PRODUCTION & PACKAGING SHEET", `Date: ${formatDateDMY(metrics.selectedDate)} | Route: ${metrics.selectedRoute}`)}
    <table class="print-table">
      <thead>
        <tr><th>Product</th><th>Total Pcs</th><th>Packet Sizes</th></tr>
      </thead>
      <tbody>${prodRows}</tbody>
    </table>
  `;
  triggerPrint(html);
}

export function printShopStatement(stmt) {
  const rowsHtml = stmt.rows
    .map(
      (r) => `
      <tr>
        <td>${formatDateDMY(r.entry_date)}</td>
        <td>${escapeHTML(r.ref_no)}</td>
        <td>${escapeHTML(r.description)}</td>
        <td>${r.debit > 0 ? formatCurrency(r.debit) : "-"}</td>
        <td>${r.credit > 0 ? formatCurrency(r.credit) : "-"}</td>
        <td>${formatCurrency(r.running_balance)}</td>
      </tr>
    `
    )
    .join("");

  const html = `
    ${docHeader("SHOP ACCOUNT STATEMENT", `${stmt.store.name} (#${stmt.store.store_code})`)}
    <div style="margin-bottom:10px; font-size:0.9rem;">
      <strong>Opening:</strong> ${formatCurrency(stmt.openingBalance)} |
      <strong>Debits:</strong> ${formatCurrency(stmt.totalDebits)} |
      <strong>Credits:</strong> ${formatCurrency(stmt.totalCredits)} |
      <strong>Closing:</strong> ${formatCurrency(stmt.closingBalance)}
    </div>
    <table class="print-table">
      <thead>
        <tr><th>Date</th><th>Ref</th><th>Particulars</th><th>Debit</th><th>Credit</th><th>Balance</th></tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
  triggerPrint(html);
}

export function printGenericReport(payload) {
  const html = `
    ${docHeader(payload.title)}
    <table class="print-table">
      <thead>
        <tr>${payload.headers.map((h) => `<th>${escapeHTML(h)}</th>`).join("")}</tr>
      </thead>
      <tbody>
        ${payload.rows
          .map(
            (r) =>
              `<tr>${r.map((c) => `<td>${escapeHTML(typeof c === "number" ? formatCurrency(c) : String(c))}</td>`).join("")}</tr>`
          )
          .join("")}
      </tbody>
    </table>
  `;
  triggerPrint(html);
}
