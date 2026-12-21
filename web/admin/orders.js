// API
const API = API_BASE;
const searchUrl = new URLSearchParams(window.location.search).get("search");
// Buttons
const newOrder = document.getElementById("newOrderBtn");
const closeModal = document.getElementById("orderFormCloseBtn");
const cancelModal = document.getElementById("orderFormCancelBtn");
const addItemBtn = document.getElementById("addItemBtn");
const confirmDeleteBtn = document.getElementById("confirmActionBtn");
const cancelDeleteBtn = document.getElementById("confirmCancelBtn");
const orderFormTitle = document.getElementById("orderFormTitle");
const orderFormSubmitBtn = document.getElementById("orderFormSubmitBtn");

// spans
const totalOrders = document.getElementById("totalOrders");
const pendingOrders = document.getElementById("pendingOrders");
const soldOrders = document.getElementById("soldOrders");
const totalRevenue = document.getElementById("totalRevenue");

// Modal || Containers
const modalOverlay = document.getElementById("orderFormModal");
const itemsEmptyNote = document.getElementById("itemsEmptyNote");
const emptyState = document.getElementById("ordersEmpty");
const ordersTable = document.getElementById("ordersTableBody");
const confirmDeleteModal = document.getElementById("confirmModal");
const orderDetailModal = document.getElementById("orderDetailModal");
const orderDetailCloseBtn = document.getElementById("orderDetailCloseBtn");
const orderDetailCloseBtn2 = document.getElementById("orderDetailCloseBtn2");
const detailMarkSoldBtn = document.getElementById("detailMarkSoldBtn");
const detailEditBtn = document.getElementById("detailEditBtn");
const printReceiptBtn = document.getElementById("printReceiptBtn");
const downloadReceiptBtn = document.getElementById("downloadReceiptBtn");
const receiptPrintArea = document.getElementById("receiptPrintArea");

// Pagination controls
const prevPageBtn = document.getElementById("prevPage");
const nextPageBtn = document.getElementById("nextPage");
const paginationInfo = document.getElementById("paginationInfo");
const pageCurrent = document.getElementById("pageCurrent");

// Inputs
const nameInput = document.getElementById("buyerName");
const phoneInput = document.getElementById("buyerPhone");
const addressInput = document.getElementById("buyerAddress");
const noteInput = document.getElementById("buyerNote");
const sourceInput = document.getElementById("source");
const discountInput = document.getElementById("discount");
const orderSearchInput = document.getElementById("orderSearch");
const statusFilter = document.getElementById("statusFilter");
const orderItemsList = document.getElementById("orderItemsList");
const orderForm = document.getElementById("orderForm");
const salesMetricToggle = document.getElementById("salesMetricToggle");
let salesPeriodtoggle = document.getElementById("salesPeriodToggle");
const salesTypeToggle = document.getElementById("salesTypeToggle");
// State
let allProducts = [];
let allVariants = []; // Flattened list for quick searching
let orders = [];
let ordersPagination = null;
let currentSearch = "";
currentSearch = searchUrl || "";
orderSearchInput.value = searchUrl || "";
const newUrl = currentSearch
  ? `?search=${encodeURIComponent(currentSearch)}`
  : window.location.pathname;

history.replaceState({ search: currentSearch }, "", newUrl);

let currentStatus = "";
let currentMetric = "revenue";
let currentPeriod = "day";
let currentType = "line";
let currentPage = 1;
let currentDetailOrder = null; // full order object for whichever order is open in #orderDetailModal, used by printReceiptBtn
let salesChart = null;
let salesChartOrders = null; // second chart, only for the "Both" metric

// ============================================
// Shared body-scroll lock for modals.
// Uses a counter (not a plain boolean) so that if two modals were ever
// open at once, closing one wouldn't prematurely re-enable scrolling
// while the other is still up.
// ============================================
let openModalCount = 0;
const scrollableMain = document.querySelector("main");
function lockBodyScroll() {
  openModalCount += 1;
  document.documentElement.style.overflow = "hidden";
  document.body.style.overflow = "hidden";
  if (scrollableMain) scrollableMain.style.overflow = "hidden";
}
function unlockBodyScroll() {
  openModalCount = Math.max(0, openModalCount - 1);
  if (openModalCount === 0) {
    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
    if (scrollableMain) scrollableMain.style.overflow = "";
  }
}

function buildOrdersUrl() {
  const params = new URLSearchParams();
  params.set("page", currentPage);
  if (currentStatus) params.set("status", currentStatus);
  if (currentSearch) params.set("search", currentSearch);

  return `${ORDERS_API}?${params.toString()}`;
}

