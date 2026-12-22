const API = API_BASE;
const totalVisitors = document.getElementById("total-visitors");
const topProducts = document.getElementById("top-products");
const topSearchedQuery = document.getElementById("top-searched-query");
const zeroSearchResult = document.getElementById("zero-search-result");
const avgSessionTime = document.getElementById("avg-session-time");
const activityLogList = document.getElementById("activityLogList");
const activityLogPager = document.getElementById("activity-log-pager");
const filteredList = document.getElementById("filters-list");
let allActivityLogs = [];
const highDemandOutOfStock = document.getElementById(
  "high-demand-out-of-stock",
);
const activityIcons = {
  product_created: "fa-solid fa-plus",
  product_deleted: "fa-solid fa-minus",
  product_updated: "fa-solid fa-pen",
  bulk_edit: "fa-solid fa-pen-to-square",
  bulk_import: "fa-solid fa-file-import",
  bulk_delete: "fa-solid fa-trash-can",
  bulk_archive: "fa-solid fa-box-archive",
  product_archived: "fa-solid fa-box-archive",
  product_unarchived: "fa-solid fa-box-open",
};
const activityEmpty = document.getElementById("activity-log-empty");
const activityEmptyTitle = document.getElementById("activity-log-empty-title");
const activityEmptyText = document.getElementById("activity-log-empty-text");
const limitList = document.getElementById("limit-list");
let currentLimit = 20;

limitList.addEventListener("change", () => {
  currentLimit = Number(limitList.value);
  loadActivityLogs(1);
});
function getPageList(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  const pages = [1];
  if (current > 3) pages.push("...");

  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let i = start; i <= end; i++) pages.push(i);

  if (current < total - 2) pages.push("...");
  pages.push(total);

  return pages;
}
const activityLogSummary = document.getElementById("activity-log-summary");

function renderActivityLogSummary(page, limit, total, shown) {
  if (total === 0) {
    activityLogSummary.innerHTML = `Showing <strong>0</strong> of <strong>0</strong>`;
    return;
  }
  const start = (page - 1) * limit + 1;
  const end = start + shown - 1;
  activityLogSummary.innerHTML = `Showing <strong>${start}–${end}</strong> of <strong>${total}</strong>`;
}
function formatTimeAgo(createdAt) {
  const elapsed = Date.now() - new Date(createdAt).getTime();

  const minute = 1000 * 60;
  const hour = minute * 60;
  const day = hour * 24;
  const week = day * 7;
  const month = day * 30;
  const year = day * 365;

  if (elapsed < minute) {
    return `${Math.floor(elapsed / 1000)}s ago`;
  }

  if (elapsed < hour) {
    return `${Math.floor(elapsed / minute)}m ago`;
  }

  if (elapsed < day) {
    return `${Math.floor(elapsed / hour)}h ago`;
  }

  if (elapsed < week) {
    return `${Math.floor(elapsed / day)}d ago`;
  }

  if (elapsed < month) {
    return `${Math.floor(elapsed / week)}w ago`;
  }

  if (elapsed < year) {
    return `${Math.floor(elapsed / month)}mo ago`;
  }

  return `${Math.floor(elapsed / year)}y ago`;
}

function checkIcons(action) {
  return activityIcons[action] || "fa-solid fa-clock-rotate-left"; // an action added later must not break the list
}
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

