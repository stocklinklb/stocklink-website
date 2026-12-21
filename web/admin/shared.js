// Shared behaviour included on every admin page before the page-specific
// script: mobile navigation (hamburger + off-canvas sidebar), the logout
// confirmation modal, and the login/profile check that gates access to
// every admin page.
//
// API_ROOT / API_BASE now come from config.js, which must be included
// on the page BEFORE this file:
//   <script src="config.js"></script>
//   <script src="shared.js"></script>

// ---------- Mobile sidebar ----------
const me = JSON.parse(sessionStorage.getItem("staffMe") || "null");
// Can be wrong in a new tab, where staffMe isn't saved yet: renderSideBar()
// (sidebar.js) sets it again once /staff/me answers.
let canSeeCost = !!me && checkPermission("canViewBuyingPrice", me.isOwner, me.permissions || {});
const themeToggle = document.getElementById("themeToggle");
const markAllRead = document.getElementById("notif-mark-all-read");
const notificationsButton = document.getElementById("notif-bell-btn");
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("theme", theme);
}
// Get show toast error messages
async function getErrorMessage(response, fallback) {
  let message = fallback;
  try {
    const data = await response.json();
    if (data.message) message = data.message;
  } catch (err) { }

  return message;
}

function checkPermission(name, isOwner, permissions) {
  if (isOwner) {
    return true;
  }
  return permissions[name] === true;
}
const TIERS_FEATURES = {
  FLOW: ["home", "orders", "products", "addProducts", "settings"],
  PRIME: [
    "home",
    "orders",
    "analytics",
    "products",
    "addProducts",
    "excelImport",
    "missingInfos",
    "staff",
    "settings",
  ],
  ELITE: [
    "home",
    "orders",
    "analytics",
    "products",
    "addProducts",
    "excelImport",
    "missingInfos",
    "staff",
    "settings",
  ],
};

function hasFeature(tier, feature) {
  if (!feature) return true;
  return TIERS_FEATURES[tier]?.includes(feature) ?? false;
}

const savedTheme = localStorage.getItem("theme");

applyTheme(savedTheme || "light");

themeToggle?.addEventListener("click", () => {
  const currentTheme = document.documentElement.dataset.theme || "light";

  const newTheme = currentTheme === "dark" ? "light" : "dark";

  applyTheme(newTheme);
});
(function () {
  const toggle = document.getElementById("menu-toggle");
  const sidebar = document.querySelector("aside");
  const overlay = document.getElementById("sidebar-overlay");

  if (!toggle || !sidebar || !overlay) return;

  function openSidebar() {
    sidebar.classList.add("open");
    overlay.classList.add("active");
    document.body.classList.add("no-scroll");
    toggle.setAttribute("aria-expanded", "true");
  }

  function closeSidebar() {
    sidebar.classList.remove("open");
    overlay.classList.remove("active");
    document.body.classList.remove("no-scroll");
    toggle.setAttribute("aria-expanded", "false");
  }

  toggle.addEventListener("click", () => {
    if (sidebar.classList.contains("open")) {
      closeSidebar();
    } else {
      openSidebar();
    }
  });

  overlay.addEventListener("click", closeSidebar);

  sidebar.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", closeSidebar);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeSidebar();
  });
})();

// ----------- Notifications ------------------

async function loadNotifications() {
  let notifications = [];
  try {
    const response = await fetch(`${API_ROOT}/notifications`, {
      credentials: "include",
    });
    if (!response.ok) throw new Error("Failed to fetch notifications");
    const result = await response.json();
    notifications = result.data;
    renderNotifications(notifications);
    //console.log(notifications);
  } catch (error) {
    console.error("Failed to load notifications", error);
  }
}

notificationsButton.addEventListener("click", () => {
  const notificationsDropDown = document.querySelector(".notif-dropdown");
  notificationsDropDown.classList.toggle("active");
});
const notificationsList = document.getElementById("notif-list");
const notificationsBadge = document.getElementById("notif-badge");
const notifEmpty = document.getElementById("notif-empty");

function formatNotificationBody(notification) {
  const { title, content } = notification;
  switch (content?.type) {
    case "subscription-deadline":
      return title;
    case "low-stock":
    case "out-of-stock":
      return `${title}: ${content.productName} (${content.stock} left)`;
    default:
      return `${title}: ${content?.productName ?? ""} (${content?.stock ?? "?"} left)`;
  }
}