function escapeHTML(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatOptions(options) {
  if (!options) return "";
  return Object.values(options).filter(Boolean).join(" · ");
}

// ============================================
// Modal open/close + form reset
// ============================================
function openModal() {
  modalOverlay.classList.add("active");
  lockBodyScroll();
}
function closeModal_() {
  modalOverlay.classList.remove("active");
  unlockBodyScroll();
}

function resetOrderForm() {
  orderForm.reset();
  delete orderForm.dataset.orderId;
  orderFormTitle.textContent = "New Order";
  orderFormSubmitBtn.textContent = "Create Order";
  orderItemsList.innerHTML = "";
  itemsEmptyNote.hidden = false;
  orderItemsList.appendChild(itemsEmptyNote);
  calculateSubtotal();
}

newOrder.addEventListener("click", () => {
  resetOrderForm(); // always start a fresh "New Order" form, even after a cancelled edit
  openModal();
});
function openOrderDetailModal() {
  orderDetailModal.classList.add("active");
  lockBodyScroll();
}

function closeOrderDetailModal() {
  orderDetailModal.classList.remove("active");
  unlockBodyScroll();
  currentDetailOrder = null;
}
closeModal.addEventListener("click", closeModal_);
cancelModal.addEventListener("click", closeModal_);

// Click outside the modal card closes it — same behavior the detail
// modal already had, added here for the order form and confirm-delete
// modals too. Guarded on e.target === overlay so clicks inside the card
// itself (which bubble up to the overlay) don't close it.
modalOverlay.addEventListener("click", (e) => {
  if (e.target === modalOverlay) {
    closeModal_();
  }
});

confirmDeleteModal.addEventListener("click", (e) => {
  if (e.target === confirmDeleteModal) {
    confirmDeleteModal.classList.remove("active");
    unlockBodyScroll();
    delete confirmDeleteBtn.dataset.orderId;
  }
});

// ============================================
// Create / Edit submit (single handler, branches on dataset.orderId)
// ============================================
orderForm.addEventListener("submit", async (e) => {
  e.preventDefault();

  const orderInfo = gatherOrderInformations();
  const items = collectOrderItems();

  if (!items.length) {
    showToast("Add at least one item to the order.", "error");
    return;
  }

  const orderSubmission = { ...orderInfo, items };
  const editingId = orderForm.dataset.orderId;
  const isEditing = Boolean(editingId);

  orderFormSubmitBtn.disabled = true;
  try {
    const response = await fetch(
      isEditing ? `${ORDERS_API}/${editingId}` : `${ORDERS_API}`,
      {
        credentials: "include",
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(orderSubmission),
      },
    );

    if (!response.ok) {
      const message = await getErrorMessage(
        response,
        isEditing ? "Failed to update order" : "Failed to create order",
      );
      showToast(message, "error");
      return;
    }

    closeModal_();
    resetOrderForm();
    showToast(isEditing ? "Order updated" : "Order created", "success");
    loadOrders();
    loadQuickStats();
    loadSalesChart(currentPeriod, currentMetric, currentType);
  } catch (error) {
    showToast("Something went wrong", "error");
  } finally {
    orderFormSubmitBtn.disabled = false;
  }
});

function gatherOrderInformations() {
  return {
    buyerName: nameInput.value.trim(),
    buyerPhone: phoneInput.value.trim(),
    buyerAddress: addressInput.value.trim(),
    buyerNote: noteInput.value.trim(),
    source: sourceInput.value,
    discount: Number(discountInput.value || 0),
  };
}

// ============================================
// Products / variants
// ============================================
async function loadProducts() {
  try {
    allProducts = await fetchAllProducts();

    allVariants = allProducts.flatMap((product) =>
      (product.variants || []).map((variant) => ({
        variantId: variant.id,
        productId: product.id,
        status: product.status,
        price: variant.price,
        stock: variant.stock,
        displayName: [product.name, variantOptionsLabel(product, variant), formatMoney(variant.price)].filter(Boolean).join(" - "),
      })),
    );
  } catch (error) {
    console.warn("Falling back to demo data:", error.message);
  }
}

async function fetchSalesData(period) {
  try {
    const response = await fetch(
      `${ORDERS_API}/sales-over-time?period=${period}`,
      {
        credentials: "include",
      },
    );
    if (!response.ok) {
      throw new Error("Failed to fetch orders");
    }

    const result = await response.json();

    return result.buckets;
  } catch (error) {
    console.warn("data not loaded !", error.message);
    return null; // null = request failed, [] = loaded but empty
  }
}

// Only called when the chart is empty, to tell "no orders at all"
// apart from "orders exist but nothing is sold yet".
async function fetchOrderTotals() {
  try {
    const response = await fetch(`${ORDERS_API}/stats`, {
      credentials: "include",
    });
    if (!response.ok) throw new Error("Failed to fetch stats");
    return await response.json(); // { total, pending, sold, revenue }
  } catch (error) {
    console.warn("stats not loaded !", error.message);
    return null;
  }
}
const salesEmptyNoOrders = document.getElementById("salesEmptyNoOrders");
const salesEmptyNoSales = document.getElementById("salesEmptyNoSales");
const salesEmptyNoSalesText = document.getElementById("salesEmptyNoSalesText");

function hideSalesEmptyStates() {
  salesEmptyNoOrders.hidden = true;
  salesEmptyNoSales.hidden = true;
}

function destroySalesCharts() {
  if (salesChart) {
    salesChart.destroy();
    salesChart = null;
  }
  if (salesChartOrders) {
    salesChartOrders.destroy();
    salesChartOrders = null;
  }
}

async function showSalesEmptyState(canvas) {
  // Drop the old charts so they can't linger behind the message.
  destroySalesCharts();
  setSalesSplit(false);
  // Hide the canvas's pane, not just the canvas: the pane keeps its full
  // height and would push the message out of the chart area.
  canvas.parentElement.hidden = true;

  const totals = await fetchOrderTotals();
  const hasOrders = Boolean(totals && totals.total > 0);

  salesEmptyNoOrders.hidden = hasOrders;
  salesEmptyNoSales.hidden = !hasOrders;

  if (hasOrders) {
    salesEmptyNoSalesText.textContent =
      totals.pending > 0 && totals.sold === 0
        ? `You have ${totals.pending} pending ${totals.pending === 1 ? "order" : "orders"}. Mark one as sold and its revenue will show up here.`
        : "No sales recorded in this period.";
  }
}

async function loadSalesChart(
  period = "day",
  metric = "revenue",
  type = "line",
) {
  const canvas = document.getElementById("salesChart");
  if (!canvas) return;

  const buckets = await fetchSalesData(period);

  // Request failed: that's an error, not an empty state.
  if (buckets === null) {
    showToast("Failed to load sales chart", "error");
    return;
  }

  // Empty = no buckets, or buckets with nothing in them (covers a backend
  // that returns zero-filled days).
  const hasSales = buckets.some(
    (bucket) => bucket.revenue > 0 || bucket.count > 0,
  );
  if (!hasSales) {
    await showSalesEmptyState(canvas);
    return;
  }

  // Normal path: undo whatever the empty state did.
  hideSalesEmptyStates();
  canvas.parentElement.hidden = false;

  const specs = formatChartData(buckets, metric, type);

  destroySalesCharts();
  setSalesSplit(specs.length > 1);

  salesChart = StockCharts.create(canvas, specs[0]);
  if (specs[1]) {
    salesChartOrders = StockCharts.create(
      document.getElementById("salesChartOrders"),
      specs[1],
    );
  }
}

// "Both" shows two charts stacked on the same dates (revenue on top,
// orders below) instead of one chart with two y axes: dollars and
// order counts don't share a scale, and two scales on one chart make
// the lines' crossings look meaningful when they aren't.
function setSalesSplit(isSplit) {
  document
    .querySelector(".sales-chart-canvas-wrapper")
    ?.classList.toggle("is-split", isSplit);
  const ordersPane = document.getElementById("salesChartOrdersPane");
  if (ordersPane) ordersPane.hidden = !isSplit;
}

loadSalesChart();

// formatChartData(buckets, "revenue" | "count" | "both", "line" | "bar")
// → one StockCharts spec per chart to draw (two for "both").
// Styling and colors live in chart-theme.js.
function formatChartData(buckets, metric, type) {
  const labels = buckets.map((bucket) =>
    new Date(bucket.date).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    }),
  );
  const revenue = {
    type,
    labels,
    series: [
      {
        key: "revenue",
        label: "Revenue",
        data: buckets.map((bucket) => bucket.revenue),
      },
    ],
    format: "money",
  };
  const orders = {
    type,
    labels,
    series: [
      {
        key: "orders",
        label: "Orders",
        data: buckets.map((bucket) => bucket.count),
      },
    ],
    format: "count",
  };

  if (metric === "count") return [orders];
  if (metric === "both") {
    // each half names its own metric, since there's no shared legend
    return [
      { ...revenue, showLegend: true },
      { ...orders, showLegend: true },
    ];
  }
  return [revenue];
}
function checkRowStock(itemRow) {
  const variantId = Number(itemRow.dataset.selectedVariantId);
  const variant = allVariants.find((v) => v.variantId === variantId);
  const qty = Number(itemRow.querySelector(".item-qty-input")?.value || 0);

  const overStock =
    variant && Number.isFinite(variant.stock) && qty > variant.stock;
  itemRow.classList.toggle("stock-exceeded", Boolean(overStock));
}

