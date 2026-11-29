export function validateStoreInput(payload) {
  const errors = [];
  if (!payload.store_code || !String(payload.store_code).trim()) {
    errors.push("Shop Code is required.");
  }
  if (!payload.name || !String(payload.name).trim()) {
    errors.push("Shop Name is required.");
  }
  if (!payload.area || !String(payload.area).trim()) {
    errors.push("Default Route is required.");
  }
  const opening = Number(payload.opening_balance ?? 0);
  if (isNaN(opening)) {
    errors.push("Opening Balance must be a valid number.");
  }
  return errors;
}

export function validatePaymentInput(payload) {
  const errors = [];
  if (!payload.storeId) {
    errors.push("Please select a shop.");
  }
  if (!payload.paymentDate) {
    errors.push("Payment Date is required.");
  }
  const amt = Number(payload.amount);
  if (isNaN(amt) || amt <= 0) {
    errors.push("Amount must be greater than zero.");
  }
  if (!payload.paymentMethod) {
    errors.push("Payment Method is required.");
  }
  return errors;
}

export function validateOrderInput(payload) {
  const errors = [];
  if (!payload.store_id) {
    errors.push("Please select a store.");
  }
  if (!payload.delivery_date) {
    errors.push("Delivery Date is required.");
  }
  if (!payload.route) {
    errors.push("Delivery Route is required.");
  }
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    errors.push("Add at least one item quantity.");
  }
  return errors;
}
