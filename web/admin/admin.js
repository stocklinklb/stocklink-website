// Home. Loads the store's products and orders once, works everything out from
// them, and draws the page inside #home.
//
//   1. Loading        load()            fills `data`
//   2. Working out    restockList(), stockForOrders(), stockMoves() ...
//   3. Drawing        draw()            one function per part of the page
//   4. Doing          the row menu, adding stock, marking an order as sold
//
// API_BASE, ORDERS_API: config.js. escapeHtml, formatMoney, productThumb,
// variantOptionsLabel, fetchAllProducts, showToast: shared.js.

const LOW_STOCK_MAX = 5; // same number as the backend (routes/products.js)
const DAY = 24 * 60 * 60 * 1000;

const home = document.getElementById("home");
const rowMenu = document.getElementById("row-menu");
const homeModal = document.getElementById("home-modal");
const modalBox = homeModal.querySelector(".modal");

const data = {
  products: [], // archived ones left out
  pending: [], // orders waiting, oldest first
  pendingTotal: 0,
  sold: [], // sold orders of the last weeks
  logs: [], // the newest changes to products, by anyone
  logsSince: 0, // logs has every change made after this moment
  staff: [], // empty when this person can't manage staff
  orders: "ok", // "ok", "hidden" (no permission) or "failed"
};
const can = { editStock: false, editProduct: false, orders: false };
const view = { filter: "all", tab: "needs", first: true };

// ---------- 1. Loading ----------