let currentChartType = "line";
let lastVisitorsData = [];
let currentPeriod = "day";
let requestId = 0;
let summaryRequestId = 0; // same race-guard pattern as loadVisitorsOverTime, applied to loadAnalytics()
const visitorsChartCanvas = document.getElementById("visitors-chart");
let visitorsChart = null; // keep a reference so we can destroy/redraw later
let currentPage = 1;
let currentActionFilter = "all";
// Render pager function
function renderPager(page, totalPages) {
  activityLogPager.textContent = "";

  const prevBtn = document.createElement("button");
  prevBtn.textContent = "prev";
  prevBtn.disabled = page <= 1;
  prevBtn.addEventListener("click", () => loadActivityLogs(page - 1));
  activityLogPager.appendChild(prevBtn);

  const pages = getPageList(page, totalPages);

  pages.forEach((p) => {
    if (p === "...") {
      const dots = document.createElement("span");
      dots.textContent = "...";
      dots.classList.add("dots");
      activityLogPager.appendChild(dots);
    } else {
      const pageBtn = document.createElement("button");
      pageBtn.textContent = p;
      pageBtn.classList.toggle("active", p === page);
      pageBtn.addEventListener("click", () => loadActivityLogs(p));
      activityLogPager.appendChild(pageBtn);
    }
  });

  const nextBtn = document.createElement("button");
  nextBtn.textContent = "next";
  nextBtn.disabled = page >= totalPages;
  nextBtn.addEventListener("click", () => loadActivityLogs(page + 1));
  activityLogPager.appendChild(nextBtn);
}
async function loadVisitorsOverTime(period = currentPeriod) {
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
  setActivePeriodButton(currentPeriod);
}

filteredList.addEventListener("change", () => {
  currentActionFilter = filteredList.value;
  loadActivityLogs(1);
});
let currentUsername = "admin";
function renderLogsTable(logs) {
  activityLogList.innerHTML = "";
  logs.forEach((log) => {
    console.log(log);
    const arrow = document.createElement("i");
    arrow.classList.add("fa-solid", "fa-chevron-down", "activity-log-arrow");
    const row = document.createElement("div");
    row.classList = "activity-log-row";
    const icon = document.createElement("div");
    icon.classList = "activity-log-icon";
    const content = document.createElement("div");
    content.classList = "activity-log-content";
    const summary = document.createElement("div");
    summary.classList = "activity-log-summary";
    const time = document.createElement("div");
    time.classList = "activity-log-time";
    const details = document.createElement("div");
    details.classList.add("activity-log-details");

    const restOfSummary = log.summary.slice(log.actorName.length);
    summary.innerHTML = `<strong>${escapeHtml(log.actorName)}</strong>${escapeHtml(restOfSummary)}`;
    time.textContent = formatTimeAgo(log.createdAt);

    const iconElement = document.createElement("i");
    iconElement.classList.add(...checkIcons(log.action).split(" "));
    icon.appendChild(iconElement);

    const lines = [];
    log.entries.forEach((entry) => {
      entry.changes?.forEach((change) => {
        lines.push({ entry, change });
      });
    });

    if (lines.length === 0) {
      details.textContent = "";
    } else {
      row.classList.add("has-details");
      row.addEventListener("click", () => {
        details.classList.toggle("open");
        arrow.classList.toggle("open");
      });

      lines.forEach((line) => {
        const detailLine = document.createElement("div");
        const fieldLabel =
          line.change.field.charAt(0).toUpperCase() +
          line.change.field.slice(1);

        if (line.change.from === undefined) {
          detailLine.innerHTML = `${escapeHtml(line.entry.productName)} - <strong>${escapeHtml(fieldLabel)} ${escapeHtml(line.change.to)}</strong>`;
        } else {
          detailLine.innerHTML = `${escapeHtml(line.entry.productName)} - <strong>${escapeHtml(fieldLabel)} edited from ${escapeHtml(line.change.from)} to ${escapeHtml(line.change.to)}</strong>`;
        }

        details.append(detailLine);
      });

      time.append(arrow);
    }

    console.log(lines);
    content.appendChild(summary);
    content.appendChild(time);

    row.appendChild(icon);
    row.appendChild(content);

    activityLogList.appendChild(row);
    activityLogList.appendChild(details);
  });
}
// Swaps the log list / count / pager for an empty-state message.
// Uses style.display (not `hidden`) because .activity-log-pager sets
// display: flex in the stylesheet, which beats the hidden attribute.
function toggleActivityEmptyState(isEmpty) {
  [activityLogList, activityLogSummary, activityLogPager].forEach((el) => {
    el.style.display = isEmpty ? "none" : "";
  });
  activityEmpty.hidden = !isEmpty;
  if (!isEmpty) return;

  // A filter with no matches is a different situation from a store that
  // has never logged anything, so the message differs.
  if (currentActionFilter !== "all") {
    activityEmptyTitle.textContent = "No matching activity";
    activityEmptyText.textContent =
      "Nothing found for this filter. Try a different one.";
  } else {
    activityEmptyTitle.textContent = "No activity yet";
    activityEmptyText.textContent =
      "Changes to your products, like edits, imports and deletes, will show up here.";
  }
}

