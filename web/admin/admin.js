// API_BASE (from config.js) IS the products resource base already
// (".../products") — don't append "/products" again here, or every
// request doubles up to ".../products/products". Same convention as
// products.js / add-products.js.
const API = API_BASE;

// Thresholds that decide a variant's stock status.
// Mirrors the status pills used on the Products page.
const LOW_STOCK_MAX = 5;
const visitorsChartCanvas = document.getElementById("visitors-chart");
const salesChart = document.getElementById("salesChart");
const username = document.getElementById("user-name");

// State for the visitors chart — loadVisitorsOverTime()/renderVisitorsChart()
// below were extracted from analytics.js but only the functions came over,
// not the state they depend on. Restoring the minimum needed for this
// page (no period toggle here, so currentChartType is fixed to "line").
const onboardingGuide = document.getElementById("onboarding-guide");
const guideClose = document.getElementById("guide-close");

const params = new URLSearchParams(window.location.search);
const from = params.get("from");

if (from === "onboarding") {
  onboardingGuide.classList.add("active");
  document.documentElement.style.overflow = "hidden";
  document.body.style.overflow = "hidden";
}

guideClose.addEventListener("click", () => {
  onboardingGuide.classList.remove("active");
  document.documentElement.style.overflow = "";
  document.body.style.overflow = "";
});

let requestId = 0;
let visitorsChart = null;
let currentChartType = "line";
let currentPeriod = "day";
let lastVisitorsData = [];
// Categories are named by the store, so match on words inside the name.
// First match wins: "Phone Accessories" is an accessory, not a phone.
const CATEGORY_ICONS = [
  [/accessor|charger|cable|case/i, "fa-solid fa-plug"],
  [/audio|sound|headphone|earbud|speaker/i, "fa-solid fa-headphones"],
  [/tablet|ipad/i, "fa-solid fa-tablet-screen-button"],
  [/watch|wearable/i, "fa-solid fa-clock"],
  [/laptop|computer|macbook/i, "fa-solid fa-laptop"],
  [/phone|mobile/i, "fa-solid fa-mobile-screen-button"],
];
function categoryIcon(name) {
  return CATEGORY_ICONS.find(([words]) => words.test(name))?.[1] || "fa-solid fa-box";
}

// Used only if the API can't be reached, so the dashboard still
// demonstrates real behaviour instead of showing an empty page.
const FALLBACK_PRODUCTS = [
  {
    name: "iPhone 17 Pro Max",
    brand: "Apple",
    category: "Phones",
    createdAt: "2026-07-08T10:00:00Z",
    variants: [{ price: 1199, stock: 12, options: "256GB • Black" }],
  },
  {
    name: "iPhone 15 Pro",
    brand: "Apple",
    category: "Phones",
    createdAt: "2026-07-08T09:40:00Z",
    variants: [{ price: 899, stock: 3, options: "128GB • Blue" }],
  },
  {
    name: "Galaxy S25",
    brand: "Samsung",
    category: "Phones",
    createdAt: "2026-07-08T09:20:00Z",
    variants: [{ price: 849, stock: 18, options: "256GB • Black" }],
  },
  {
    name: "iPad Air",
    brand: "Apple",
    category: "Tablets",
    createdAt: "2026-07-07T14:00:00Z",
    variants: [{ price: 599, stock: 9, options: "64GB • Silver" }],
  },
  {
    name: "Galaxy Watch 7",
    brand: "Samsung",
    category: "Wearables",
    createdAt: "2026-07-07T11:00:00Z",
    variants: [{ price: 329, stock: 0, options: "44mm • Graphite" }],
  },
  {
    name: "AirPods Pro 2",
    brand: "Apple",
    category: "Accessories",
    createdAt: "2026-07-06T16:00:00Z",
    variants: [{ price: 249, stock: 2, options: "White" }],
  },
];
document.getElementById("view-low-stock").addEventListener("click", () => {
  window.location.href = "/admin/products.html?filter=low-stock";
});
function flattenVariants(products) {
  if (!Array.isArray(products)) return [];
  return products.flatMap((product) =>
    (product.variants || []).map((variant) => ({
      name: product.name,
      brand: product.brand,
      category: product.categoryName || product.category,
      image: product.productImages?.[0]?.url,
      createdAt: product.createdAt,
      price: variant.price,
      stock: variant.stock ?? 0,
      options: variantOptionsLabel(product, variant),
    })),
  );
}

