function wipeBulkStateAndDom(bulkSec) {
  try {
    Object.keys(localStorage).forEach(k => {
      if (/bulk|draft|order/i.test(k) && !/auth|supabase|token|session/i.test(k)) {
        localStorage.removeItem(k);
      }
    });
  } catch (_) {}

  const inputs = [...bulkSec.querySelectorAll("input")].filter(
    el => el.id !== "bulk-store-search" && el.id !== "bulk-order-date"
  );

  inputs.forEach(inp => {
    if (inp.type === "checkbox" || inp.type === "radio") {
      inp.checked = false;
    } else if (inp.type === "number") {
      inp.value = "0";
      inp.setAttribute("value", "0");
    } else {
      inp.value = "";
      inp.setAttribute("value", "");
    }
  });
}

function attachBulkClearButton() {
  const bulkSec = document.getElementById("tab-bulk-orders");
  if (!bulkSec) return;

  const stickyBar = bulkSec.querySelector(".sticky-bottom-bar");
  const existingClear = document.getElementById("bulk-clear-inputs-btn");

  if (existingClear) {
    existingClear.style.display = "none";
  }

  let clearBtn = document.getElementById("clear-bulk-order-btn");
  if (!clearBtn) {
    clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.id = "clear-bulk-order-btn";
    clearBtn.className = "btn btn-danger-soft btn-pill";
    clearBtn.innerHTML = "<i class='fa-solid fa-trash-can'></i> Clear Bulk Order";

    if (existingClear && existingClear.parentNode) {
      existingClear.parentNode.insertBefore(clearBtn, existingClear.nextSibling);
    } else if (stickyBar) {
      stickyBar.appendChild(clearBtn);
    }
  }

  if (clearBtn && !clearBtn.dataset.bound) {
    clearBtn.dataset.bound = "true";
    clearBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      const inputs = [...bulkSec.querySelectorAll("input[type='number'], input[type='text']")].filter(
        el => el.id !== "bulk-store-search" && el.id !== "bulk-order-date"
      );

      const hasValues = inputs.some(inp => {
        const v = String(inp.value || "").trim();
        return v !== "" && v !== "0";
      });

      if (hasValues) {
        const ok = window.confirm(
          "Clear current bulk order entries from the form? Saved orders in the database will NOT be deleted."
        );
        if (!ok) return;
      }

      wipeBulkStateAndDom(bulkSec);
      setTimeout(() => wipeBulkStateAndDom(bulkSec), 120);
      setTimeout(() => wipeBulkStateAndDom(bulkSec), 400);
    }, true);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", attachBulkClearButton);
} else {
  attachBulkClearButton();
}
setInterval(attachBulkClearButton, 1000);