async function loadActivityLogs(page = 1) {
  currentPage = page;

  try {
    const params = new URLSearchParams();
    params.set("page", page);
    params.set("limit", currentLimit);
    if (currentActionFilter !== "all") {
      params.set("action", currentActionFilter);
    }
    const url = `${API}/activity-log?${params.toString()}`;
    const response = await fetch(`${url}`, {
      credentials: "include",
    });

    if (!response.ok) throw new Error("Failed to fetch activity logs");
    const result = await response.json();
    allActivityLogs = result.data;
    const isEmpty = allActivityLogs.length === 0;
    toggleActivityEmptyState(isEmpty);
    renderLogsTable(allActivityLogs); // also clears the placeholder row
    if (!isEmpty) renderPager(result.page, result.totalPages);
  } catch (error) {
    console.error(error);
  }
}
// Keeps the period toggle's .active styling in sync with whatever period
// is actually driving the chart right now - called both after a manual
// period switch and once on initial load, so the default ("day") shows
// as selected before the user has clicked anything.
function setActivePeriodButton(period) {
  document.querySelectorAll(".period-toggle button").forEach((button) => {
    button.classList.toggle("active", button.dataset.period === period);
  });
}
const visitorsEmptyState = document.querySelector(".visitors-empty-state");
function toggleChartType() {
  currentChartType = currentChartType === "line" ? "bar" : "line";
  renderVisitorsChart(lastVisitorsData);

  const button = document.getElementById("chart-type-toggle");
  button.textContent =
    currentChartType === "line" ? "Switch to Bar" : "Switch to Line";
}

function renderVisitorsChart(data) {
  if (data.length === 0) {
    visitorsChart = null;
    visitorsChartCanvas.style.display = "none";
    visitorsEmptyState.hidden = false;
  }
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
  }

  // Look and colors come from chart-theme.js (shared with the dashboard).
  // "count" format keeps whole numbers - can't have 2.5 visitors.
  visitorsChart = StockCharts.create(visitorsChartCanvas, {
    type: currentChartType,
    labels,
    series: [{ key: "visitors", label: "Visitors", data: counts }],
    format: "count",
  });
}

function formatTime(seconds) {
  if (!seconds || Number.isNaN(seconds)) return "0s";

  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);

  if (minutes === 0) {
    return `${secs}s`;
  }

  return `${minutes}m ${secs}s`;
}

// Renders a list of pre-formatted line strings as real DOM elements
// instead of textContent + "\n" (which silently collapses to one run-on
// line unless the container has white-space: pre-line in CSS). Each row
// gets its own element so it can be styled/targeted individually later.
function renderLines(container, lines) {
  container.innerHTML = "";

  if (lines.length === 0) {
    const empty = document.createElement("p");
    empty.className = "analytics-empty-line";
    empty.textContent = storeHasNoWebsite ? NO_WEBSITE_EMPTY_LINE : "No data yet";
    container.appendChild(empty);
    return;
  }

  lines.forEach((line) => {
    const row = document.createElement("p");
    row.className = "analytics-line";
    row.textContent = line;
    container.appendChild(row);
  });
}