// null when this person isn't allowed to see it (403): that part is left out.
async function getJson(url) {
  const response = await fetch(url, { credentials: "include" });
  if (response.status === 403) return null;
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

async function loadPermissions() {
  let me = JSON.parse(sessionStorage.getItem("staffMe") || "null"); // saved by sidebar.js
  if (!me) me = (await getJson(`${API_ROOT}/staff/me`))?.data;
  if (!me) return;

  const allowed = (name) => checkPermission(name, me.isOwner, me.permissions || {});
  can.editStock = allowed("canBulkEdit"); // stock is saved with PUT /products/bulk
  can.editProduct = allowed("canModifyProducts");
  can.orders = allowed("canManageOrders");
  canSeeCost = allowed("canViewBuyingPrice");

  const tier = JSON.parse(sessionStorage.getItem("subscriptionInfo") || "null")?.subscriptionTier;
  document.getElementById("home-add").hidden = !can.editProduct;
  document.getElementById("home-import").hidden =
    !allowed("canBulkImport") || Boolean(tier && !hasFeature(tier, "excelImport"));
}

// Sold orders come newest first by the day they were ORDERED, but this page
// needs the day they were SOLD. So it reads back 60 days, 500 orders at most.
async function loadSoldOrders() {
  const sold = [];
  for (let page = 1; page <= 5; page++) {
    const result = await getJson(`${ORDERS_API}?status=sold&limit=100&page=${page}`);
    if (!result) return null;
    sold.push(...result.orders);
    const oldest = result.orders.at(-1);
    if (page >= result.pagination.totalPages || Date.now() - new Date(oldest.startDate) > 60 * DAY) break;
  }
  return sold;
}

async function loadOrders() {
  try {
    const [pending, sold] = await Promise.all([
      getJson(`${ORDERS_API}?status=pending&limit=100`),
      loadSoldOrders(),
    ]);
    data.orders = pending && sold ? "ok" : "hidden";
    data.pending = (pending?.orders || []).sort((a, b) => new Date(a.startDate) - new Date(b.startDate));
    data.pendingTotal = pending?.pagination.total || 0;
    data.sold = sold || [];
  } catch (error) {
    console.error(error);
    data.orders = "failed";
    data.pending = [];
    data.sold = [];
  }
}

// One request per kind of change: a big import saves hundreds of logs, and in
// one shared list it would push everybody's other work out.
const LOG_ACTIONS = [
  "product_created", "product_updated", "bulk_edit", "product_deleted", "bulk_delete",
  "product_archived", "product_unarchived", "bulk_archive", "bulk_import",
];

async function loadLogs() {
  try {
    const answers = await Promise.all(
      // an import's logs are heavy (a line for every product), so fewer of them
      LOG_ACTIONS.map((action) => getJson(`${API_BASE}/activity-log?action=${action}&limit=${action === "bulk_import" ? 10 : 30}`)),
    );
    const lists = answers.filter(Boolean); // null: not allowed to see it
    data.logs = lists.flatMap((list) => list.data).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    data.logsSince = Math.max(0, ...lists.map((list) => (list.total > list.data.length ? new Date(list.data.at(-1).createdAt).getTime() : 0)));
    if (!lists.length) data.logsSince = Infinity;
  } catch (error) {
    console.error(error); // the list is then made of the sales only
    data.logs = [];
    data.logsSince = Infinity;
  }
}

// The people, and how much each one did today. Selling isn't in here: an order
// doesn't save who sold it yet.
async function loadStaff() {
  try {
    const staff = (await getJson(`${API_ROOT}/staff`))?.data || [];
    data.staff = staff.filter((person) => person.isActive);
  } catch (error) {
    console.error(error);
    data.staff = [];
  }
}

async function loadProducts() {
  const products = await fetchAllProducts();
  data.products = products.filter((product) => product.status !== "ARCHIVED");
}

async function load() {
  const freshness = document.getElementById("dashboardFreshness");
  try {
    await Promise.all([loadProducts(), loadOrders(), loadLogs(), loadStaff()]);
  } catch (error) {
    console.error(error);
    freshness.textContent = "";
    home.innerHTML = `
      <section class="needs-box box-note" role="alert">
        <b>Couldn't load your store</b>Check your internet, then try again. Your products and orders are safe.
        <br /><button type="button" class="home-btn" data-retry>Try again</button>
      </section>`;
    return;
  }

  const now = new Date();
  const day = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  freshness.textContent = `${day}. Updated ${clockTime(now)}`;
  draw();
}

// ---------- 2. Working out ----------

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const clockTime = (date) => new Date(date).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

// 0 = today, 1 = yesterday ... by the calendar, not by 24 hours
function daysAgo(date) {
  const midnight = (d) => new Date(new Date(d).toDateString());
  return Math.round((midnight(Date.now()) - midnight(date)) / DAY);
}
function dayLabel(date) {
  const ago = daysAgo(date);
  if (ago <= 0) return "today";
  if (ago === 1) return "yesterday";
  return ago < 14 ? `${ago} days ago` : new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

const unitsIn = (order) => order.items.reduce((sum, item) => sum + item.quantity, 0);
const sumOf = (list, valueOf) => list.reduce((sum, item) => sum + valueOf(item), 0);

// Every variant with its product: { id, stock, price, product, label }
function allVariants() {
  return data.products.flatMap((product) =>
    product.variants.map((variant) => ({
      ...variant,
      stock: variant.stock ?? 0,
      product,
      label: variantOptionsLabel(product, variant),
    })),
  );
}

// variantId -> units sold in the last 7 days
function soldThisWeek() {
  const sold = new Map();
  for (const order of data.sold) {
    if (daysAgo(order.completedAt) > 6) continue;
    for (const item of order.items) sold.set(item.variantId, (sold.get(item.variantId) || 0) + item.quantity);
  }
  return sold;
}

// What needs restocking, the most urgent first:
//   1. what a waiting order is short of
//   2. what sells the most
//   3. what has the least left
// `why` is the reason, shown on the row.
function restockList() {
  const sold = soldThisWeek();
  const wanted = new Map(); // variantId -> { units, buyers }
  for (const order of data.pending) {
    for (const item of order.items) {
      const want = wanted.get(item.variantId) || { units: 0, buyers: new Set() };
      want.units += item.quantity;
      want.buyers.add(order.buyerName);
      wanted.set(item.variantId, want);
    }
  }

  return allVariants()
    .map((variant) => {
      const want = wanted.get(variant.id);
      const isShort = Boolean(want) && want.units > variant.stock;
      const units = sold.get(variant.id) || 0;
      let why = "None sold this week";
      if (units) why = `${units.toLocaleString("en-US")} sold this week`;
      if (isShort) why = want.buyers.size === 1 ? `${[...want.buyers][0]} needs ${want.units}` : `${want.buyers.size} orders need ${want.units}`;
      if (data.orders !== "ok") why = ""; // orders can't be seen, so nothing is known
      return { ...variant, sold: units, isShort, missing: isShort ? want.units - variant.stock : 0, why };
    })
    .filter((variant) => variant.stock <= LOW_STOCK_MAX || variant.isShort)
    .sort((a, b) => b.isShort - a.isShort || b.sold - a.sold || a.stock - b.stock);
}

// Gives the stock to the waiting orders in turn, oldest first, so one item is
// never promised to two people. orderId -> the items it can't get:
//   { item, missing, claimedBy }   claimedBy: it is on the shelf, but for this buyer
function stockForOrders() {
  const stock = new Map(allVariants().map((variant) => [variant.id, variant.stock]));
  const left = new Map(stock);
  const claimed = new Map();
  const problems = new Map();

  for (const order of data.pending) {
    const missing = order.items
      .filter((item) => item.quantity > (left.get(item.variantId) ?? 0))
      .map((item) => ({
        item,
        missing: item.quantity - (left.get(item.variantId) ?? 0),
        claimedBy: item.quantity <= (stock.get(item.variantId) ?? 0) ? claimed.get(item.variantId) : null,
      }));
    problems.set(order.id, missing);
    if (missing.length) continue; // it has to wait anyway, so it holds nothing back

    for (const item of order.items) {
      left.set(item.variantId, left.get(item.variantId) - item.quantity);
      if (!claimed.has(item.variantId)) claimed.set(item.variantId, order.buyerName);
    }
  }
  return problems;
}

// Sales and stock changes in one list, newest first. amount is null when it
// isn't known: an Excel import only saves which products it touched.
function stockMoves() {
  const productIds = new Set(data.products.map((product) => product.id));

  const sales = data.sold.map((order) => ({
    at: order.completedAt,
    name: order.items[0]?.productName || order.orderNumber,
    more: order.items.length - 1,
    icon: "fa-cart-shopping",
    href: ordersPage(order),
    what: `Sold to ${order.buyerName}`,
    amount: -unitsIn(order),
  }));

  // Each kind: [icon, words]. The rest are changed counts, + or -.
  const LOG_KINDS = {
    bulk_import: ["fa-file-excel", "Excel import by"],
    product_created: ["fa-plus", "Added by"],
    product_deleted: ["fa-trash", "Deleted by"],
    bulk_delete: ["fa-trash", "Deleted by"],
  };
  const changes = data.logs.flatMap((log) => {
    const stockChanges = log.entries.flatMap((entry) => (entry.changes || []).filter((change) => change.field === "stock"));
    if (!LOG_KINDS[log.action] && !stockChanges.length) return []; // a price or a name: not about stock
    const first = log.entries.find((entry) => (entry.changes || []).some((change) => change.field === "stock")) || log.entries[0];
    if (!first) return [];
    const touched = stockChanges.length ? log.entries.filter((entry) => (entry.changes || []).some((change) => change.field === "stock")) : log.entries;
    const amount = stockChanges.length ? sumOf(stockChanges, (change) => change.to - change.from) : null;
    const [icon, words] = LOG_KINDS[log.action] || [amount < 0 ? "fa-minus" : "fa-plus", "Stock changed by"];
    const isOne = touched.length === 1 && productIds.has(first.productId);
    return [{
      at: log.createdAt,
      name: first.productName || "A product",
      more: touched.length - 1,
      icon,
      href: isOne ? productHref(first.productId) : "/admin/analytics.html", // several products, or a deleted one
      what: `${words} ${log.actorName || "you"}`,
      amount,
    }];
  });

  return [...sales, ...changes].sort((a, b) => new Date(b.at) - new Date(a.at));
}

// What each person did today, whoever was busy last on top. Nothing is said
// when it isn't sure: a missing line is better than a wrong one.
function staffList() {
  const midnight = new Date().setHours(0, 0, 0, 0);
  const knowsToday = data.logsSince <= midnight;

  return data.staff
    .map((person) => {
      const logs = data.logs.filter((log) => log.staffAccountId === person.id); // newest first
      const today = logs.filter((log) => new Date(log.createdAt) >= midnight);
      const products = new Set(today.flatMap((log) => log.entries.map((entry) => entry.productId ?? entry.productName)));
      const last = logs[0]?.createdAt;

      let did = "";
      if (products.size) did = `Changed ${knowsToday ? "" : "at least "}${plural(products.size, "product")} today`;
      else if (knowsToday) did = "No changes today";
      return { ...person, last, did };
    })
    .sort((a, b) => new Date(b.last || 0) - new Date(a.last || 0));
}

// ---------- 3. Drawing ----------

// A small line of the last days. It bends halfway between two days, so it never
// goes above or below the real values.
function sparkHtml(name, values) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const points = values.map((value, i) => [
    (i / (values.length - 1)) * 100,
    high === low ? 18 : 32 - ((value - low) / (high - low)) * 28,
  ]);
  const line = points
    .map(([x, y], i) => {
      if (i === 0) return `M${x} ${y}`;
      const [lastX, lastY] = points[i - 1];
      const middle = (lastX + x) / 2;
      return `C${middle} ${lastY} ${middle} ${y} ${x} ${y}`;
    })
    .join("");

  return `
    <div class="spark" aria-hidden="true"><svg viewBox="0 0 100 48" preserveAspectRatio="none">
      <defs><linearGradient id="fade-${name}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="var(--chart-revenue)" stop-opacity=".2" /><stop offset="1" stop-color="var(--chart-revenue)" stop-opacity="0" />
      </linearGradient></defs>
      <path d="${line}L100 48L0 48Z" fill="url(#fade-${name})" /><path class="line" d="${line}" />
    </svg></div>`;
}

function numberHtml({ name, label, value, hint, values, isText }) {
  return `
    <div class="number">
      <span class="number-label">${label}</span>
      <span class="number-value${isText ? " is-text" : ""}">${escapeHtml(value)}</span>
      <span class="number-hint">${escapeHtml(hint)}</span>
      ${values?.some(Boolean) ? sparkHtml(name, values) : ""}
    </div>`;
}

function numbersHtml() {
  const parts = [];

  if (data.orders === "ok") {
    const soldOn = (ago) => data.sold.filter((order) => daysAgo(order.completedAt) === ago);
    const week = [6, 5, 4, 3, 2, 1, 0].map(soldOn);
    const today = soldOn(0);
    const revenue = (orders) => sumOf(orders, (order) => order.total);

    // against yesterday at the same time of the day, or a morning always looks bad
    const now = clockTime(Date.now());
    const difference = revenue(today) - revenue(soldOn(1).filter((order) => clockTime(order.completedAt) <= now));
    let hint = "Same as yesterday so far";
    if (difference) hint = `${formatMoney(Math.abs(difference))} ${difference > 0 ? "ahead of" : "behind"} yesterday`;
    if (!today.length) hint = "No sales yet today";
    parts.push({ name: "sales", label: "Sales today", value: formatMoney(revenue(today)), hint, values: week.map(revenue) });

    if (canSeeCost) {
      // profit is null when an item has no buying price (backend, routes/orders.js)
      const profit = (orders) => sumOf(orders, (order) => order.profit ?? 0);
      const unknown = today.filter((order) => order.profit === null).length;
      const isUnknown = unknown > 0 && unknown === today.length;
      parts.push({
        name: "profit",
        label: "Profit today",
        value: isUnknown ? "Not known" : formatMoney(profit(today)),
        isText: isUnknown,
        hint: unknown ? `Leaves out ${plural(unknown, "order")} with no buying price` : today.length ? `From ${plural(today.length, "order")}` : "No sales yet today",
        values: week.map(profit),
      });
    }
  }

  // No line here: past stock counts aren't saved anywhere yet.
  const units = sumOf(allVariants(), (variant) => variant.stock);
  parts.push({ name: "stock", label: "Items in stock", value: units.toLocaleString("en-US"), hint: `In ${plural(data.products.length, "product")}` });

  return `<section class="numbers${view.first ? " is-new" : ""}" aria-label="Today">${parts.map(numberHtml).join("")}</section>`;
}

const dotsHtml = (label) => `
  <button type="button" class="dots" data-menu aria-expanded="false" aria-label="${escapeHtml(label)}"><i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i></button>`;
const fullName = (variant) => [variant.product.name, variant.label].filter(Boolean).join(", "); // for screen readers
const ROWS_SHOWN = 4; // Home only shows the top of a list, the rest is on its own page
const FILTERS = { all: "Needs restocking", out: "Sold out", low: "Low stock" };

function needRowHtml(variant) {
  const mark = variant.stock > LOW_STOCK_MAX ? `${variant.missing} short` : variant.stock > 0 ? `${variant.stock} left` : "Sold out";
  const does = can.editStock ? "Add stock" : "Open product";
  return `
    <li class="row" data-key="v${variant.id}">
      ${productThumb(variant.product.productImages?.[0]?.url)}
      <span class="row-text">
        <button type="button" class="row-open" data-open title="${escapeHtml(variant.product.name)}" aria-label="${escapeHtml(`${fullName(variant)}. ${does}`)}"><bdi>${escapeHtml(variant.product.name)}</bdi></button>
        <span class="row-sub"><bdi>${escapeHtml(variant.label)}</bdi></span>
      </span>
      <span class="why${variant.isShort ? " is-urgent" : ""}">${escapeHtml(variant.why)}</span>
      <span class="mark ${variant.stock > 0 ? "low" : "out"}">${mark}</span>
      ${dotsHtml(`Options for ${fullName(variant)}`)}
    </li>`;
}

// Nothing to restock: the card shows what sells best instead of staying empty.
function bestSellersHtml() {
  const sold = soldThisWeek();
  const best = allVariants().filter((variant) => sold.has(variant.id)).sort((a, b) => sold.get(b.id) - sold.get(a.id)).slice(0, ROWS_SHOWN);
  if (!best.length) {
    return `<section class="needs-box"><div class="box-head"><h2>Needs restocking</h2></div><p class="box-note"><b>Everything is in stock</b>Products show up here when ${LOW_STOCK_MAX} or fewer are left.</p></section>`;
  }
  return `
    <section class="needs-box">
      <div class="box-head"><h2>Selling best this week</h2></div>
      <ul class="rows">${best.map((variant) => `
        <li class="row" data-key="v${variant.id}">
          ${productThumb(variant.product.productImages?.[0]?.url)}
          <span class="row-text"><button type="button" class="row-open" data-open><bdi>${escapeHtml(variant.product.name)}</bdi></button><span class="row-sub">${escapeHtml(variant.label)}</span></span>
          <span class="why">${plural(sold.get(variant.id), "sold", "sold")}</span><span class="mark">${variant.stock.toLocaleString("en-US")} left</span>
          ${dotsHtml(`Options for ${fullName(variant)}`)}
        </li>`).join("")}</ul>
    </section>`;
}

function needsHtml() {
  const all = restockList();
  if (!all.length) return bestSellersHtml();

  const list = all.filter((variant) => view.filter === "all" || (view.filter === "out") === variant.stock <= 0);
  const rows = list.slice(0, ROWS_SHOWN);
  return `
    <section class="needs-box">
      <div class="box-head"><h2>${FILTERS[view.filter]}<span>${list.length.toLocaleString("en-US")}</span></h2>${dotsHtml("What to show")}</div>
      ${rows.length ? `<ul class="rows">${rows.map(needRowHtml).join("")}</ul>` : `<p class="box-note">Nothing here right now.</p>`}
      ${list.length > ROWS_SHOWN ? `<a class="show-more" href="/admin/products.html?filter=restock">See all in Products</a>` : ""}
    </section>`;
}

function orderRowHtml(order, problems) {
  const [first] = order.items;
  const more = order.items.length - 1;
  const short = sumOf(problems.filter((problem) => !problem.claimedBy), (problem) => problem.missing);
  let state = escapeHtml(dayLabel(order.startDate));
  if (problems.length) state = `<span class="is-urgent">${short ? `${short} short` : "Another order is first"}</span>`;

  return `
    <li class="row" data-key="o${order.id}">
      <span class="row-text">
        <button type="button" class="row-open" data-open aria-label="${escapeHtml(`Order of ${order.buyerName}, ${formatMoney(order.total)}`)}"><bdi>${escapeHtml(order.buyerName)}</bdi></button>
        <span class="row-sub">${first.quantity > 1 ? `${first.quantity} × ` : ""}<bdi>${escapeHtml(first.productName)}</bdi>${more ? ` + ${more} more` : ""}</span>
      </span>
      <span class="row-end"><b>${formatMoney(order.total)}</b><span class="row-sub">${state}</span></span>
      ${dotsHtml(`Options for the order of ${order.buyerName}`)}
    </li>`;
}

function ordersHtml() {
  if (data.orders === "hidden") return "";
  const head = (count) => `<div class="box-head"><h2>Orders waiting${count ? `<span>${count.toLocaleString("en-US")}</span>` : ""}</h2><a class="box-link" href="/admin/order.html">View orders</a></div>`;

  if (data.orders === "failed") {
    return `<section class="orders-box">${head(0)}<div class="box-note" role="alert"><b>Couldn't load your orders</b>The rest of this page still works.<br /><button type="button" class="home-btn" data-retry-orders>Try again</button></div></section>`;
  }
  if (!data.pending.length) {
    return `<section class="orders-box">${head(0)}<p class="box-note"><b>No orders waiting</b>New orders show up here.</p></section>`;
  }

  const problems = stockForOrders();
  const rows = data.pending.slice(0, ROWS_SHOWN);
  // the total of all of them is only known when every page is loaded
  const total = data.pending.length === data.pendingTotal ? `<div class="box-total"><span>Total waiting</span><b>${formatMoney(sumOf(data.pending, (order) => order.total))}</b></div>` : "";
  return `
    <section class="orders-box">
      ${head(data.pendingTotal)}
      <ul class="rows">${rows.map((order) => orderRowHtml(order, problems.get(order.id))).join("")}</ul>
      ${total}
    </section>`;
}

function movesHtml() {
  const moves = stockMoves().slice(0, ROWS_SHOWN);
  if (!moves.length) return "";
  return `
    <section class="plain">
      <div class="box-head"><h2>Stock changes</h2>${data.logs.length ? `<a class="box-link" href="/admin/analytics.html">View activity</a>` : ""}</div>
      <ul class="rows">${moves.map((move) => `
        <li class="row">
          <span class="round-icon${move.amount > 0 ? " is-in" : ""}"><i class="fa-solid ${move.icon}" aria-hidden="true"></i></span>
          <span class="row-text"><a class="row-open" href="${move.href}" title="${escapeHtml(move.name)}"><bdi>${escapeHtml(move.name)}${move.more > 0 ? ` + ${move.more.toLocaleString("en-US")} more` : ""}</bdi></a><span class="row-sub">${escapeHtml(move.what)}</span></span>
          <span class="row-end"><b${move.amount > 0 ? ' class="is-in"' : ""}>${move.amount === null ? "" : `${move.amount > 0 ? "+" : "−"}${Math.abs(move.amount).toLocaleString("en-US")}`}</b><span class="row-sub">${daysAgo(move.at) === 0 ? clockTime(move.at) : dayLabel(move.at)}</span></span>
        </li>`).join("")}</ul>
    </section>`;
}

// Bars, because the question here is "where is most of my stock?"
function categoriesHtml() {
  const categories = new Map(); // name -> { products, units }
  for (const product of data.products) {
    const name = product.categoryName || "No category";
    const category = categories.get(name) || { products: 0, units: 0 };
    category.products += 1;
    category.units += sumOf(product.variants, (variant) => variant.stock ?? 0);
    categories.set(name, category);
  }
  const all = sumOf([...categories.values()], (category) => category.units);
  const isNone = ([name]) => name === "No category"; // always last: it's a job to do, not a category
  const biggest = [...categories].sort((a, b) => isNone(a) - isNone(b) || b[1].units - a[1].units);
  const rows = biggest.length > ROWS_SHOWN && isNone(biggest.at(-1)) ? [...biggest.slice(0, ROWS_SHOWN - 1), biggest.at(-1)] : biggest.slice(0, ROWS_SHOWN);

  return `
    <section class="plain categories">
      <div class="box-head"><h2>Stock by category</h2><a class="box-link" href="/admin/products.html">View products</a></div>
      <ul class="rows">${rows.map(([name, { products, units }]) => `
        <li class="row">
          <a class="row-open" href="/admin/products.html?category=${name === "No category" ? "" : encodeURIComponent(name)}"><bdi>${escapeHtml(name)}</bdi></a>
          <span class="row-sub">${plural(products, "product")}</span>
          <b>${units.toLocaleString("en-US")}</b>
          <span class="bar${name === "No category" ? " is-none" : ""}" aria-hidden="true"><span style="width: ${all ? (units / all) * 100 : 0}%"></span></span>
        </li>`).join("")}</ul>
    </section>`;
}

function staffHtml() {
  const staff = staffList();
  if (!staff.length) return "";
  return `
    <section class="plain staff-list">
      <div class="box-head"><h2>Staff</h2><a class="box-link" href="/admin/staff.html">Manage staff</a></div>
      <ul class="rows">${staff.map((person) => `
        <li class="row">
          <span class="round-icon" aria-hidden="true">${escapeHtml([...person.username][0].toUpperCase())}</span>
          <span class="row-text"><a class="row-open" href="/admin/staff.html"><bdi>${escapeHtml(person.username)}</bdi></a><span class="row-sub">${person.did}</span></span>
          <span class="row-end"><span class="row-sub">${person.last ? (daysAgo(person.last) === 0 ? clockTime(person.last) : dayLabel(person.last)) : ""}</span></span>
        </li>`).join("")}</ul>
    </section>`;
}

const DRAW_PRODUCT = `<svg viewBox="0 0 320 150" aria-hidden="true"><rect class="draw-sheet" x="40" y="26" width="240" height="98" rx="14"/><rect class="draw-soft" x="56" y="42" width="54" height="66" rx="10"/><rect class="draw-bar" x="126" y="46" width="96" height="10" rx="5"/><rect class="draw-bar" x="126" y="64" width="64" height="8" rx="4"/><rect class="draw-soft" x="126" y="86" width="62" height="22" rx="11"/><rect class="draw-blue" x="138" y="94" width="38" height="6" rx="3"/></svg>`;
const DRAW_SHEET = `<svg viewBox="0 0 320 150" aria-hidden="true"><rect class="draw-sheet" x="40" y="20" width="240" height="110" rx="14"/><path class="draw-soft" d="M40 34a14 14 0 0 1 14-14h212a14 14 0 0 1 14 14v13H40z"/><path class="draw-line" d="M40 47h240M40 75h240M40 103h240M138 20v110M212 20v110"/>${[57, 85, 112].map((y) => `<rect class="draw-bar" x="56" y="${y}" width="60" height="8" rx="4"/><rect class="draw-bar" x="152" y="${y}" width="32" height="8" rx="4"/><rect class="draw-bar" x="226" y="${y}" width="24" height="8" rx="4"/>`).join("")}</svg>`;

function firstStepsHtml() {
  if (!can.editProduct) return `<p class="box-note"><b>No products yet</b>They show up here once they are added.</p>`;
  const canImport = !document.getElementById("home-import").hidden;
  return `
    <section class="first-steps">
      <div>${DRAW_PRODUCT}<h2>Add your first product</h2><p>Name, price, stock and photos.</p><a class="home-btn primary" href="/admin/add-product.html">Add Product</a></div>
      ${canImport ? `<div>${DRAW_SHEET}<h2>Or bring your whole list</h2><p>From an Excel file.</p><a class="home-btn" href="/admin/excel-import.html">Excel Import</a></div>` : ""}
    </section>`;
}

// Draws the page. After the first time, what changed place slides there and
// what is new fades in, so you can see what happened.
function draw() {
  if (view.first) drawPage();
  else animateChange(drawPage, "[data-key], .staff-list, .plain-pair");
}

const MOVE = { duration: 260, easing: "cubic-bezier(0.16, 1, 0.3, 1)" };

// Remembers where everything is, makes the change, then plays each thing from
// its old place to its new one.
function animateChange(change, selector) {
  const nameOf = (element) => element.dataset.key || element.className;
  const visible = () => [...home.querySelectorAll(selector)].filter((element) => element.offsetParent);
  const topOf = (element) => element.getBoundingClientRect().top + window.scrollY;

  const before = new Map(visible().map((element) => [nameOf(element), topOf(element)]));
  change();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const after = visible();
  after.forEach((element) => element.getAnimations().forEach((animation) => animation.cancel()));
  // measure all of them first: a moving list would move the rows inside it
  const moves = after.map((element) => [element, before.get(nameOf(element)), topOf(element)]);
  for (const [element, from, to] of moves) {
    if (from === undefined) element.animate({ opacity: [0, 1] }, MOVE);
    else if (Math.abs(from - to) > 1) element.animate({ transform: [`translateY(${from - to}px)`, "none"] }, MOVE);
  }
}

function drawPage() {
  if (!data.products.length) {
    home.innerHTML = firstStepsHtml();
    return;
  }

  const orders = ordersHtml();
  const side = orders + staffHtml();
  const short = data.pending.length ? [...stockForOrders().values()].filter((problems) => problems.length).length : 0;
  const tab = (name, label) => `<button type="button" data-tab="${name}" aria-pressed="${view.tab === name}">${label}</button>`;
  const tabs = orders ? `<div class="work-tabs" role="group" aria-label="Show">${tab("needs", "Restock")}${tab("orders", `Orders${short ? `<em class="is-urgent">${short} short</em>` : ""}`)}</div>` : "";

  home.innerHTML = `
    ${numbersHtml()}
    <div class="work" data-tab="${orders ? view.tab : "needs"}">${tabs}${needsHtml()}${side && `<div class="side">${side}</div>`}</div>
    <div class="plain-pair">${movesHtml()}${categoriesHtml()}</div>`;
  view.first = false;
}

// Draws again and puts the keyboard back where it was.
function drawAndFocus(selector) {
  draw();
  home.querySelector(selector)?.focus({ preventScroll: true });
}

// ---------- 4. Doing: clicks and the dots' menu ----------

const variantOf = (key) => allVariants().find((variant) => `v${variant.id}` === key);
const orderOf = (key) => data.pending.find((order) => `o${order.id}` === key);
const productHref = (id) => `/admin/add-product.html?id=${id}`;
const ordersPage = (order) => `/admin/order.html?search=${encodeURIComponent(order.orderNumber)}`;
const productPage = (variant) => { window.location.href = productHref(variant.product.id); };
const orderPage = (order) => { window.location.href = ordersPage(order); };
const firstShort = (order) => stockForOrders().get(order.id)?.find((problem) => !problem.claimedBy);

// A click on a row does the most common thing, without the menu.
function openRow(key) {
  if (key[0] === "v") {
    const variant = variantOf(key);
    return can.editStock ? openStockWindow(variant) : productPage(variant);
  }
  const order = orderOf(key);
  const short = firstShort(order);
  if (short && can.editStock && variantOf(`v${short.item.variantId}`)) return openStockWindow(variantOf(`v${short.item.variantId}`), { order });
  if (short) return orderPage(order);
  openOrderWindow(order);
}

home.addEventListener("click", (e) => {
  const hit = (selector) => e.target.closest(selector);
  const key = hit("[data-key]")?.dataset.key;

  if (hit("[data-retry]")) { load(); return; }
  if (hit("[data-retry-orders]")) { loadOrders().then(draw); return; }
  if (hit("[data-open]")) { openRow(key); return; }
  if (hit("[data-menu]")) { toggleMenu(hit("[data-menu]"), key); return; }
  if (hit(".work-tabs button")) {
    showTab(hit(".work-tabs button").dataset.tab);
    return;
  }
});

// Phones: restocking or orders. Nothing is drawn again, or the white
// part couldn't slide (admin.css).
function showTab(name) {
  if (view.tab === name) return;
  view.tab = name;
  const work = home.querySelector(".work");
  work.querySelectorAll(".work-tabs button").forEach((button) => button.setAttribute("aria-pressed", button.dataset.tab === name));
  animateChange(() => {
    work.dataset.tab = name;
    work.classList.add("is-switched");
  }, ".staff-list, .plain-pair");
}

// Each option: [icon, text, what it does]
function menuOptions(key) {
  if (!key) {
    const show = (filter) => () => { view.filter = filter; drawAndFocus(".needs-box .dots"); };
    return [["fa-list", "Everything", show("all")], ["fa-circle-xmark", "Only sold out", show("out")], ["fa-circle-exclamation", "Only low", show("low")]];
  }
  if (key[0] === "v") {
    const variant = variantOf(key);
    const stock = can.editStock
      ? [["fa-plus", "Add received stock", () => openStockWindow(variant)], ["fa-pen", "Set exact count", () => openStockWindow(variant, { exact: true })]]
      : [];
    return [...stock, ["fa-box-open", "Open product", () => productPage(variant)]];
  }
  const order = orderOf(key);
  const short = firstShort(order);
  return [
    short && can.editStock ? ["fa-plus", "Add the missing stock", () => openRow(key)] : !short && ["fa-check", "Mark as sold", () => openOrderWindow(order)],
    ["fa-receipt", "Open order", () => orderPage(order)],
  ].filter(Boolean);
}

let menuButton = null;
let openMenuOptions = [];
let menuWasOpen = null; // the button whose menu this very press is closing

function toggleMenu(button, key) {
  if (menuWasOpen === button) return; // the browser has just closed it
  const order = key?.[0] === "o" && orderOf(key);
  openMenuOptions = menuOptions(key);
  menuButton = button;
  rowMenu.innerHTML = `
    ${order ? `<p>${escapeHtml(sourceLabel(order.source))}, ${escapeHtml(dayLabel(order.startDate))}. ${plural(unitsIn(order), "item")}.</p>` : ""}
    ${openMenuOptions.map(([icon, text], i) => `<button type="button" data-option="${i}"><i class="fa-solid ${icon}" aria-hidden="true"></i>${text}</button>`).join("")}`;
  rowMenu.showPopover();

  const place = button.getBoundingClientRect();
  const fitsBelow = place.bottom + 6 + rowMenu.offsetHeight < window.innerHeight - 8;
  rowMenu.style.left = `${Math.max(8, place.right - rowMenu.offsetWidth)}px`;
  rowMenu.style.top = `${fitsBelow ? place.bottom + 6 : Math.max(8, place.top - rowMenu.offsetHeight - 6)}px`;
  rowMenu.style.transformOrigin = fitsBelow ? "top right" : "bottom right"; // it grows out of the dots
  button.setAttribute("aria-expanded", "true");
  rowMenu.querySelector("button").focus({ preventScroll: true });
}

const sourceLabel = (source) => (source ? source.charAt(0).toUpperCase() + source.slice(1).replace(/[_-]/g, " ") : "Order");

document.addEventListener("pointerdown", (e) => {
  const button = e.target.closest("[data-menu]");
  menuWasOpen = button && button === menuButton && rowMenu.matches(":popover-open") ? button : null;
}, true);
rowMenu.addEventListener("toggle", (e) => {
  if (e.newState === "closed") menuButton?.setAttribute("aria-expanded", "false");
});
rowMenu.addEventListener("click", (e) => {
  const option = e.target.closest("[data-option]");
  if (!option) return;
  rowMenu.hidePopover();
  openMenuOptions[option.dataset.option][2]();
});
rowMenu.addEventListener("keydown", (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const options = [...rowMenu.querySelectorAll("button")];
  options[(options.indexOf(document.activeElement) + step + options.length) % options.length].focus();
});
window.addEventListener("scroll", () => rowMenu.matches(":popover-open") && rowMenu.hidePopover(), { passive: true });

// ---------- 4. Doing: the window ----------

let windowKey = null; // the row it was opened from, to go back to

function openWindow(title, under, body, key) {
  windowKey = key;
  modalBox.innerHTML = `
    <div class="window-head">
      <div><h2 id="home-modal-title"><bdi>${escapeHtml(title)}</bdi></h2><p>${escapeHtml(under)}</p></div>
      <button type="button" class="dots" data-close aria-label="Close"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
    </div>
    ${body}`;
  homeModal.classList.add("active");
}
function closeWindow() {
  homeModal.classList.remove("active");
  home.querySelector(`[data-key="${windowKey}"] .row-open`)?.focus({ preventScroll: true });
}
homeModal.addEventListener("click", (e) => {
  if (e.target === homeModal || e.target.closest("[data-close]")) closeWindow();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && homeModal.classList.contains("active")) closeWindow();
});