// ============================================
// Quick stats (always unfiltered/global)
// ============================================
async function loadQuickStats() {
  try {
    const response = await fetch(`${ORDERS_API}/stats`, {
      credentials: "include",
    });
    if (!response.ok) throw new Error("Failed to fetch stats");
    const result = await response.json();
    console.log(result);
    renderQuickStats(result);
  } catch (error) {
    console.log(error.message);
  }
}

// The eye buttons on the revenue and profit cards. Which ones are hidden is
// remembered in this browser.
const HIDDEN_AMOUNTS_KEY = "ordersHiddenAmounts";
let hiddenAmounts = [];
try {
  const saved = JSON.parse(localStorage.getItem(HIDDEN_AMOUNTS_KEY));
  if (Array.isArray(saved)) hiddenAmounts = saved;
} catch (error) { }

function drawAmount(id) {
  const element = document.getElementById(id);
  const button = document.querySelector(`.card-eye[data-amount="${id}"]`);
  const isHidden = hiddenAmounts.includes(id);

  button.closest(".card").classList.toggle("is-blurred", isHidden);
  element.parentElement.setAttribute("aria-hidden", String(isHidden)); // screen readers too
  // the red loss card would give it away while the amount is hidden
  element.classList.toggle("is-loss", !isHidden && element.textContent.startsWith("-"));

  const label = `${isHidden ? "Show" : "Hide"} ${id === "totalProfit" ? "profit" : "revenue"}`;
  button.setAttribute("aria-label", label);
  button.title = label;
  button.querySelector("i").className = `fa-solid ${isHidden ? "fa-eye-slash" : "fa-eye"}`;
}

function setAmount(id, text) {
  document.getElementById(id).textContent = text;
  drawAmount(id);
}

document.querySelectorAll(".card-eye").forEach((button) => {
  const id = button.dataset.amount;
  drawAmount(id);
  button.addEventListener("click", () => {
    hiddenAmounts = hiddenAmounts.includes(id)
      ? hiddenAmounts.filter((hidden) => hidden !== id)
      : [...hiddenAmounts, id];
    try {
      localStorage.setItem(HIDDEN_AMOUNTS_KEY, JSON.stringify(hiddenAmounts));
    } catch (error) { }
    drawAmount(id);
  });
});