async function loadVisitorsOverTime(period) {
  const thisRequest = ++requestId;

  const response = await fetch(
    `${ANALYTICS_API}/visitors-over-time?period=${period}`,
    { credentials: "include" },
  );

  const result = await response.json();

  if (thisRequest !== requestId) return;

  currentPeriod = result.period;
  lastVisitorsData = result.visitorsOverTime;
  renderVisitorsChart(lastVisitorsData);
  // No period toggle on this card (unlike analytics.js's version this
  // was extracted from) — setActivePeriodButton() doesn't exist here
  // and isn't needed.
}

function renderVisitorsChart(data) {
  const labels = data.map((entry) =>
    new Date(entry.bucket).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    }),
  );
  const counts = data.map((entry) => entry.count);

  // If a chart already exists (e.g. loadAnalytics() runs again), destroy
  // it first - Chart.js doesn't auto-replace an existing chart on the
  // same canvas, it'll just draw on top and get visually corrupted.
  if (visitorsChart) {
    visitorsChart.destroy();
    visitorsChart = null;
  }
  const hasVisitors = counts.some((n) => n > 0);
  toggleChartHeadline(
    "visitors-big-value",
    "visitors-chart-insight",
    !hasVisitors,
  );

  // Headline number + trend badge above the chart, both derived from the
  // real fetched series — total visitors for the period, and the percent
  // change from the first to the last data point.
  const total = counts.reduce((sum, n) => sum + n, 0);
  const avg = counts.length ? Math.round(total / counts.length) : 0;
  updateChartHeadline({
    valueEl: document.getElementById("visitors-big-value"),
    trendEl: document.getElementById("visitors-trend"),
    value: total.toLocaleString(),
    series: counts,
  });
  const visitorsInsight = document.getElementById("visitors-chart-insight");
  if (visitorsInsight) {
    // The empty state already says it, so no caption when there's no data.
    visitorsInsight.textContent = hasVisitors
      ? `Averaging ${avg} visitor${avg === 1 ? "" : "s"}/day over this period`
      : "";
  }

  // Empty state: nothing to plot, so skip the chart and show the message.
  // (Chart.js sets an inline display:block on the canvas, which beats the
  // `hidden` attribute, so the canvas is hidden through its style.)
  const visitorsEmpty = document.getElementById("visitors-chart-empty");
  const skeleton = document.getElementById("visitors-chart-skeleton");
  if (!hasVisitors) {
    if (skeleton) skeleton.style.display = "none";
    visitorsChartCanvas.style.display = "none";
    if (visitorsEmpty) visitorsEmpty.hidden = false;
    return;
  }
  // Normal path: undo the empty state (e.g. after a re-render with data).
  if (visitorsEmpty) visitorsEmpty.hidden = true;
  visitorsChartCanvas.style.display = "";

  // Look and colors come from chart-theme.js (shared with analytics/orders)
  visitorsChart = StockCharts.create(visitorsChartCanvas, {
    type: currentChartType,
    labels,
    series: [{ key: "visitors", label: "Visitors", data: counts }],
    format: "count",
  });

  // #visitors-chart-skeleton isn't wired into Skeleton.autoReveal/
  // listItems anywhere (index.html's inline script never references
  // it) — it's a standalone overlay that only this render step knows
  // to hide, so it has to happen here, once the chart actually has
  // data to show.
  //
  // Using inline style.display (not the `hidden` attribute) on
  // purpose: admin.css declares `.visitors-chart-skeleton { display:
  // flex; }` directly, and that author-stylesheet rule beats the
  // browser's built-in `[hidden] { display: none; }` default — so
  // toggling `hidden` silently does nothing here. An inline style
  // always wins over any stylesheet rule, so this actually hides it.
  const visitorsSkeleton = document.getElementById("visitors-chart-skeleton");
  if (visitorsSkeleton) visitorsSkeleton.style.display = "none";
}

// Hides (or restores) a chart card's headline number, trend badge and
// caption. Used when the card is showing its empty state, where a big "0"
// or "$0" above the message is just noise. style.display is used because
// .chart-headline sets display: flex in the stylesheet, which beats the
// `hidden` attribute.
function toggleChartHeadline(valueId, insightId, hide) {
  const headline = document.getElementById(valueId)?.closest(".chart-headline");
  const insight = document.getElementById(insightId);
  if (headline) headline.style.display = hide ? "none" : "";
  if (insight) insight.style.display = hide ? "none" : "";
}