// Ranked list for the insight cells: name, count, and a bar showing each
// count against the biggest one in the list.
//   items: [{ name, count, image?, badge? }], unit: "view" (shown as "views" for 0 or 2+)
function renderRankedList(container, items, unit, { images = false } = {}) {
  if (items.length === 0) {
    renderLines(container, []);
    return;
  }

  const highest = Math.max(...items.map((item) => item.count), 1);

  container.innerHTML = items
    .map(
      (item) => `
        <div class="rank-row">
          ${images ? productThumb(item.image) : ""}
          <div class="rank-body">
            <div class="rank-text">
              <span class="rank-name">${escapeHtml(item.name)}</span>
              ${item.badge ? `<span class="rank-badge">${escapeHtml(item.badge)}</span>` : ""}
              <span class="rank-count"><strong>${item.count.toLocaleString("en-US")}</strong> ${item.count === 1 ? unit : pluralOf(unit)}</span>
            </div>
            <div class="rank-bar"><span style="width: ${(item.count / highest) * 100}%"></span></div>
          </div>
        </div>`,
    )
    .join("");
}

const pluralOf = (unit) => (unit.endsWith("ch") ? `${unit}es` : `${unit}s`);

async function loadAnalytics() {
  const thisRequest = ++summaryRequestId;

  try {
    const response = await fetch(`${ANALYTICS_API}/summary`, {
      credentials: "include",
    });
    const analytics = await response.json();

    if (thisRequest !== summaryRequestId) return;

    if (!response.ok) {
      const message = analytics.message || "Analytics Loading Failed";
      showToast(message, "error");
      return;
    }

    console.log(analytics);

    totalVisitors.textContent = analytics.totalVisitors.toLocaleString("en-US");

    const asViewed = (product) => ({
      name: product.name,
      count: product.viewCount,
      image: product.image,
    });
    const asSearched = (search) => ({ name: search.query, count: search._count.query });

    renderRankedList(topProducts, analytics.topProductWithDetails.map(asViewed), "view", { images: true });
    renderRankedList(topSearchedQuery, analytics.topSearchQuery.map(asSearched), "search");
    renderRankedList(zeroSearchResult, analytics.zeroResultSearches.map(asSearched), "search");

    // High-demand-but-out-of-stock: products with real view traffic where
    // every variant currently has 0 stock. Expects the backend to expose
    // this as analytics.outOfStockHighView (array of {name, viewCount}),
    // e.g. products with viewCount > 0 joined against variants where
    // stock <= 0 for all variants of that product. If that field doesn't
    // exist on the response yet, this just renders the empty state.
    if (highDemandOutOfStock) {
      const demand = (analytics.outOfStockHighView || []).map((product) => ({
        ...asViewed(product),
        badge: "Sold out",
      }));
      renderRankedList(highDemandOutOfStock, demand, "view", { images: true });
    }

    avgSessionTime.textContent = ` ${formatTime(analytics.averageSessionTime)} `;

    // The no-website check may have finished first: keep its dashes.
    if (storeHasNoWebsite) applyNoWebsiteEmptyStates();

    // Only seed the chart from the summary endpoint on first load, when
    // nothing has set a period yet. If the user has already picked a
    // period via loadVisitorsOverTime (chart toggle / period selector),
    // currentPeriod no longer matches this endpoint's implicit default -
    // re-rendering here would silently revert the chart out from under
    // whatever period they selected, while currentPeriod itself stayed
    // unchanged, leaving the label/button out of sync with what's drawn.
    if (!visitorsChart) {
      lastVisitorsData = analytics.visitorsOverTime;
      renderVisitorsChart(lastVisitorsData);
      setActivePeriodButton(currentPeriod);
    }
  } catch (error) {
    const message = await getErrorMessage(
      response,
      "Could not Load Analtyitcs",
    );
    showToast("Could not load analytics", "error");
    return;
  }
}