function sortNotifications(notifications) {
  return [...notifications].sort((a, b) => {
    const aPriority =
      !a.isRead && a.content?.type === "subscription-deadline" ? 0 : 1;
    const bPriority =
      !b.isRead && b.content?.type === "subscription-deadline" ? 0 : 1;
    return aPriority - bPriority;
  });
}

function renderNotifications(notifications) {
  const sorted = sortNotifications(notifications);
  const unreadCount = sorted.filter((n) => !n.isRead).length;
  notificationsBadge.textContent = unreadCount;
  notificationsBadge.hidden = unreadCount === 0;

  if (sorted.length === 0) {
    notificationsList.innerHTML = "";
    notificationsList.hidden = true;
    notifEmpty.hidden = false;
    return;
  }

  notifEmpty.hidden = true;
  notificationsList.hidden = false;

  notificationsList.innerHTML = sorted
    .map((notification) => {
      const isDeadline = notification.content?.type === "subscription-deadline";
      const deadlineClass = isDeadline ? " subscription-deadline" : "";
      return `
    <div class = "notif-item ${notification.isRead ? "" : "unread"}${deadlineClass}" data-id="${escapeHtml(notification.id)}">
     <p class = "notif-item-title">${escapeHtml(formatNotificationBody(notification))}</p>
      <span class = "notif-item-time">${timeAgo(notification.createdAt)}</span>
    </div>
    `;
    })
    .join("");
}
function timeAgo(dateString) {
  const minsAgo = Math.max(
    1,
    Math.round((Date.now() - new Date(dateString)) / 60000),
  );

  if (minsAgo < 60) {
    return `${minsAgo} minute${minsAgo === 1 ? "" : "s"} ago`;
  }

  const hoursAgo = Math.floor(minsAgo / 60);
  return `${hoursAgo} hour${hoursAgo === 1 ? "" : "s"} ago`;
}
notificationsList.addEventListener("click", async (e) => {
  const item = e.target.closest(".notif-item");
  if (!item) return;
  if (!item.classList.contains("unread")) return;
  const itemId = item.dataset.id;
  try {
    const response = await fetch(`${API_ROOT}/notifications/${itemId}/read`, {
      method: "PUT",
      credentials: "include",
    });
    if (!response.ok)
      throw new Error("Failed to mark the notification as read");
    loadNotifications();
  } catch (error) {
    console.error("Failed to mark notification as read:", error);
    showToast("Failed to mark notification as read", "error");
  }
});
markAllRead.addEventListener("click", async () => {
  try {
    const response = await fetch(`${API_ROOT}/notifications/read-all`, {
      method: "PUT",
      credentials: "include",
    });
    if (!response.ok) throw new Error("Failed to mark all as read");
    showToast("All notifications marked as read", "success");
    loadNotifications();
  } catch (error) {
    console.error("Failed to mark all notifications as read:", error);
    showToast("Failed to mark all notifications as read", "error");
  }
});
document.addEventListener("click", (e) => {
  const notificationsDropDown = document.querySelector(".notif-dropdown");

  const clickedInsideDropdown = notificationsDropDown.contains(e.target);
  const clickedBell = notificationsButton.contains(e.target);

  if (!clickedInsideDropdown && !clickedBell) {
    notificationsDropDown.classList.remove("active");
  }
});
// ---------- Logout ----------
async function logout() {
  try {
    const response = await fetch(`${API_ROOT}/auth/logout`, {
      method: "POST",
      credentials: "include",
    });

    if (response.ok) {
      sessionStorage.removeItem("staffMe");
      sessionStorage.removeItem("subscriptionInfo");
      sessionStorage.removeItem("sidebarHTML");
      window.location.replace("/admin/login.html");
    }
  } catch (error) {
    console.error("Logout error:", error);
  }
}