// Profit has three meanings: a number (0 or a loss included), null when a cost
// is missing, and undefined when this person isn't allowed to see it.
function formatProfit(profit, unknownText) {
  if (typeof profit !== "number") return unknownText;
  return `${profit < 0 ? "-" : ""}${formatMoney(Math.abs(profit), { cents: true })}`;
}

function renderProfitCard({ profit, sold, missingProfitCount = 0 }) {
  const profitCard = document.getElementById("profitCard");
  const profitNote = document.getElementById("profitNote");
  const canSeeProfit = profit !== undefined;

  profitCard.hidden = !canSeeProfit;
  profitCard.parentElement.classList.toggle("has-profit", canSeeProfit);
  if (!canSeeProfit) return;

  // No sold order has a known profit: "$0.00" would be a lie
  const nothingKnown = sold > 0 && missingProfitCount >= sold;
  setAmount("totalProfit", formatProfit(nothingKnown ? null : profit, "—"));

  profitNote.hidden = missingProfitCount === 0;
  profitNote.textContent =
    missingProfitCount === 1
      ? "1 order has no cost"
      : `${missingProfitCount} orders have no cost`;
  profitNote.title = "Orders without a buying price aren't counted in the profit";
}

function renderQuickStats(orders) {
  const formatted = orders.revenue.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });

  setAmount("totalRevenue", formatted);
  pendingOrders.textContent = orders.pending;
  soldOrders.textContent = orders.sold;
  totalOrders.textContent = orders.total;
  renderProfitCard(orders);
}

// ============================================
// Status filter pills
// ============================================
statusFilter.addEventListener("click", (e) => {
  const pill = e.target.closest(".status-pill");
  if (!pill) return;

  statusFilter.querySelectorAll(".status-pill").forEach((p) => {
    p.classList.remove("active");
    p.setAttribute("aria-selected", "false");
  });

  pill.classList.add("active");
  pill.setAttribute("aria-selected", "true");
  currentStatus = pill.dataset.status;
  currentPage = 1;
  loadOrders();
});

salesMetricToggle.addEventListener("click", (e) => {
  const pill = e.target.closest(".chart-toggle-btn");
  if (!pill) return;

  salesMetricToggle.querySelectorAll(".chart-toggle-btn").forEach((p) => {
    p.classList.remove("active");
    p.setAttribute("aria-selected", "false");
  });

  pill.classList.add("active");
  pill.setAttribute("aria-selected", "true");
  currentMetric = pill.dataset.metric;
  loadSalesChart(currentPeriod, currentMetric, currentType);
});

salesPeriodtoggle.addEventListener("click", (e) => {
  const pill = e.target.closest(".chart-toggle-btn");
  if (!pill) return;

  salesPeriodtoggle.querySelectorAll(".chart-toggle-btn").forEach((p) => {
    p.classList.remove("active");
  });
  pill.classList.add("active");
  currentPeriod = pill.dataset.period;
  loadSalesChart(currentPeriod, currentMetric, currentType);
});

salesTypeToggle.addEventListener("click", (e) => {
  const pill = e.target.closest(".chart-toggle-btn");
  if (!pill) return;

  salesTypeToggle.querySelectorAll(".chart-toggle-btn").forEach((p) => {
    p.classList.remove("active");
  });
  pill.classList.add("active");
  currentType = pill.dataset.type;
  loadSalesChart(currentPeriod, currentMetric, currentType);
});

// ============================================
// Search
// ============================================
let searchDebounceTimer;
orderSearchInput.addEventListener("input", () => {
  clearTimeout(searchDebounceTimer);

  searchDebounceTimer = setTimeout(() => {
    currentSearch = orderSearchInput.value.trim();

    const newUrl = currentSearch
      ? `${window.location.pathname}?search=${encodeURIComponent(currentSearch)}`
      : window.location.pathname;

    history.replaceState({ search: currentSearch }, "", newUrl);

    currentPage = 1;
    loadOrders();
  }, 300);
});
// ============================================
// Load + render orders
// ============================================
async function loadOrders() {
  try {
    const response = await fetch(buildOrdersUrl(), { credentials: "include" });
    if (!response.ok) throw new Error("Failed to fetch orders");
    const result = await response.json();
    orders = result.orders;
    ordersPagination = result.pagination;
    renderOrders(orders);
    renderPagination(ordersPagination);
  } catch (error) {
    console.log(error.message);
    showToast("Failed to load orders", "error");
  }
}

function renderOrders(orders) {
  emptyState.classList.toggle("active", orders.length === 0);

  ordersTable.innerHTML = orders
    .map((order) => {
      const isSold = order.status === "Sold";
      return `
    <tr data-order-id="${order.id}">
                  <td class="order-number" data-label="Order">${escapeHTML(order.orderNumber)}</td>
                  <td data-label="Buyer">
                    <span class="order-buyer-name">${escapeHTML(order.buyerName)}</span>
                    <span class="order-buyer-phone">${escapeHTML(order.buyerPhone)}</span>
                  </td>
                  <td data-label="Source"><span class="source-tag">${escapeHTML(order.source)}</span></td>
                  <td class="order-item-count" data-label="Items">${order.items?.length ?? 0} ${order.items?.length === 1 ? "item" : "items"}</td>
                  <td class="order-total" data-label="Total">${formatMoney(order.total || 0, { cents: true })}</td>
                  <td data-label="Status"><span class="status-badge ${escapeHTML(order.status)}">${escapeHTML(order.status)}</span></td>
                  <td class="order-date" data-label="Date">${formatDate(order.startDate)}</td>
                  <td class="col-actions" data-label="">
                    <div class="row-actions">
                      <button class="icon-btn view-order-btn" title="View"><i class="fa-solid fa-eye"></i></button>
                      <button class="icon-btn success mark-sold-btn" title="${isSold ? "Already sold" : "Mark as sold"}" ${isSold ? "disabled" : ""}><i class="fa-solid fa-check"></i></button>
                      <button class="icon-btn edit-order-btn" title="${isSold ? "Sold orders can't be edited" : "Edit"}" ${isSold ? "disabled" : ""}><i class="fa-solid fa-pen"></i></button>
                      <button class="icon-btn danger delete-order-btn" title="${isSold ? "Sold orders can't be deleted" : "Delete"}" ${isSold ? "disabled" : ""}><i class="fa-solid fa-trash"></i></button>
                    </div>
                  </td>
                </tr>`;
    })
    .join("");
}