// No website yet: say so at the top, since every number on this page comes
// from the store's website. A missing `hasWebsite` (older backend) shows nothing.
//
// Dismissing the card (×) hides it for NO_WEBSITE_HIDE_DAYS, per store, in
// this browser only; meanwhile a one-line "No website yet? Contact us" link
// stays under the title, so a mistaken click never loses the contact.
const NO_WEBSITE_HIDE_DAYS = 30;

// Without a website there's nothing to measure, so the page says so instead
// of showing 0s and "No data yet" (which read as "nobody came").
let storeHasNoWebsite = false;
const NO_WEBSITE_EMPTY_LINE = "Shows up once your website is live";

function applyNoWebsiteEmptyStates() {
  totalVisitors.textContent = "—";
  avgSessionTime.textContent = "—";

  const chartEmptyTitle = visitorsEmptyState?.querySelector("h3");
  const chartEmptyText = visitorsEmptyState?.querySelector("p");
  if (chartEmptyTitle) chartEmptyTitle.textContent = "No website yet";
  if (chartEmptyText) chartEmptyText.textContent = "Visitors show up here once your website is live.";

  document.querySelectorAll(".analytics-empty-line").forEach((line) => {
    line.textContent = NO_WEBSITE_EMPTY_LINE;
  });
}
const noWebsiteDismissKey = (storeId) => `noWebsiteNoticeDismissed:${storeId}`;

function readNoWebsiteDismissedAt(storeId) {
  try {
    const value = Number(localStorage.getItem(noWebsiteDismissKey(storeId)));
    return Number.isFinite(value) ? value : 0;
  } catch (e) {
    return 0; // storage blocked (private mode etc.): treat as never dismissed
  }
}

async function showNoWebsiteNotice() {
  const notice = document.getElementById("no-website-notice");
  const link = document.getElementById("no-website-link");
  if (!notice || !link) return;
  try {
    const response = await fetch(`${API_ROOT}/auth/me`, { credentials: "include" });
    if (!response.ok) return;
    const store = await response.json();

    if (store.hasWebsite !== false) {
      notice.hidden = true;
      link.hidden = true;
      return;
    }

    storeHasNoWebsite = true;
    applyNoWebsiteEmptyStates();

    const dismissedAt = readNoWebsiteDismissedAt(store.id);
    const stillDismissed =
      dismissedAt > 0 && Date.now() - dismissedAt < NO_WEBSITE_HIDE_DAYS * 24 * 60 * 60 * 1000;

    notice.hidden = stillDismissed;
    link.hidden = !stillDismissed;

    // onclick (not addEventListener) so calling this function again replaces
    // the handler instead of stacking a second one.
    const closeButton = document.getElementById("no-website-close");
    if (!closeButton) return;
    closeButton.onclick = async () => {
      closeButton.onclick = null; // one dismiss per click, even if clicked fast
      try {
        localStorage.setItem(noWebsiteDismissKey(store.id), String(Date.now()));
      } catch (e) {
        // Can't remember it: the card comes back on the next visit, which is fine.
      }
      // The link grows in while the card closes, so the page moves once.
      await blowAwayLikeSand(notice, link);
      notice.hidden = true;
      link.hidden = false;
    };
  } catch (error) {
    // The notice is extra information; the page works without it.
  }
}