function setLogOutModal() {
  const logoutButton = document.querySelector(".logout-btn");
  const modal = document.getElementById("logoutModal");
  const cancelButton = document.querySelector(".cancel-logout");
  const confirmButton = document.querySelector(".confirm-logout");

  if (!logoutButton || !modal || !cancelButton || !confirmButton) {
    return;
  }

  logoutButton.addEventListener("click", () => {
    modal.classList.add("active");
  });

  cancelButton.addEventListener("click", () => {
    modal.classList.remove("active");
  });

  confirmButton.addEventListener("click", () => {
    logout();
  });

  modal.addEventListener("click", (event) => {
    if (event.target === modal) {
      modal.classList.remove("active");
    }
  });
}

// ---------- Auth / profile ----------
// Moved here from admin.js: identical logic is needed on every admin page
// (products.html and add-product.html have the exact same sidebar/profile
// markup and logout button, but previously had no auth check at all).
function updateProfile(user) {
  const name = user.name || "User";
  const role = user.role || "Admin";

  const profileName = document.querySelector(".profile-info h4");
  const profileRole = document.querySelector(".profile-info span");
  const headerName = document.querySelector(".header-admin-name");
  const greetings = document.getElementById("greeting");

  if (profileName) {
    profileName.textContent = name;
  }

  if (profileRole) {
    profileRole.textContent = role;
  }

  if (headerName) {
    headerName.textContent = name;
  }

  if (greetings) {
    greetings.textContent = `Hello, ${name}`;
  }
}

// Same idea as the store logo below: paint instantly from the
// last-known name/role cached in localStorage so the sidebar doesn't
// blank out and refill on every page navigation while /auth/me is in
// flight, then re-cache whatever the real check returns.
function paintCachedProfile() {
  try {
    const cached = JSON.parse(localStorage.getItem("adminProfile"));
    if (cached) {
      updateProfile(cached);
      if (cached.subscriptionStatus === "EXPIRED") showExpiredBanner();
    }
  } catch (error) {
    // Corrupt/old cache value - ignore, real fetch will fix it.
  }
}

function cacheProfile(user) {
  try {
    localStorage.setItem(
      "adminProfile",
      JSON.stringify({
        name: user.name,
        role: user.role,
        subscriptionStatus: user.subscriptionStatus,
      }),
    );
  } catch (error) {
    // Storage unavailable (private browsing, quota, etc.) - not fatal,
    // just means no instant-paint next time.
  }
}
// The inline script at the top of each admin page's <body> already adds this
// banner from the cached profile before the first paint (otherwise the sidebar
// paints at the top and then jumps down). Keep its markup in sync with this one.
let expiredBannerShown = false;

function showExpiredBanner() {
  if (expiredBannerShown) return;
  expiredBannerShown = true;

  if (!document.getElementById("subscription-banner")) {
    const banner = document.createElement("div");
    banner.id = "subscription-banner";
    banner.innerHTML = `
  <span class="banner-icon"><i class="fa-solid fa-triangle-exclamation"></i></span>
  <span class="banner-text">Your subscription has ended. You can still view your data, but adding or editing anything is disabled until you renew.</span>
  <a href="settings.html"><i class="fa-solid fa-arrow-rotate-right"></i> Renew now</a>
`;
    document.body.prepend(banner);
  }
  document.body.classList.add("subscription-expired");

  updateBannerHeightVar();
  window.addEventListener("resize", updateBannerHeightVar);
}

function updateBannerHeightVar() {
  const banner = document.getElementById("subscription-banner");
  if (!banner) return;
  document.documentElement.style.setProperty(
    "--banner-height",
    `${banner.offsetHeight}px`,
  );
}

function hideExpiredBanner() {
  expiredBannerShown = false;
  document.getElementById("subscription-banner")?.remove();
  document.body.classList.remove("subscription-expired");
  window.removeEventListener("resize", updateBannerHeightVar);
  document.documentElement.style.removeProperty("--banner-height");
}
paintCachedProfile();

async function ensureAdminAccess(retries = 2) {
  const authUrl = `${API_ROOT}/auth/me`;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(authUrl, {
        credentials: "include",
      });

      if (response.ok) {
        const user = await response.json();
        updateProfile(user);
        cacheProfile(user);

        if (user.subscriptionStatus === "EXPIRED") {
          showExpiredBanner();
        } else {
          hideExpiredBanner();
        }

        return true;
      }

      const errorText = await response.text();
      console.warn("Admin auth check failed:", response.status, errorText);
    } catch (error) {
      console.warn("Admin auth check error:", error.message);
    }

    if (attempt < retries) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  if (window.location.pathname.endsWith("login.html")) {
    return false;
  }

  window.location.replace("login.html");
  return false;
}