function renderPagination(pagination) {
  if (!pagination) return;
  const { page, total, totalPages } = pagination;

  paginationInfo.textContent = `Showing ${orders.length} of ${total} orders`;
  pageCurrent.textContent = page;
  prevPageBtn.disabled = page <= 1;
  nextPageBtn.disabled = page >= totalPages;
}

prevPageBtn.addEventListener("click", () => {
  if (currentPage <= 1) return;
  currentPage -= 1;
  loadOrders();
});
nextPageBtn.addEventListener("click", () => {
  if (!ordersPagination || currentPage >= ordersPagination.totalPages) return;
  currentPage += 1;
  loadOrders();
});

// ============================================
// Order detail modal
// ============================================
orderDetailCloseBtn.addEventListener("click", () => {
  closeOrderDetailModal();
});

orderDetailCloseBtn2.addEventListener("click", () => {
  closeOrderDetailModal();
});
async function openOrderDetail(orderId) {
  try {
    const response = await fetch(`${ORDERS_API}/${orderId}`, {
      credentials: "include",
    });
    if (!response.ok) throw new Error("Failed to fetch order");
    const { order } = await response.json();

    orderDetailModal.dataset.orderId = order.id;

    document.getElementById("detailOrderNumber").textContent =
      order.orderNumber;
    const statusBadge = document.getElementById("detailStatusBadge");
    statusBadge.textContent = order.status;
    statusBadge.className = `status-badge ${order.status}`;

    document.getElementById("detailBuyerName").textContent =
      order.buyerName || "—";
    document.getElementById("detailBuyerPhone").textContent =
      order.buyerPhone || "—";
    document.getElementById("detailBuyerAddress").textContent =
      order.buyerAddress || "—";
    document.getElementById("detailSource").textContent = order.source || "—";
    document.getElementById("detailNote").textContent = order.buyerNote || "—";
    document.getElementById("detailStartDate").textContent = formatDate(
      order.startDate,
    );
    document.getElementById("detailCompletedDate").textContent = formatDate(
      order.completedAt,
    );

    document.getElementById("detailItemsBody").innerHTML = order.items
      .map((item) => {
        const variant = allVariants.find((v) => v.variantId === item.variantId);
        const overStock =
          variant &&
          Number.isFinite(variant.stock) &&
          item.quantity > variant.stock;

        return `
        <tr class="${overStock ? "stock-exceeded" : ""}">
          <td>
            <span class="detail-item-name">${escapeHTML(item.productName)}</span>
            <span class="detail-item-options">${escapeHTML(formatOptions(item.variantOptions))}</span>
          </td>
          <td>${item.quantity}</td>
          <td>${formatMoney(item.unitPrice * item.quantity, { cents: true })}</td>
        </tr>`;
      })
      .join("");

    document.getElementById("detailSubtotal").textContent =
      formatMoney(order.subtotal, { cents: true });
    document.getElementById("detailDiscount").textContent =
      formatMoney(order.discount, { cents: true });
    document.getElementById("detailTotal").textContent =
      formatMoney(order.total, { cents: true });

    document.getElementById("detailProfitRow").hidden = order.profit === undefined;
    const detailProfit = document.getElementById("detailProfit");
    detailProfit.textContent = formatProfit(order.profit, "Unknown, a cost is missing");
    detailProfit.classList.toggle("is-loss", order.profit < 0);

    const isSold = order.status === "Sold";
    detailEditBtn.style.display = isSold ? "none" : "";
    detailMarkSoldBtn.style.display = isSold ? "none" : "";

    currentDetailOrder = order;
    openOrderDetailModal();
  } catch (error) {
    showToast("Failed to load order details", "error");
  }
}

detailMarkSoldBtn.addEventListener("click", async () => {
  const orderId = orderDetailModal.dataset.orderId;
  if (!orderId) return;
  await markOrderSold(orderId, detailMarkSoldBtn);
  closeOrderDetailModal();
});