// exact: type the new count instead of what came in.
// order: opened to fill what this order is missing.
function openStockWindow(variant, { exact = false, order = null } = {}) {
  const problem = order && firstShort(order);
  openWindow(variant.product.name, variant.label, `
    <form class="window-body" novalidate>
      ${problem ? `<p class="window-note is-urgent">The order of ${escapeHtml(order.buyerName)} needs ${problem.missing.toLocaleString("en-US")} more.</p>` : ""}
      <div class="window-label"><label for="stock-input">${exact ? "New count" : "Units received"}</label>
        <button type="button" class="window-link" data-switch>${exact ? "Add received instead" : "Set exact count"}</button></div>
      <div class="window-line"><input id="stock-input" type="number" min="${exact ? 0 : 1}" step="1" inputmode="numeric" value="${exact ? variant.stock : ""}" /><button class="home-btn primary">${exact ? "Save" : "Add"}</button></div>
      <p class="window-error" role="alert"></p>
      <p class="window-note" id="stock-total">${variant.stock.toLocaleString("en-US")} in stock now</p>
    </form>`, order ? `o${order.id}` : `v${variant.id}`);

  const form = modalBox.querySelector("form");
  const input = form.querySelector("input");
  const error = form.querySelector(".window-error");
  const button = form.querySelector(".home-btn");
  input.focus();
  input.select();

  form.querySelector("[data-switch]").addEventListener("click", () => openStockWindow(variant, { exact: !exact, order }));
  input.addEventListener("input", () => {
    error.textContent = "";
    button.textContent = exact ? "Save" : "Add";
    delete form.dataset.sure;
    const typed = Math.trunc(Number(input.value)) || 0;
    form.querySelector("#stock-total").textContent =
      !exact && typed > 0 ? `New total: ${(variant.stock + typed).toLocaleString("en-US")}` : `${variant.stock.toLocaleString("en-US")} in stock now`;
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const typed = Number(input.value);
    if (input.value === "" || !Number.isInteger(typed) || typed < (exact ? 0 : 1)) {
      error.textContent = `Enter a whole number, ${exact ? 0 : 1} or more.`;
      input.focus();
      return;
    }
    // A slip of the finger: 1000 instead of 10. Ask once.
    const total = exact ? typed : variant.stock + typed;
    const isStrange = Math.abs(total - variant.stock) > 50 && (total > 10 * Math.max(variant.stock, 5) || total < variant.stock / 10);
    if (isStrange && !form.dataset.sure) {
      form.dataset.sure = "yes";
      error.textContent = `Stock would go from ${variant.stock.toLocaleString("en-US")} to ${total.toLocaleString("en-US")}. Is that right?`;
      button.textContent = "Yes, save it";
      return;
    }

    button.disabled = true;
    try {
      const { from, to } = await saveStock(variant, exact ? { set: typed } : { add: typed });
      closeWindow();
      draw();
      showUndo(`Stock updated: ${from.toLocaleString("en-US")} to ${to.toLocaleString("en-US")}`, () => saveStock(variant, { add: from - to }));
      refreshLogs();

      const next = order && firstShort(order); // the order may miss another product
      const nextVariant = next && variantOf(`v${next.item.variantId}`);
      if (nextVariant && nextVariant.id !== variant.id) openStockWindow(nextVariant, { order });
      else home.querySelector(`[data-key="${windowKey}"] .row-open`)?.focus({ preventScroll: true });
    } catch (problem) {
      button.disabled = false;
      error.textContent = problem.message;
    }
  });
}