// ---------- Store logo ----------
// The sidebar profile-box avatar (".sidebar-profile img") is present on
// every admin page, but only settings.html has a form to change it. To
// keep it in sync everywhere:
//   1. Paint instantly from the last-known logo cached in localStorage,
//      so other pages don't flash the hardcoded placeholder while the
//      network request below is in flight.
//   2. Fetch the current value from the settings API in the background
//      and re-apply/re-cache it, so it's still correct on a fresh
//      browser (empty cache) or after the logo changed in another tab.
function resolveLogoUrl(logo) {
  return logo.startsWith("http") ? logo : API_ROOT + logo;
}

// Exposed on window so settings.js can call this directly after a
// successful upload, instead of duplicating the "write it everywhere"
// logic.
// The inline profile script in each page paints the avatar before the first
// paint and marks it with data-logo-src. Skip images already showing that
// logo: re-setting src (even to the same URL) makes the avatar blink.
function setSidebarAvatar(url) {
  document.querySelectorAll(".sidebar-profile img").forEach((img) => {
    if (img.dataset.logoSrc === url) return;
    img.dataset.logoSrc = url;
    img.src = url;
  });
}

// Keep a small copy of the logo as a data URL, so the inline profile script
// can draw it without any network round trip (the host makes the browser
// re-check images on every page, which left the avatar empty for a frame).
// Fails quietly for big files or hosts without CORS; the URL still works.
async function cacheLogoData(url) {
  try {
    const cached = JSON.parse(localStorage.getItem("storeLogoData") || "null");
    if (cached && cached.src === url) return;
    const response = await fetch(url);
    if (!response.ok) return;
    const blob = await response.blob();
    if (blob.size > 150 * 1024) return;
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    localStorage.setItem("storeLogoData", JSON.stringify({ src: url, data }));
  } catch (error) {
    // Not fatal: the avatar just loads from its URL as before.
  }
}

function applyStoreLogo(logo) {
  const resolvedUrl = resolveLogoUrl(logo);

  setSidebarAvatar(resolvedUrl);

  const preview = document.querySelector("#logo-preview-image");
  if (preview) preview.src = resolvedUrl;

  localStorage.setItem("storeLogo", resolvedUrl);
  cacheLogoData(resolvedUrl);
}
window.applyStoreLogo = applyStoreLogo;

async function loadStoreLogo() {
  const cached = localStorage.getItem("storeLogo");
  if (cached) {
    setSidebarAvatar(cached);
    const preview = document.querySelector("#logo-preview-image");
    if (preview) preview.src = cached;
  }

  try {
    const response = await fetch(`${API_ROOT}/settings`, {
      credentials: "include",
    });

    if (!response.ok) return;

    const store = await response.json();
    if (store.logo) {
      applyStoreLogo(store.logo);
    } else {
      // No logo uploaded (or it was removed): show the StockLink icon, and cache
      // the icon itself so the next page paints it instantly instead of
      // starting with an empty avatar. The HTML starts with no src, so pages
      // whose store has a logo never flash this icon.
      localStorage.setItem("storeLogo", "/admin/favicon.png");
      cacheLogoData("/admin/favicon.png");
      setSidebarAvatar("/admin/favicon.png");
      const preview = document.querySelector("#logo-preview-image");
      if (preview) preview.src = "/admin/favicon.png";
    }
  } catch (error) {
    console.warn("Could not load store logo:", error.message);
  }
}