detailEditBtn.addEventListener("click", async () => {
  const orderId = orderDetailModal.dataset.orderId;
  if (!orderId) return;
  closeOrderDetailModal();
  await openOrderForEdit(orderId);
});
orderDetailModal.addEventListener("click", (e) => {
  if (e.target === orderDetailModal) {
    closeOrderDetailModal();
  }
});
// ============================================
// Print receipt — fills #receiptPrintArea from
// currentDetailOrder, reveals it, prints, then
// hides it again once the print dialog closes.
// ============================================
function fillReceipt(order) {
  document.getElementById("receiptOrderNumber").textContent =
    `#${order.orderNumber}`;
  document.getElementById("receiptDate").textContent = formatDate(
    order.startDate,
  );

  const statusEl = document.getElementById("receiptStatus");
  statusEl.textContent = order.status === "Sold" ? "Paid" : "Pending";
  statusEl.className = `receipt-status-pill ${order.status === "sold" ? "is-sold" : "is-pending"}`;

  document.getElementById("receiptBuyerName").textContent =
    order.buyerName || "—";
  document.getElementById("receiptBuyerPhone").textContent =
    order.buyerPhone || "—";
  document.getElementById("receiptBuyerAddress").textContent =
    order.buyerAddress || "—";
  document.getElementById("receiptSource").textContent = order.source || "—";

  document.getElementById("receiptItemsBody").innerHTML = order.items
    .map((item) => {
      const options = formatOptions(item.variantOptions);
      return `
      <tr>
        <td>
          ${escapeHTML(item.productName)}${options ? `<br><small>${escapeHTML(options)}</small>` : ""}
        </td>
        <td>${item.quantity}</td>
        <td>${formatMoney(item.unitPrice, { cents: true })}</td>
        <td>${formatMoney(item.unitPrice * item.quantity, { cents: true })}</td>
      </tr>`;
    })
    .join("");

  const noteRow = document.getElementById("receiptNoteRow");
  if (order.buyerNote) {
    document.getElementById("receiptNote").textContent = order.buyerNote;
    noteRow.hidden = false;
  } else {
    noteRow.hidden = true;
  }

  const itemCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
  document.getElementById("receiptItemCount").textContent =
    `Items (${itemCount})`;

  document.getElementById("receiptSubtotal").textContent =
    formatMoney(order.subtotal, { cents: true });
  document.getElementById("receiptDiscount").textContent =
    `-${formatMoney(order.discount, { cents: true })}`;
  document.getElementById("receiptTotal").textContent =
    formatMoney(order.total, { cents: true });

  // Faux barcode number — just the order number's digits,
  // padded/grouped so it reads like a real barcode caption.
  const digits = String(order.orderNumber || "").replace(/\D/g, "");
  const padded = digits.padStart(12, "0").slice(-12);
  document.getElementById("receiptBarcodeLabel").textContent = padded
    .match(/.{1,4}/g)
    .join(" ");
}

printReceiptBtn.addEventListener("click", () => {
  if (!currentDetailOrder) {
    showToast("No order loaded to print", "error");
    return;
  }

  fillReceipt(currentDetailOrder);
  receiptPrintArea.hidden = false;

  window.print();

  // Fallback for browsers (older Safari) that don't fire
  // "afterprint" reliably — hides the receipt after a generous
  // delay regardless. Harmless no-op if afterprint already did it.
  setTimeout(() => {
    receiptPrintArea.hidden = true;
  }, 60000);
});

// Re-hide the receipt once the print dialog closes (works in
// Chrome/Firefox/Edge). Safari doesn't reliably fire afterprint,
// so a short fallback timeout hides it regardless — if afterprint
// already fired first, this is just a harmless no-op re-hide.
window.addEventListener("afterprint", () => {
  receiptPrintArea.hidden = true;
});

// ============================================
// Download receipt — renders #receiptPrintArea to a
// canvas (html2canvas) and drops it into a single-page
// PDF (jsPDF) sized to the ticket itself, then triggers
// a browser download named after the order number.
// ============================================
downloadReceiptBtn.addEventListener("click", async () => {
  if (!currentDetailOrder) {
    showToast("No order loaded to download", "error");
    return;
  }

  if (
    typeof html2canvas === "undefined" ||
    typeof window.jspdf === "undefined"
  ) {
    showToast("Download tools failed to load — check your connection", "error");
    return;
  }

  fillReceipt(currentDetailOrder);
  receiptPrintArea.hidden = false;
  // Force the classic light paper palette for the snapshot,
  // regardless of the dashboard's current light/dark theme —
  // see the matching @media print rule for why.
  receiptPrintArea.classList.add("receipt-force-light");
  downloadReceiptBtn.classList.add("is-loading");
  downloadReceiptBtn.disabled = true;

  try {
    // Slight delay lets fonts/layout settle before the snapshot.
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const canvas = await html2canvas(receiptPrintArea, {
      backgroundColor: "#fdfbf3",
      scale: 1.5, // crisp output for a small, text-heavy ticket
      useCORS: true,
    });

    const imgData = canvas.toDataURL("image/jpeg", 0.75);
    const { jsPDF } = window.jspdf;

    // Convert the captured pixel size to PDF points (72pt/in
    // at the same 96dpi:scale ratio html2canvas rendered at)
    // so the PDF page matches the receipt's own proportions
    // instead of being dropped onto a generic A4 sheet.
    const pxToPt = 72 / (96 * 3);
    const pdfWidth = canvas.width * pxToPt;
    const pdfHeight = canvas.height * pxToPt;

    const pdf = new jsPDF({
      orientation: pdfWidth > pdfHeight ? "landscape" : "portrait",
      unit: "pt",
      format: [pdfWidth, pdfHeight],
    });

    pdf.addImage(imgData, "JPEG", 0, 0, pdfWidth, pdfHeight);
    pdf.save(`receipt-${currentDetailOrder.orderNumber || "order"}.pdf`);
  } catch (err) {
    console.error("Receipt download failed:", err);
    showToast("Couldn't generate the receipt PDF", "error");
  } finally {
    receiptPrintArea.hidden = true;
    receiptPrintArea.classList.remove("receipt-force-light");
    downloadReceiptBtn.classList.remove("is-loading");
    downloadReceiptBtn.disabled = false;
  }
});