// Wears the element away from left to right while small grains blow off it
// to the right, then closes the space it took (growing `reveal`, if given,
// into place at the same time). Resolves when it's done.
// With "reduce motion" turned on it just fades.
async function blowAwayLikeSand(element, reveal = null) {
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!element.animate || reduceMotion) {
    if (element.animate) {
      await element.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150 }).finished;
    }
    return;
  }

  const rect = element.getBoundingClientRect();
  const sweepMs = 650;

  // 1. Grains: a cloud of dots over the card. Each one leaves when the
  //    wear-away line reaches it, drifting right and a little up.
  const css = getComputedStyle(document.documentElement);
  const colors = ["--accent", "--ink-faint", "--border-strong", "--accent-soft"]
    .map((name) => css.getPropertyValue(name).trim())
    .filter(Boolean);
  const grainCount = Math.min(160, Math.round((rect.width * rect.height) / 380));

  for (let i = 0; i < grainCount; i++) {
    const x = Math.random() * rect.width;
    const y = Math.random() * rect.height;
    const size = 1.5 + Math.random() * 2.5;
    const grain = document.createElement("span");
    grain.className = "sand-grain";
    grain.style.left = `${rect.left + x}px`;
    grain.style.top = `${rect.top + y}px`;
    grain.style.width = `${size}px`;
    grain.style.height = `${size}px`;
    grain.style.background = colors[i % colors.length] || "#94a3b8";
    document.body.appendChild(grain);

    const drift = 50 + Math.random() * 130;
    const lift = -10 - Math.random() * 45;
    grain
      .animate(
        [
          { opacity: 0, transform: "translate(0, 0)" },
          { opacity: 0.9, transform: "translate(4px, -1px)", offset: 0.15 },
          { opacity: 0, transform: `translate(${drift}px, ${lift}px) scale(0.4)` },
        ],
        {
          duration: 550 + Math.random() * 450,
          delay: (x / rect.width) * sweepMs * 0.85,
          easing: "cubic-bezier(.2,.6,.4,1)",
          fill: "both",
        },
      )
      .finished.then(() => grain.remove(), () => grain.remove());
  }

  // 2. The card itself wears away from left to right and drifts with them.
  element.classList.add("is-blowing");
  await element
    .animate(
      [
        { "--sand-sweep": "-20%", filter: "blur(0)", transform: "none" },
        { "--sand-sweep": "100%", filter: "blur(2px)", transform: "translateX(14px)" },
      ],
      { duration: sweepMs, easing: "ease-in" },
    )
    .finished.catch(() => {});

  // 3. Close the gap it leaves (its height plus the page's spacing), so the
  //    content below slides up instead of jumping. If there's an element to
  //    reveal in its place, it grows in at the same time, with the same
  //    timing, so the page makes one smooth move instead of up-then-down.
  const closeTiming = { duration: 320, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" };
  const gap = parseFloat(getComputedStyle(element.parentElement).rowGap) || 0;
  const styles = getComputedStyle(element);
  const closing = element
    .animate(
      [
        {
          height: `${rect.height}px`,
          paddingTop: styles.paddingTop,
          paddingBottom: styles.paddingBottom,
          marginBottom: "0px",
          opacity: 0,
        },
        { height: "0px", paddingTop: "0px", paddingBottom: "0px", marginBottom: `${-gap}px`, opacity: 0, borderWidth: "0px" },
      ],
      closeTiming,
    )
    .finished.catch(() => {});

  let growing = Promise.resolve();
  if (reveal) {
    reveal.hidden = false;
    const revealHeight = reveal.getBoundingClientRect().height;
    const revealGap = parseFloat(getComputedStyle(reveal.parentElement).rowGap) || 0;
    reveal.style.overflow = "hidden";
    const grow = reveal.animate(
      [
        { height: "0px", marginTop: `${-revealGap}px`, opacity: 0 },
        { height: `${revealHeight}px`, marginTop: "0px", opacity: 0, offset: 0.5 },
        { height: `${revealHeight}px`, marginTop: "0px", opacity: 1 },
      ],
      closeTiming,
    );
    growing = grow.finished
      .catch(() => {})
      .then(() => {
        grow.cancel();
        reveal.style.overflow = "";
      });
  }

  await Promise.all([closing, growing]);

  // The caller hides the element next; clear the animation styles so it
  // looks normal if it's ever shown again. Grains still in the air finish
  // their flight and remove themselves.
  element.classList.remove("is-blowing");
  element.getAnimations().forEach((animation) => animation.cancel());
}

loadAnalytics();
loadActivityLogs();
showNoWebsiteNotice();