// The server only takes the final count, so the newest one is read right before
// saving: a sale made since this page was opened isn't lost.
async function saveStock(variant, { set, add }) {
  const fresh = await getJson(`${API_BASE}/${variant.product.id}`).catch(() => null);
  const current = fresh?.variants.find((v) => v.id === variant.id);
  if (!current) throw new Error("Could not reach your store. Please try again.");

  const from = current.stock ?? 0;
  const to = set ?? from + add;
  if (to < 0) throw new Error("Some of that stock is already sold.");

  await send(`${API_BASE}/bulk`, { variantUpdate: [{ variantId: variant.id, price: current.price, stock: to }] });

  const saved = data.products.find((product) => product.id === variant.product.id)?.variants.find((v) => v.id === variant.id);
  if (saved) Object.assign(saved, { stock: to, price: current.price });
  return { from, to };
}

async function send(url, body) {
  let response;
  try {
    response = await fetch(url, {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
  } catch {
    throw new Error("Could not reach the server. Check your internet.");
  }
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(answer.message || answer.error || "Something went wrong. Please try again.");
  return answer;
}

const itemOptions = (item) =>
  typeof item.variantOptions === "string" ? item.variantOptions : Object.values(item.variantOptions || {}).filter(Boolean).join(" • ");

// What the server just did to the stock, so the products aren't all loaded again.
function takeOutOfStock(order) {
  data.pending = data.pending.filter((other) => other.id !== order.id);
  data.pendingTotal -= 1;
  for (const product of data.products) {
    for (const variant of product.variants) {
      const item = order.items.find((item) => item.variantId === variant.id);
      if (item) variant.stock -= item.quantity;
    }
  }
}

// Selling can't be undone on the server, so this window is where it's checked.
function openOrderWindow(order) {
  const held = stockForOrders().get(order.id)?.find((problem) => problem.claimedBy);
  openWindow(order.buyerName, `${formatMoney(order.total)}, ${order.orderNumber}`, `
    <div class="window-body">
      <ul class="window-items">${order.items.map((item) => `<li>${item.quantity} × ${escapeHtml(item.productName)}<span>${escapeHtml(itemOptions(item))}</span></li>`).join("")}</ul>
      ${held ? `<p class="window-note is-urgent">${escapeHtml(held.claimedBy)} ordered this first and will be short.</p>` : ""}
      <p class="window-note">Selling it takes ${plural(unitsIn(order), "item")} out of stock. This can't be undone.</p>
      <p class="window-error" role="alert"></p>
      <button type="button" class="home-btn primary" data-sell>Mark as sold</button>
    </div>`, `o${order.id}`);

  const button = modalBox.querySelector("[data-sell]");
  button.focus();
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await send(`${ORDERS_API}/${order.id}/sold`);
    } catch (problem) {
      button.disabled = false;
      modalBox.querySelector(".window-error").textContent = problem.message;
      return;
    }
    closeWindow();
    showToast(`The order of ${order.buyerName} is marked as sold`, "success");
    takeOutOfStock(order);
    draw();
    await loadOrders(); // today's sales and profit
    draw();
  });
}