// ============================================
// Shared "mark as sold" logic (used by row button + detail modal button)
// ============================================
async function markOrderSold(orderId, triggerBtn) {
  if (triggerBtn) triggerBtn.disabled = true;
  try {
    const response = await fetch(`${ORDERS_API}/${orderId}/sold`, {
      credentials: "include",
      method: "PUT",
    });

    if (!response.ok) {
      const message = await getErrorMessage(
        response,
        "Failed to mark order as sold",
      );
      showToast(message, "error");
      return;
    }

    showToast("Order marked as sold", "success");
    loadOrders();
    loadQuickStats();
    loadSalesChart(currentPeriod, currentMetric, currentType);
  } catch (error) {
    showToast("Something went wrong", "error");
  } finally {
    if (triggerBtn) triggerBtn.disabled = false;
  }
}

// ============================================
// Edit order — reuses #orderFormModal
// ============================================
async function openOrderForEdit(orderId) {
  try {
    const response = await fetch(`${ORDERS_API}/${orderId}`, {
      credentials: "include",
    });
    if (!response.ok) throw new Error("Failed to fetch order");
    const { order } = await response.json();

    if (order.status === "sold") {
      showToast("Sold orders can't be edited", "error");
      return;
    }

    resetOrderForm(); // clear any stale state before filling
    orderForm.dataset.orderId = order.id;
    orderFormTitle.textContent = "Edit Order";
    orderFormSubmitBtn.textContent = "Save Changes";

    nameInput.value = order.buyerName || "";
    phoneInput.value = order.buyerPhone || "";
    addressInput.value = order.buyerAddress || "";
    noteInput.value = order.buyerNote || "";
    sourceInput.value = order.source || "";
    discountInput.value = order.discount || 0;

    order.items.forEach((item) => addItemRowFromOrderItem(item));

    calculateSubtotal();
    openModal();
  } catch (error) {
    showToast("Failed to load order for editing", "error");
  }
}

function addItemRowFromOrderItem(item) {
  itemsEmptyNote.hidden = true;

  const itemRow = document.createElement("div");
  itemRow.classList.add("order-item-row");
  itemRow.dataset.selectedVariantId = item.variantId;
  itemRow.dataset.unitPrice = item.unitPrice;

  const lineTotal = formatMoney(item.unitPrice * item.quantity, { cents: true });
  const displayName = `${item.productName} - ${formatOptions(item.variantOptions)}`;

  itemRow.innerHTML = `
    <div class="variant-search">
      <input type="text" class="variant-search-input" placeholder="Search product" value="${escapeHTML(displayName)}" />
      <div class="variant-search-results"></div>
    </div>
    <input type="number" class="item-qty-input" min="1" value="${item.quantity}" />
    <div class="item-line-total">${lineTotal}</div>
    <button type="button" class="remove-item-btn" aria-label="Remove item">
      <i class="fa-solid fa-xmark"></i>
    </button>
  `;

  itemRow.querySelector(".remove-item-btn").addEventListener("click", () => {
    itemRow.remove();
    calculateSubtotal();
    if (orderItemsList.children.length === 0) {
      itemsEmptyNote.hidden = false;
    }
  });

  orderItemsList.appendChild(itemRow);
  checkRowStock(itemRow);
}

// ============================================
// Row actions: view / edit / delete / mark sold
// ============================================
ordersTable.addEventListener("click", async (e) => {
  const viewBtn = e.target.closest(".view-order-btn");
  const editBtn = e.target.closest(".edit-order-btn");
  const deleteBtn = e.target.closest(".delete-order-btn");
  const soldBtn = e.target.closest(".mark-sold-btn");

  if (viewBtn) {
    const orderId = viewBtn.closest("tr").dataset.orderId;
    await openOrderDetail(orderId);
    return;
  }
  if (editBtn) {
    const orderId = editBtn.closest("tr").dataset.orderId;
    await openOrderForEdit(orderId);
    return;
  }
  if (deleteBtn) {
    const orderId = deleteBtn.closest("tr").dataset.orderId;
    confirmDeleteBtn.dataset.orderId = orderId;
    confirmDeleteModal.classList.add("active");
    lockBodyScroll();
    return;
  }
  if (soldBtn) {
    const orderId = soldBtn.closest("tr").dataset.orderId;
    await markOrderSold(orderId, soldBtn);
  }
});

confirmDeleteBtn.addEventListener("click", async () => {
  const orderId = confirmDeleteBtn.dataset.orderId;
  if (!orderId) return;

  confirmDeleteBtn.disabled = true;
  try {
    const response = await fetch(`${ORDERS_API}/${orderId}`, {
      credentials: "include",
      method: "DELETE",
    });

    if (!response.ok) {
      const message = await getErrorMessage(response, "Failed to delete order");
      showToast(message, "error");
      return;
    }

    showToast("Order deleted", "success");
    confirmDeleteModal.classList.remove("active");
    unlockBodyScroll();
    loadOrders();
    loadQuickStats();
    loadSalesChart(currentPeriod, currentMetric, currentType);
  } catch (error) {
    showToast("Something went wrong", "error");
  } finally {
    confirmDeleteBtn.disabled = false;
    delete confirmDeleteBtn.dataset.orderId;
  }
});