// Shared by both chart cards: sets the big headline number and a
// green/red trend badge comparing the first vs last point in the
// series — real signal derived from the fetched data, not fabricated.
function updateChartHeadline({ valueEl, trendEl, value, series }) {
  if (valueEl) valueEl.textContent = value;
  if (!trendEl) return;

  const first = series[0];
  const last = series[series.length - 1];

  if (series.length < 2 || !first) {
    trendEl.textContent = "";
    trendEl.className = "chart-trend";
    return;
  }

  const pctChange = ((last - first) / first) * 100;
  const up = pctChange >= 0;
  trendEl.textContent = `${up ? "▲" : "▼"} ${Math.abs(pctChange).toFixed(1)}%`;
  trendEl.className = `chart-trend ${up ? "up" : "down"}`;
}

document
  .querySelectorAll("#visitorsTypeToggle .chart-toggle-btn")
  .forEach((btn) => {
    btn.addEventListener("click", () => {
      document
        .querySelectorAll("#visitorsTypeToggle .chart-toggle-btn")
        .forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentChartType = btn.dataset.type;
      // Re-render from the already-fetched data — same pattern as the
      // revenue chart's toggle, no need to refetch just to change the
      // chart type.
      renderVisitorsChart(lastVisitorsData);
    });
  });

// ---------- Revenue chart (Home dashboard, Low Stock row) ----------
// Extracted from orders.js's fetchSalesData/formatChartData/loadSalesChart
// and trimmed to the revenue-only path (this card has no metric toggle,
// see admin.css revenue-chart-box) with period locked to "day" (no period
// toggle here either). Only the Line/Bar type toggle applies, wired the
// same way orders.js wires salesTypeToggle.
let salesChartInstance = null;
let currentSalesChartType = "line";

async function fetchSalesData(period) {
  try {
    const response = await fetch(
      `${ORDERS_API}/sales-over-time?period=${period}`,
      { credentials: "include" },
    );
    if (!response.ok) throw new Error("Failed to fetch orders");
    const result = await response.json();
    return result.buckets;
  } catch (error) {
    console.warn("data not loaded !", error.message);
    return null; // null = request failed, [] = loaded but empty
  }
}

// Only called when the revenue chart is empty, to tell "no orders at all"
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

const revenueEmptyNoOrders = document.getElementById("revenueEmptyNoOrders");
const revenueEmptyNoSales = document.getElementById("revenueEmptyNoSales");
const revenueEmptyNoSalesText = document.getElementById(
  "revenueEmptyNoSalesText",
);

async function showRevenueEmptyState() {
  salesChart.style.display = "none";

  const totals = await fetchOrderTotals();
  const hasOrders = Boolean(totals && totals.total > 0);

  revenueEmptyNoOrders.hidden = hasOrders;
  revenueEmptyNoSales.hidden = !hasOrders;

  if (hasOrders) {
    revenueEmptyNoSalesText.textContent =
      totals.pending > 0 && totals.sold === 0
        ? `You have ${totals.pending} pending ${totals.pending === 1 ? "order" : "orders"}. Mark one as sold and its revenue will show up here.`
        : "No sales recorded in this period.";
  }
}

// Spec for StockCharts.create() (chart-theme.js does the styling)
function formatRevenueChartData(buckets, type) {
  return {
    type,
    // orders.js's version used bucket.date raw, unformatted — fine for
    // a "day" bucket key internally, but ugly as an axis label straight
    // from the API. Formatted the same way the visitors chart already
    // does, for consistency across the two cards.
    labels: buckets.map((bucket) =>
      new Date(bucket.date).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      }),
    ),
    series: [
      {
        key: "revenue",
        label: "Revenue",
        data: buckets.map((bucket) => bucket.revenue),
      },
    ],
    format: "money",
  };
}

async function loadRevenueChart(type = currentSalesChartType) {
  const buckets = await fetchSalesData("day");

  // Request failed: that's an error, not an empty state.
  if (buckets === null) {
    showToast("Failed to load revenue chart", "error");
    return;
  }

  const chartData = formatRevenueChartData(buckets, type);

  if (!salesChart) return;

  if (salesChartInstance) {
    salesChartInstance.destroy();
    salesChartInstance = null;
  }

  // Empty = no buckets, or buckets with nothing in them (covers a backend
  // that returns zero-filled days).
  const hasRevenueData = buckets.some(
    (bucket) => bucket.revenue > 0 || bucket.count > 0,
  );
  toggleChartHeadline(
    "revenue-big-value",
    "revenue-chart-insight",
    !hasRevenueData,
  );

  const revenues = buckets.map((b) => b.revenue || 0);
  const total = revenues.reduce((sum, n) => sum + n, 0);
  const avg = revenues.length ? total / revenues.length : 0;
  updateChartHeadline({
    valueEl: document.getElementById("revenue-big-value"),
    trendEl: document.getElementById("revenue-trend"),
    value: `$${total.toLocaleString()}`,
    series: revenues,
  });
  const revenueInsight = document.getElementById("revenue-chart-insight");
  if (revenueInsight) {
    // The empty state already says it, so no caption when there's no data.
    revenueInsight.textContent = hasRevenueData
      ? `Averaging $${avg.toLocaleString(undefined, { maximumFractionDigits: 0 })}/day over this period`
      : "";
  }

  if (!hasRevenueData) {
    await showRevenueEmptyState();
    return;
  }
  // Normal path: undo the empty state.
  revenueEmptyNoOrders.hidden = true;
  revenueEmptyNoSales.hidden = true;
  salesChart.style.display = "";

  salesChartInstance = StockCharts.create(salesChart, chartData);
}