// Toast
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// "$1,290" or "$1,290.50". Pass { cents: true } to always show the cents,
// where amounts line up in a column (orders, invoices).
function formatMoney(value, { cents = false } = {}) {
  const amount = Number(value) || 0;
  const digits = cents || !Number.isInteger(amount) ? 2 : 0;
  return `$${amount.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

// "Orange • 256GB • New": what makes this variant different from the others.
// Options are saved by category field id ({ "321": "Orange" }), so the
// product's fields give the order. Shows the first three, plus any later one
// that isn't the same on every variant of the product.
function variantOptionsLabel(product, variant) {
  if (typeof variant.options === "string") return variant.options;
  const options = variant.options || {};

  const fieldIds = (product.fields || []).map((field) => String(field.id));
  const keys = Object.keys(options).sort((a, b) => {
    const [x, y] = [fieldIds.indexOf(a), fieldIds.indexOf(b)];
    return (x < 0 ? Infinity : x) - (y < 0 ? Infinity : y) || 0;
  });

  const filled = keys.filter((key) => options[key]);
  const varies = (key) =>
    (product.variants || []).some((other) => other.options?.[key] !== options[key]);

  return filled.filter((key, i) => i < 3 || varies(key)).map((key) => options[key]).join(" • ");
}

// Every product of the store. GET /products answers with at most 100 per
// request, so this asks for the remaining pages too, a few at a time.
async function fetchAllProducts() {
  const fetchPage = async (page) => {
    const response = await fetch(`${API_BASE}?limit=100&page=${page}`, { credentials: "include" });
    if (!response.ok) throw new Error("Failed to fetch products");
    return response.json();
  };

  const first = await fetchPage(1);
  const products = [...first.data];

  const PAGES_AT_ONCE = 5;
  for (let page = 2; page <= first.totalPages; page += PAGES_AT_ONCE) {
    const pages = [];
    for (let p = page; p < page + PAGES_AT_ONCE && p <= first.totalPages; p++) pages.push(p);
    const results = await Promise.all(pages.map(fetchPage));
    results.forEach((result) => products.push(...result.data));
  }

  // A product added between two requests can push another one onto the next
  // page, so the same product could come back twice.
  return [...new Map(products.map((product) => [product.id, product])).values()];
}

// Small product picture for lists, or a box icon when there's no photo.
function productThumb(url) {
  if (!url) {
    return `<span class="product-thumb is-empty"><i class="fa-solid fa-box" aria-hidden="true"></i></span>`;
  }
  const src = url.startsWith("http") ? url : `${API_ROOT}${url}`;
  return `<img class="product-thumb" src="${escapeHtml(src)}" alt="" loading="lazy" />`;
}

let toastTimeout;

function showToast(message, type) {
  const container = document.getElementById("toast-container");

  // Remove existing toast
  const existingToast = container.querySelector(".toast");

  if (existingToast) {
    existingToast.remove();
  }

  const toast = document.createElement("div");

  toast.classList.add("toast", type);

  toast.innerHTML = `
    <span>${escapeHtml(message)}</span>
  `;

  container.appendChild(toast);

  clearTimeout(toastTimeout);

  toastTimeout = setTimeout(() => {
    toast.classList.add("hide");

    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 3000);
}
// ---------- Cookie banner ----------
function initCookieBanner() {
  const banner = document.getElementById("cookie-banner");
  const acceptButton = document.getElementById("cookie-accept");
  const declineButton = document.getElementById("cookie-decline");

  // This page has no banner markup, so there's nothing to set up.
  if (!banner || !acceptButton || !declineButton) return;

  // Only an accepted choice keeps the banner hidden. A declined user is
  // logged out, so the banner pops up again on load after their next login.
  if (localStorage.getItem("cookieConsent") === "accepted") return;

  function saveChoice(choice) {
    localStorage.setItem("cookieConsent", choice);
    banner.classList.add("hidden");
  }

  acceptButton.addEventListener("click", () => saveChoice("accepted"));
  declineButton.addEventListener("click", () => {
    saveChoice("declined");
    logout();
  });

  banner.classList.remove("hidden");
}

document.addEventListener("DOMContentLoaded", () => {
  initCookieBanner();
  setLogOutModal();
});
// ---------- Shared init ----------
// Wires the logout modal immediately and kicks off the auth check right
// away, so it runs concurrently with whatever the page-specific script
// (admin.js / products.js / add-products.js) is doing rather than after it.
// Page scripts that need to gate their own data loading on the result
// (e.g. don't fetch products before we know the user is authenticated)
// can `await window.adminAccessCheck` - it resolves to the same boolean
// ensureAdminAccess() always returned.
window.adminAccessCheck = ensureAdminAccess();
loadStoreLogo();
loadNotifications();