cancelDeleteBtn?.addEventListener("click", () => {
  confirmDeleteModal.classList.remove("active");
  unlockBodyScroll();
  delete confirmDeleteBtn.dataset.orderId;
});

// ============================================
// Variant search inside item rows
// ============================================
orderItemsList.addEventListener("input", (e) => {
  const variantSearchInput = e.target.closest(".variant-search-input");
  if (!variantSearchInput) return;

  const itemRow = variantSearchInput.closest(".order-item-row");
  const resultsContainer = itemRow.querySelector(".variant-search-results");

  const searchTerm = variantSearchInput.value.trim().toLowerCase();
  if (!searchTerm) {
    resultsContainer.classList.remove("active");
    resultsContainer.innerHTML = "";
    return;
  }

  const matchingVariants = allVariants
    .filter(
      (item) =>
        item.status !== "ARCHIVED" &&
        item.displayName.toLowerCase().includes(searchTerm),
    )
    .slice(0, 20); // cap results so a broad term doesn't render hundreds of rows

  resultsContainer.classList.add("active");
  resultsContainer.innerHTML = matchingVariants
    .map(
      (item) => `
      <div class="variant-result" data-variant-id="${item.variantId}">
        <div class="variant-name">${escapeHTML(item.displayName)}</div>
      </div>
    `,
    )
    .join("");
});

// close variant search dropdown when clicking outside it
document.addEventListener("click", (e) => {
  if (e.target.closest(".variant-search")) return;
  document.querySelectorAll(".variant-search-results.active").forEach((el) => {
    el.classList.remove("active");
    el.innerHTML = "";
  });
});

function collectOrderItems() {
  const itemRows = document.querySelectorAll(".order-item-row");
  return Array.from(itemRows)
    .filter((row) => Number.isFinite(Number(row.dataset.selectedVariantId)))
    .map((row) => ({
      variantId: Number(row.dataset.selectedVariantId),
      quantity: Number(row.querySelector(".item-qty-input")?.value),
    }));
}

orderItemsList.addEventListener("click", (e) => {
  const result = e.target.closest(".variant-result");
  if (!result) return;

  const variantId = Number(result.dataset.variantId);
  const selectedVariant = allVariants.find((v) => v.variantId === variantId);
  if (!selectedVariant) return;

  const itemRow = result.closest(".order-item-row");
  const variantSearchInput = itemRow.querySelector(".variant-search-input");
  const variantPriceTotal = itemRow.querySelector(".item-line-total");
  const itemQuantity = itemRow.querySelector(".item-qty-input");

  itemRow.dataset.selectedVariantId = selectedVariant.variantId;
  itemRow.dataset.unitPrice = selectedVariant.price;

  variantSearchInput.value = selectedVariant.displayName;
  const total = selectedVariant.price * Number(itemQuantity.value);
  variantPriceTotal.textContent = formatMoney(total, { cents: true });
  calculateSubtotal();
  checkRowStock(itemRow);
  result.closest(".variant-search-results").classList.remove("active");
});

orderItemsList.addEventListener("change", (e) => {
  if (!e.target.classList.contains("item-qty-input")) return;

  const itemRow = e.target.closest(".order-item-row");
  const unitPrice = Number(itemRow.dataset.unitPrice || 0);
  const qty = Number(e.target.value || 1);
  const variantPriceTotal = itemRow.querySelector(".item-line-total");

  variantPriceTotal.textContent = formatMoney(unitPrice * qty, { cents: true });
  checkRowStock(itemRow);
  calculateSubtotal();
});

if (discountInput) {
  discountInput.addEventListener("input", calculateSubtotal);
}

function calculateSubtotal() {
  const itemRows = document.querySelectorAll(".order-item-row");
  let subtotal = 0;

  itemRows.forEach((row) => {
    const unitPrice = Number(row.dataset.unitPrice || 0);
    const quantity = Number(row.querySelector(".item-qty-input")?.value || 0);
    subtotal += unitPrice * quantity;
  });

  const subtotalElement = document.getElementById("summarySubtotal");
  const summaryTotal = document.getElementById("summaryTotal");
  if (subtotalElement) subtotalElement.textContent = formatMoney(subtotal, { cents: true });
  if (summaryTotal) {
    const discountVal = Math.max(0, Number(discountInput?.value || 0));
    summaryTotal.textContent = formatMoney(Math.max(0, subtotal - discountVal), { cents: true });
  }
  return subtotal;
}

addItemBtn.addEventListener("click", () => {
  itemsEmptyNote.hidden = true;

  const itemRow = document.createElement("div");
  itemRow.classList.add("order-item-row");

  itemRow.innerHTML = `
    <div class="variant-search">
      <input type="text" class="variant-search-input" placeholder="Search product" />
      <div class="variant-search-results"></div>
    </div>
    <input type="number" class="item-qty-input" min="1" value="1" />
    <div class="item-line-total">$0.00</div>
    <button type="button" class="remove-item-btn" aria-label="Remove item">
      <i class="fa-solid fa-xmark"></i>
    </button>
  `;

  itemRow.querySelector(".remove-item-btn").addEventListener("click", () => {
    itemRow.remove();
    calculateSubtotal();
    if (orderItemsList.children.length === 0) {
      itemsEmptyNote.hidden = false;
    }
  });

  orderItemsList.appendChild(itemRow);
  checkRowStock(itemRow);
});

loadProducts();
loadOrders();
// Put the profit card in place before the numbers arrive, so nothing jumps
renderProfitCard({ profit: canSeeCost ? 0 : undefined, sold: 0 });
loadQuickStats();