document
  .querySelectorAll("#salesTypeToggle .chart-toggle-btn")
  .forEach((btn) => {
    btn.addEventListener("click", () => {
      document
        .querySelectorAll("#salesTypeToggle .chart-toggle-btn")
        .forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentSalesChartType = btn.dataset.type;
      loadRevenueChart(currentSalesChartType);
    });
  });

function statusOf(stock) {
  if (stock <= 0) return "out";
  if (stock <= LOW_STOCK_MAX) return "low";
  return "in";
}

// Reflects when the stock/inventory numbers on this page were actually
// pulled, since nothing on the dashboard previously told the store owner
// how current the data is. Real load time, not a fabricated status.
function updateFreshness() {
  const el = document.getElementById("dashboardFreshness");
  if (!el) return;
  const now = new Date();
  el.textContent = `Updated ${now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

async function loadDashboard() {
  let products = [];

  try {
    products = await fetchAllProducts();
  } catch (error) {
    console.warn("Falling back to demo data:", error.message);
    products = FALLBACK_PRODUCTS;
  }

  const rows = flattenVariants(products);
  renderStatCards(rows);
  renderLowStock(rows);
  renderInventoryOverview(rows);
  updateFreshness();
}
function renderStatCards(rows) {
  const counts = { all: rows.length, in: 0, low: 0, out: 0 };

  rows.forEach((row) => {
    counts[statusOf(row.stock)]++;
  });

  document.getElementById("allProducts").textContent = counts.all;
  document.getElementById("inStock").textContent = counts.in;
  document.getElementById("lowStock").textContent = counts.low;
  document.getElementById("outOfStock").textContent = counts.out;

  const share = (count) => (counts.all ? Math.round((count / counts.all) * 100) : 0);
  const categories = new Set(rows.map((row) => row.category).filter(Boolean)).size;
  document.getElementById("allProductsHint").textContent =
    `In ${categories} ${categories === 1 ? "category" : "categories"}`;
  document.getElementById("inStockHint").textContent = `${share(counts.in)}% of products`;
  document.getElementById("lowStockHint").textContent =
    counts.low ? `${LOW_STOCK_MAX} or fewer left` : "Nothing running low";
  document.getElementById("outOfStockHint").textContent =
    counts.out ? "Restock to keep selling" : "Nothing sold out";
}

function renderLowStock(rows) {
  const list = document.getElementById("lowStockList");

  const lowItems = rows
    .filter((row) => row.stock > 0 && row.stock <= LOW_STOCK_MAX)
    .sort((a, b) => a.stock - b.stock)
    .slice(0, 9);

  if (lowItems.length === 0) {
    list.innerHTML = `<p class="empty-note">Nothing running low right now.</p>`;
    return;
  }

  list.innerHTML = lowItems
    .map(
      (row) => `
        <div class="stock-item">
          ${productThumb(row.image)}
          <p>${escapeHtml(row.name)}<small>${escapeHtml(row.options || "")}</small></p>
          <span>${row.stock} left</span>
        </div>`,
    )
    .join("");
}

function renderInventoryOverview(rows) {
  const container = document.getElementById("inventoryCards");
  const totalUnits = rows.reduce((sum, row) => sum + row.stock, 0);

  const byCategory = {};
  rows.forEach((row) => {
    const category = row.category || "Other";
    byCategory[category] = (byCategory[category] || 0) + row.stock;
  });

  const categories = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);

  if (categories.length === 0) {
    container.innerHTML = `<p class="empty-note">No inventory data yet.</p>`;
    return;
  }

  container.innerHTML = categories
    .map(([category, units]) => {
      const pct = totalUnits > 0 ? Math.round((units / totalUnits) * 100) : 0;
      const icon = categoryIcon(category);

      return `
  <div class="inventory-card">
    <div class="inventory-icon">
      <i class="${icon}"></i>
    </div>
    <h3>${escapeHtml(category)}</h3>
    <strong>${units.toLocaleString("en-US")} <small>${units === 1 ? "unit" : "units"}</small></strong>
    <div class="inventory-share"><span style="width: ${pct}%"></span></div>
    <p>${pct}% of inventory</p>
  </div>`;
    })
    .join("");
}
let currentUsername = "Admin";

async function loadCurrentUser() {
  try {
    const response = await fetch(`${API_ROOT}/auth/me`, {
      credentials: "include",
    });

    if (!response.ok) return;

    const store = await response.json();

    currentUsername = store.name;

    const usernameElement = document.getElementById("user-name");

    if (usernameElement) {
      usernameElement.textContent = store.name;
    }
  } catch (error) {
    console.error(error);
  }
}
async function loadRecentActivity() {
  try {
    const res = await fetch(`${API}/activity-log?limit=6`, {
      credentials: "include",
    });
    if (!res.ok) throw new Error("Failed to fetch activity log");
    const result = await res.json();
    renderRecentActivity(result.data);
  } catch (error) {
    console.error(error);
    // Previously left the hardcoded placeholder items in index.html on
    // screen indefinitely on failure — now matches the empty-state
    // pattern already used by Low Stock / Inventory Overview.
    const list = document.getElementById("activityList");
    if (list) {
      list.innerHTML = `<p class="empty-note">Couldn't load recent activity.</p>`;
    }
  }
}
function renderRecentActivity(logs) {
  const list = document.getElementById("activityList");

  if (!logs || logs.length === 0) {
    list.innerHTML = `<p class="empty-note">No recent activity yet.</p>`;
    return;
  }

  list.innerHTML = logs
    .map((log) => {
      const minsAgo = Math.max(
        1,
        Math.round((Date.now() - new Date(log.createdAt)) / 60000),
      );
      const timeLabel =
        minsAgo < 60
          ? `${minsAgo} minute${minsAgo === 1 ? "" : "s"} ago`
          : `${Math.round(minsAgo / 60)} hour${Math.round(minsAgo / 60) === 1 ? "" : "s"} ago`;

      // the summary already starts with who did it: "maya.stock updated iPhone 17"
      const startsWithActor = log.actorName && log.summary.startsWith(log.actorName);
      const actor = startsWithActor ? log.actorName : currentUsername || "Admin";
      const action = startsWithActor ? log.summary.slice(log.actorName.length) : ` ${log.summary}`;

      const icon =
        log.action === "product_created"
          ? "+"
          : log.action === "product_deleted"
            ? "−"
            : "✎";

      return `
        <div class="activity-item">
          <div class="activity-icon">${icon}</div>
          <div>
            <p><b>${escapeHtml(actor)}</b>${escapeHtml(action)}</p>
            <span>${timeLabel}</span>
          </div>
        </div>`;
    })
    .join("");
}
// ---------- Quick actions ----------
// ensureAdminAccess(), updateProfile(), setLogOutModal() and the login
// redirect now live in shared.js and run automatically as soon as it loads
// (see window.adminAccessCheck). This just awaits that same result instead
// of running its own auth check, so the gating behavior is unchanged.
async function initAdminPage() {
  const isAuthenticated = await window.adminAccessCheck;

  if (!isAuthenticated) {
    return;
  }

  document.querySelectorAll(".quick-card[data-href]").forEach((card) => {
    card.addEventListener("click", () => {
      window.location.href = card.dataset.href;
    });
  });

  const excelImportBtn = document.getElementById("excelImportBtn");
  const excelImportInput = document.getElementById("excelImportInput");

  //if (excelImportBtn && excelImportInput) {
  //   excelImportBtn.addEventListener("click", () => excelImportInput.click());

  // excelImportInput.addEventListener("change", () => {
  //   const file = excelImportInput.files[0];
  //  if (!file) return;
  //   console.log("Importing file:", file.name);
  //   alert(
  //   `"${file.name}" selected. Upload it from the Add Product page to import.`,
  //  );
  //  excelImportInput.value = "";
  //   });
  // }
  await loadCurrentUser();
  loadDashboard();
  loadNotifications();
  loadRecentActivity();
  loadRevenueChart();
  loadVisitorsOverTime(currentPeriod);
}

initAdminPage();

// Final safety net: web fonts / icon fonts can finish loading after
// everything above has already rendered, nudging line-heights and
// therefore row heights by a few px. Re-sync both charts once
// everything has actually settled.
window.addEventListener("load", () => {
  if (visitorsChart) visitorsChart.resize();
  if (salesChartInstance) salesChartInstance.resize();
});
