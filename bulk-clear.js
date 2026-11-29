function clearFormInputsOnly(bulkSec) {
  const inputs = [...bulkSec.querySelectorAll("input[type='number'], input[type='text']")].filter(
    el => el.id !== "bulk-store-search" && el.id !== "bulk-order-date"
  );

  inputs.forEach(inp => {
    inp.value = inp.type === "number" ? "0" : "";
    inp.setAttribute("value", inp.value);
    inp.dispatchEvent(new Event("input", { bubbles: true }));
    inp.dispatchEvent(new Event("change", { bubbles: true }));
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

  if (!clearBtn.dataset.bound) {
    clearBtn.dataset.bound = "true";
    clearBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();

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

      clearFormInputsOnly(bulkSec);
      setTimeout(() => clearFormInputsOnly(bulkSec), 50);
    }, true);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", attachBulkClearButton);
} else {
  attachBulkClearButton();
}
setInterval(attachBulkClearButton, 1000);