// ---------- after a change ----------

async function refreshLogs() {
  await loadLogs();
  draw();
}

// showToast() (shared.js) has no button, so this one is made here. 10 seconds.
function showUndo(message, undo) {
  const container = document.getElementById("toast-container");
  container.querySelector(".toast")?.remove();
  const toast = document.createElement("div");
  toast.className = "toast success";
  toast.innerHTML = `<span>${escapeHtml(message)}</span><button type="button" class="toast-undo">Undo</button>`;
  container.append(toast);
  const timer = setTimeout(() => toast.remove(), 10000);

  toast.querySelector("button").addEventListener("click", async () => {
    clearTimeout(timer);
    toast.remove();
    try {
      await undo();
      showToast("Undone", "success");
      draw();
      refreshLogs();
    } catch (problem) {
      showToast(problem.message, "error");
    }
  });
}

// ---------- start ----------

const onboardingGuide = document.getElementById("onboarding-guide");
document.getElementById("guide-close").addEventListener("click", () => onboardingGuide.classList.remove("active"));
if (new URLSearchParams(window.location.search).get("from") === "onboarding") onboardingGuide.classList.add("active");

// The buying price permission can arrive late in a new tab (sidebar.js).
document.addEventListener("cost-permission-changed", () => data.products.length && draw());

// The login check runs in shared.js. A page that isn't allowed stops here.
async function initHome() {
  if (!(await window.adminAccessCheck)) return;
  loadNotifications();
  await loadPermissions().catch(console.error);
  load();
}
initHome();
