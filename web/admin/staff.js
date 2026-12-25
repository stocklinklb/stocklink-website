// Staff. Who works here, what each person may do, and what they did.
//
//   1. Loading        load()       fills `data`
//   2. Working out    summary(), logLabel() ...
//   3. Drawing        draw()       one function per part of the page
//   4. Windows        add, change, new password, delete
//   5. Clicks and the dots' menu
//
// The rules (who may change whom) are the server's, in routes/staff.js. The
// checks here only avoid showing a button that would be refused.
//
// API_ROOT, API_BASE: config.js. escapeHtml, showToast, checkPermission: shared.js.

const STAFF_LIMIT = 5; // staffAccountLimit on the server
const DAY = 24 * 60 * 60 * 1000;

// Name on the server, name on the page, what it means. canFillMissingProducts
// is left out: its page is switched off, so the switch would do nothing.
const RIGHTS = [
  ["canManageOrders", "Orders", "Take orders and mark them as sold"],
  ["canModifyProducts", "Products", "Add, change and delete products and photos"],
  ["canBulkEdit", "Stock and prices in bulk", "Change or delete many products at once, add stock from Home"],
  ["canBulkImport", "Excel import", "Bring in a whole list from a file"],
  ["canViewBuyingPrice", "Buying prices and profit", "See what you paid and what you earn"],
  ["canViewAnalytics", "Analytics", "See the charts and who changed what"],
  ["canModifySettings", "Store settings", "Change the store's name, logo and contact details"],
  ["canManageStaff", "Staff", "Add people and change what they can do"],
];
const JOBS = {
  seller: { icon: "fa-cart-shopping", name: "Seller", text: "Takes orders", rights: ["canManageOrders"] },
  stock: { icon: "fa-boxes-stacked", name: "Stock keeper", text: "Products and stock", rights: ["canModifyProducts", "canBulkEdit", "canBulkImport"] },
  manager: { icon: "fa-key", name: "Manager", text: "All but settings and staff", rights: RIGHTS.slice(0, 6).map(([key]) => key) },
};

const staffArea = document.getElementById("staff");
const staffNote = document.getElementById("staff-note");
const addButton = document.getElementById("staff-add");
const rowMenu = document.getElementById("row-menu");
const staffModal = document.getElementById("staff-modal");
const modalBox = staffModal.querySelector(".modal");

const data = {
  people: [],
  logs: null, // what staff changed, newest first. null: not allowed to see it
  logsSince: 0, // logs has every change made after this moment
  me: null, // { isOwner, id, permissions }
};

// ---------- 1. Loading ----------

async function send(method, path, body) {
  let response;
  try {
    response = await fetch(`${API_ROOT}${path}`, {
      method,
      credentials: "include",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("Could not reach the server. Check your internet.");
  }
  const answer = await response.json().catch(() => ({}));
  if (response.ok) return answer;
  const error = new Error(answer.message || answer.error || "Something went wrong. Please try again.");
  error.status = response.status;
  throw error;
}

// One request per kind of change, like Home: a big import saves hundreds of
// logs, and in one shared list it would push everybody's other work out.
const LOG_VERBS = {
  product_created: "Added", product_updated: "Changed", bulk_edit: "Changed", bulk_import: "Imported",
  product_deleted: "Deleted", bulk_delete: "Deleted",
  product_archived: "Archived", bulk_archive: "Archived", product_unarchived: "Unarchived",
};

async function loadLogs() {
  try {
    const lists = await Promise.all(
      Object.keys(LOG_VERBS).map((action) => send("GET", `/products/activity-log?action=${action}&limit=${action === "bulk_import" ? 10 : 30}`)),
    );
    data.logs = lists.flatMap((list) => list.data).filter((log) => log.staffAccountId).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    data.logsSince = Math.max(0, ...lists.map((list) => (list.total > list.data.length ? new Date(list.data.at(-1).createdAt).getTime() : 0)));
  } catch (error) {
    if (error.status !== 403) console.error(error); // the rest of the page still works
    data.logs = null;
  }
}

async function loadPeople() {
  data.people = (await send("GET", "/staff")).data;
}

async function load() {
  try {
    const [me] = await Promise.all([send("GET", "/staff/me"), loadPeople(), loadLogs()]);
    data.me = me.data;
    draw();
  } catch (error) {
    staffNote.textContent = "";
    addButton.hidden = true;
    staffArea.innerHTML = `
      <section class="needs-box box-note" role="alert">
        <b>Couldn't load your staff</b>${escapeHtml(error.message)}
        <br /><button type="button" class="home-btn" data-retry>Try again</button>
      </section>`;
  }
}

// ---------- 2. Working out ----------

const plural = (n, one) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

function dayLabel(date) {
  const midnight = (d) => new Date(new Date(d).toDateString());
  const ago = Math.round((midnight(Date.now()) - midnight(date)) / DAY);
  if (ago <= 0) return new Date(date).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (ago === 1) return "yesterday";
  return ago < 14 ? `${ago} days ago` : new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

const letter = (person) => escapeHtml([...person.username][0].toUpperCase());
const has = (person, right) => person.permissions?.[right] === true;
const iHave = (right) => checkPermission(right, data.me.isOwner, data.me.permissions || {});
const isMe = (person) => !data.me.isOwner && person.id === data.me.id;

// Why this person can't be changed by whoever is looking. "" when they can.
function whyLocked(person) {
  if (data.me.isOwner) return "";
  if (isMe(person)) return "Only someone else can change your access.";
  const isStronger = Object.keys(person.permissions || {}).some((right) => has(person, right) && !iHave(right));
  return isStronger ? `${person.username} can do more than you, so only the owner can change this.` : "";
}

// The line under the name. When it isn't sure about today, it doesn't guess.
function summary(person) {
  if (!person.isActive) return "Can't log in";
  const added = `Added ${new Date(person.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`;
  if (!data.logs) return added;

  const midnight = new Date().setHours(0, 0, 0, 0);
  const knowsToday = data.logsSince <= midnight;
  const today = data.logs.filter((log) => log.staffAccountId === person.id && new Date(log.createdAt) >= midnight);
  const products = new Set(today.flatMap((log) => log.entries.map((entry) => entry.productId ?? entry.productName)));
  if (products.size) return `Changed ${knowsToday ? "" : "at least "}${plural(products.size, "product")} today`;
  return knowsToday ? "No changes today" : added;
}

const lastChange = (person) => data.logs?.find((log) => log.staffAccountId === person.id)?.createdAt; // newest first

const logLabel = (log) => `${LOG_VERBS[log.action]} ${log.entries.length === 1 ? log.entries[0].productName : plural(log.entries.length, "product")}`;
function logHref(log) {
  const [entry] = log.entries;
  const canOpen = log.entries.length === 1 && entry.productId && LOG_VERBS[log.action] !== "Deleted";
  return canOpen ? `/admin/add-product.html?id=${Number(entry.productId)}` : "/admin/analytics.html";
}

// ---------- 3. Drawing ----------

function peopleHtml() {
  return `
    <section class="needs-box">
      <div class="box-head"><h2>People<span>${data.people.length} of ${STAFF_LIMIT}</span></h2></div>
      <ul class="rows">${data.people.map((person) => {
        const last = lastChange(person);
        return `
        <li class="row${person.isActive ? "" : " is-off"}" data-key="p${person.id}" data-id="${person.id}">
          <span class="face" aria-hidden="true">${letter(person)}</span>
          <span class="row-text"><button type="button" class="row-open" data-open title="${escapeHtml(person.username)}"><bdi>${escapeHtml(person.username)}</bdi></button><span class="row-sub">${escapeHtml(summary(person))}</span></span>
          ${person.isActive ? `<span class="why">${last ? dayLabel(last) : ""}</span>` : `<span class="mark">Turned off</span>`}
          <button type="button" class="dots" data-menu aria-expanded="false" aria-label="Options for ${escapeHtml(person.username)}"><i class="fa-solid fa-ellipsis-vertical" aria-hidden="true"></i></button>
        </li>`;
      }).join("")}</ul>
    </section>`;
}

function workHtml() {
  if (!data.logs) return "";
  const head = `<div class="box-head"><h2>Latest work</h2><a class="box-link" href="/admin/analytics.html">View activity</a></div>`;
  if (!data.logs.length) return `<section class="orders-box">${head}<p class="box-note"><b>Nothing yet</b>What your staff change shows up here.</p></section>`;
  return `
    <section class="orders-box">
      ${head}
      <ul class="rows">${data.logs.slice(0, 4).map((log) => `
        <li class="row">
          <span class="row-text"><a class="row-open" href="${logHref(log)}"><bdi>${escapeHtml(logLabel(log))}</bdi></a><span class="row-sub">${escapeHtml(log.actorName)}</span></span>
          <span class="row-end"><span class="row-sub">${dayLabel(log.createdAt)}</span></span>
        </li>`).join("")}</ul>
    </section>`;
}

// changed: { id, added: [rights] }, so the new check marks can pop in
function accessHtml(changed) {
  const mark = (person, right) =>
    has(person, right)
      ? `<span class="yes${changed?.id === person.id && changed.added.includes(right) ? " is-new" : ""}"><i class="fa-solid fa-check" aria-hidden="true"></i><span class="only-read">Yes</span></span>`
      : `<span class="no">–<span class="only-read">No</span></span>`;
  const off = (person) => (person.isActive ? "" : ' class="is-off"');
  return `
    <section class="plain access">
      <div class="box-head"><h2>Who can do what</h2></div>
      <table>
        <thead><tr><td class="what"></td>${data.people.map((person) => `
          <th scope="col"${off(person)}><button type="button" class="who" data-id="${person.id}" data-open aria-label="Change what ${escapeHtml(person.username)} can do"><span class="face" aria-hidden="true">${letter(person)}</span><bdi>${escapeHtml(person.username)}</bdi></button></th>`).join("")}</tr></thead>
        <tbody>${RIGHTS.map(([right, name, text]) => `
          <tr><th scope="row">${name}<span>${text}</span></th>${data.people.map((person) => `<td${off(person)}>${mark(person, right)}</td>`).join("")}</tr>`).join("")}</tbody>
      </table>
    </section>`;
}

const DRAW_TEAM = `<svg viewBox="0 0 340 190" aria-hidden="true"><rect class="draw-sheet" x="10" y="14" width="320" height="162" rx="16"/>
  ${[[116, "R"], [194, "G"], [272, "M"]].map(([x, name]) => `<circle class="draw-soft" cx="${x}" cy="46" r="15"/><text x="${x}" y="51" text-anchor="middle" font-size="14" font-weight="600" fill="var(--accent)">${name}</text>`).join("")}
  ${[[48, 1, 0, 1], [38, 0, 1, 1], [54, 0, 0, 1]].map(([width, ...checks], row) => {
    const y = 92 + row * 32;
    return `<path class="draw-line" d="M28 ${y - 16}h284"/><rect class="draw-bar" x="28" y="${y - 4}" width="${width}" height="8" rx="4"/>${checks.map((isOn, i) => {
      const x = 116 + i * 78;
      return isOn
        ? `<circle class="draw-blue" cx="${x}" cy="${y}" r="9"/><path d="M${x - 4} ${y}l3 3 5-6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
        : `<rect class="draw-bar" x="${x - 5}" y="${y - 1}" width="10" height="2.5" rx="1.2"/>`;
    }).join("")}`;
  }).join("")}</svg>`;
const REASONS = [
  "Everyone gets their own login, so you never share your password.",
  "You choose what each person sees, like hiding your buying prices.",
  "You see who changed what.",
];

function aloneHtml() {
  return `
    <section class="alone">
      <div><h2>You're the only one here</h2>
        <ul>${REASONS.map((text) => `<li><i class="fa-solid fa-check" aria-hidden="true"></i>${text}</li>`).join("")}</ul>
        <button type="button" class="home-btn primary" data-add>Add your first person</button></div>
      ${DRAW_TEAM}
    </section>`;
}

function drawPage(changed) {
  const count = data.people.length;
  const isFull = count >= STAFF_LIMIT;
  staffNote.textContent = !count
    ? `Up to ${STAFF_LIMIT} people can help you run the store.`
    : isFull ? `All ${STAFF_LIMIT} accounts are used. Delete one to add someone else.` : "Your team and their access.";
  addButton.hidden = !count;
  addButton.disabled = isFull;
  staffArea.innerHTML = count ? `<div class="staff-page">${peopleHtml()}${workHtml()}${accessHtml(changed)}</div>` : aloneHtml();
}

// Draws again. What changed place slides there, and who is new fades in.
function draw(changed) {
  const parts = () => [...staffArea.querySelectorAll("[data-key], .access")];
  const nameOf = (element) => element.dataset.key || "access";
  const topOf = (element) => element.getBoundingClientRect().top + window.scrollY;

  const before = new Map(parts().map((element) => [nameOf(element), topOf(element)]));
  drawPage(changed);
  if (!before.size || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const how = { duration: 260, easing: "cubic-bezier(0.16, 1, 0.3, 1)" };
  // measure all of them first: a moving box would move what is inside it
  for (const [element, from, to] of parts().map((element) => [element, before.get(nameOf(element)), topOf(element)])) {
    if (from === undefined) element.animate({ opacity: [0, 1], transform: ["translateY(10px)", "none"] }, how);
    else if (Math.abs(from - to) > 1) element.animate({ transform: [`translateY(${from - to}px)`, "none"] }, how);
  }
}

// ---------- 4. Windows ----------

let cameFrom = null; // the button to go back to

function openWindow(html, size) {
  if (!staffModal.classList.contains("active")) cameFrom = document.activeElement;
  modalBox.className = `modal ${size}`;
  modalBox.innerHTML = html;
  staffModal.classList.add("active");
}
function closeWindow() {
  staffModal.classList.remove("active");
  modalBox.innerHTML = ""; // a password must not stay behind in the page
  if (cameFrom?.isConnected) cameFrom.focus({ preventScroll: true });
}
staffModal.addEventListener("click", (e) => {
  if (e.target === staffModal || e.target.closest("[data-close]")) closeWindow();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && staffModal.classList.contains("active")) closeWindow();
});

const headHtml = (title, text) => `
  <div class="window-head">
    <div><h2 id="staff-modal-title"><bdi>${escapeHtml(title)}</bdi></h2><p>${escapeHtml(text)}</p></div>
    <button type="button" class="dots" data-close aria-label="Close"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
  </div>`;

const PASSWORD_HINT = "8 characters or more";
const passwordHtml = (label) => `
  <div class="field">
    <div class="label-row"><label for="staff-password">${label}</label><button type="button" class="window-link" data-make>Make one</button></div>
    <div class="input"><input id="staff-password" name="password" type="password" autocomplete="new-password" maxlength="72" />
      <button type="button" class="dots" data-eye aria-label="Show password"><i class="fa-solid fa-eye" aria-hidden="true"></i></button></div>
    <small>${PASSWORD_HINT}</small>
  </div>`;

// Easy to say out loud: "olive-lamp-river-stone-482". Random numbers come from
// crypto, never Math.random(), which can be guessed.
const WORDS = "anchor apple basket beach blanket bottle branch bread bridge bronze button candle carpet castle cedar cherry circle cloud coffee copper cotton curtain dolphin dragon eagle engine falcon feather flower forest garden ginger glass guitar hammer harbor helmet honey island ivory jacket jungle kettle ladder lamp lemon lion magnet maple marble meadow melon mirror mountain needle ocean olive orange panda paper pebble pencil pepper piano pillow planet pocket pumpkin rabbit rainbow ribbon river rocket saddle salmon silver spoon stone summer sunset table thunder tiger tomato tower tunnel turtle velvet violet walnut water whale window winter yellow zebra".split(" ");
function randomBelow(limit) {
  const most = Math.floor(2 ** 32 / limit) * limit; // above it, some results would come more often
  let number;
  do [number] = crypto.getRandomValues(new Uint32Array(1)); while (number >= most);
  return number % limit;
}
const makePassword = () => `${Array.from({ length: 4 }, () => WORDS[randomBelow(WORDS.length)]).join("-")}-${100 + randomBelow(900)}`;

function showPassword(isShown) {
  const eye = modalBox.querySelector("[data-eye]");
  modalBox.querySelector("[name=password]").type = isShown ? "text" : "password";
  eye.innerHTML = `<i class="fa-solid ${isShown ? "fa-eye-slash" : "fa-eye"}" aria-hidden="true"></i>`;
  eye.setAttribute("aria-label", isShown ? "Hide password" : "Show password");
}

// The message under a field, until that field changes.
function sayUnder(input, text) {
  const small = input.closest(".field").querySelector("small");
  small.textContent = text;
  small.className = "bad";
  input.focus();
}
function clearMessage(input) {
  const small = input.closest(".field")?.querySelector("small.bad");
  if (!small) return;
  small.className = "";
  small.textContent = input.name === "password" ? PASSWORD_HINT : "";
}
modalBox.addEventListener("input", (e) => clearMessage(e.target));
modalBox.addEventListener("click", (e) => {
  const input = modalBox.querySelector("[name=password]");
  if (e.target.closest("[data-make]")) {
    input.value = makePassword();
    showPassword(true);
    clearMessage(input);
  }
  if (e.target.closest("[data-eye]")) showPassword(input.type === "password");
});

// Shows what the server refused, and lets the person try again.
async function trySaving(form, save) {
  const button = form.querySelector(".home-btn:not([data-close])");
  const message = form.querySelector(".window-error");
  message.textContent = "";
  button.disabled = true;
  try {
    await save();
  } catch (error) {
    message.textContent = error.message;
    button.disabled = false;
  }
}

function openPerson(person) {
  const rights = person ? RIGHTS.map(([right]) => right).filter((right) => has(person, right)) : JOBS.seller.rights.filter(iHave);
  openWindow(`
    <form novalidate autocomplete="off">
      ${headHtml(person ? person.username : "Add person", person ? summary(person) : "They log in with this name and password.")}
      <div class="window-scroll">
        <div class="${person ? "" : "two"}">
          <div class="field"><label for="staff-username">Username</label>
            <div class="input"><input id="staff-username" name="username" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="40" value="${person ? escapeHtml(person.username) : ""}" /></div><small></small></div>
          ${person ? "" : passwordHtml("Password")}
        </div>
        <span class="group">Their job</span>
        <div class="jobs" role="group" aria-label="Their job">${Object.entries(JOBS).map(([key, job]) => `
          <button type="button" data-job="${key}" ${job.rights.every(iHave) ? "" : "disabled"}><i class="fa-solid ${job.icon}" aria-hidden="true"></i><b>${job.name}</b><span>${job.text}</span></button>`).join("")}</div>
        <span class="group">What they can do</span>
        ${RIGHTS.map(([right, name, text]) => `
          <label class="can"><span><b>${name}</b><small>${iHave(right) ? text : "You can't give this, because you don't have it yourself"}</small></span>
            <input type="checkbox" role="switch" name="${right}" ${rights.includes(right) ? "checked" : ""} ${iHave(right) ? "" : "disabled"} /></label>`).join("")}
      </div>
      <div class="window-foot"><p class="window-error" role="alert"></p>
        <button type="button" class="home-btn" data-close>Cancel</button><button class="home-btn primary">${person ? "Save" : "Add person"}</button></div>
    </form>`, "person-window");

  const form = modalBox.querySelector("form");
  const { username, password } = form.elements;
  const chosen = () => RIGHTS.map(([right]) => right).filter((right) => form.elements[right].checked);
  // A job is lit only while the switches are exactly that job.
  function showJob() {
    const now = chosen();
    form.querySelectorAll("[data-job]").forEach((button) => {
      const job = JOBS[button.dataset.job].rights;
      button.setAttribute("aria-pressed", job.length === now.length && job.every((right) => now.includes(right)));
    });
  }
  showJob();
  if (!person) username.focus();
  form.addEventListener("change", showJob);
  form.addEventListener("click", (e) => {
    const job = e.target.closest("[data-job]");
    if (!job) return;
    RIGHTS.forEach(([right]) => { form.elements[right].checked = JOBS[job.dataset.job].rights.includes(right); });
    showJob();
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = username.value.trim();
    if (!name) return sayUnder(username, "Write a username.");
    if (data.people.some((other) => other.id !== person?.id && other.username === name)) return sayUnder(username, "This username is taken.");
    if (password && password.value.length < 8) return sayUnder(password, "Use 8 characters or more.");

    const now = chosen();
    // the rights that aren't on this page keep their value
    const permissions = { ...person?.permissions, ...Object.fromEntries(RIGHTS.map(([right]) => [right, now.includes(right)])) };
    trySaving(form, async () => {
      if (person) {
        const added = now.filter((right) => !has(person, right));
        await send("PATCH", `/staff/${person.id}`, { username: name, permissions });
        await loadPeople();
        closeWindow();
        draw({ id: person.id, added });
        showToast(`${name} is updated`, "success");
      } else {
        const { data: created } = await send("POST", "/staff", { username: name, password: password.value, permissions });
        openLogin(name, password.value, `${name} can log in now`); // first: the password is only here
        await loadPeople().catch(console.error);
        draw({ id: created.id, added: now });
      }
    });
  });
}

// The only moment the password can still be read, so it's ready to send.
function openLogin(username, password, title) {
  const page = `${window.location.host}/admin`;
  openWindow(`
    ${headHtml(title, "Send this to them. The password can't be shown again.")}
    <dl class="login-card">
      <div><dt>Page</dt><dd>${escapeHtml(page)}</dd></div><div><dt>Tab</dt><dd>Staff</dd></div>
      <div><dt>Username</dt><dd>${escapeHtml(username)}</dd></div><div><dt>Password</dt><dd>${escapeHtml(password)}</dd></div>
    </dl>
    <div class="window-line"><button type="button" class="home-btn" data-close>Done</button>
      <button type="button" class="home-btn primary" data-copy><i class="fa-solid fa-copy" aria-hidden="true"></i>Copy</button></div>`, "small-window");
  const copy = modalBox.querySelector("[data-copy]");
  copy.focus();
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(`${page} (Staff tab)\nUsername: ${username}\nPassword: ${password}`);
      copy.innerHTML = '<i class="fa-solid fa-check" aria-hidden="true"></i>Copied';
    } catch {
      showToast("Couldn't copy. Select the text and copy it yourself.", "error");
    }
  });
}

function openPassword(person) {
  openWindow(`
    <form novalidate autocomplete="off">
      ${headHtml(`New password for ${person.username}`, "They need the new one the next time they log in. To lock them out now, turn off their login.")}
      <div class="window-body">${passwordHtml("New password")}<p class="window-error" role="alert"></p><button class="home-btn primary">Save password</button></div>
    </form>`, "small-window");
  const form = modalBox.querySelector("form");
  const { password } = form.elements;
  password.focus();
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (password.value.length < 8) return sayUnder(password, "Use 8 characters or more.");
    trySaving(form, async () => {
      await send("PATCH", `/staff/${person.id}`, { password: password.value });
      openLogin(person.username, password.value, "Password changed");
    });
  });
}

function openDelete(person) {
  openWindow(`
    <form>
      ${headHtml(`Delete ${person.username}?`, "Their login is gone for good. What they did stays in the activity list.")}
      <div class="window-body"><p class="window-error" role="alert"></p>
        <div class="window-line"><button type="button" class="home-btn" data-close>Cancel</button><button class="home-btn danger">Delete</button></div></div>
    </form>`, "small-window");
  const form = modalBox.querySelector("form");
  form.querySelector("[data-close].home-btn").focus();
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    trySaving(form, async () => {
      await send("DELETE", `/staff/${person.id}`);
      data.people = data.people.filter((other) => other.id !== person.id);
      closeWindow();
      draw();
      showToast(`${person.username} is deleted`, "success");
    });
  });
}

async function switchLogin(person) {
  try {
    await send("PATCH", `/staff/${person.id}`, { isActive: !person.isActive });
    person.isActive = !person.isActive;
    draw();
    showToast(`${person.username} ${person.isActive ? "can log in again" : "can't log in anymore"}`, "success");
  } catch (error) {
    showToast(error.message, "error");
  }
}

// ---------- 5. Clicks and the dots' menu ----------

let menuButton = null;
let menuOptions = []; // [icon, text, what it does, class]
let menuWasOpen = null; // the button whose menu this very press is closing

function openMenu(button, person) {
  menuButton = button;
  menuOptions = [
    ["fa-sliders", "Change what they can do", () => openPerson(person)],
    ["fa-key", "New password", () => openPassword(person)],
    [person.isActive ? "fa-lock" : "fa-lock-open", person.isActive ? "Turn off login" : "Turn on login", () => switchLogin(person)],
    ["fa-trash", "Delete", () => openDelete(person), "is-danger"],
  ];
  rowMenu.innerHTML = menuOptions.map(([icon, text, , tone = ""], i) => `<button type="button" class="${tone}" data-option="${i}"><i class="fa-solid ${icon}" aria-hidden="true"></i>${text}</button>`).join("");
  rowMenu.showPopover();

  const place = button.getBoundingClientRect();
  const fitsBelow = place.bottom + 6 + rowMenu.offsetHeight < window.innerHeight - 8;
  rowMenu.style.left = `${Math.max(8, place.right - rowMenu.offsetWidth)}px`;
  rowMenu.style.top = `${fitsBelow ? place.bottom + 6 : Math.max(8, place.top - rowMenu.offsetHeight - 6)}px`;
  rowMenu.style.transformOrigin = fitsBelow ? "top right" : "bottom right"; // it grows out of the dots
  button.setAttribute("aria-expanded", "true");
  rowMenu.querySelector("button").focus({ preventScroll: true });
}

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
  menuOptions[option.dataset.option][2]();
});
rowMenu.addEventListener("keydown", (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const options = [...rowMenu.querySelectorAll("button")];
  options[(options.indexOf(document.activeElement) + step + options.length) % options.length].focus();
});
window.addEventListener("scroll", () => rowMenu.matches(":popover-open") && rowMenu.hidePopover(), { passive: true });

addButton.addEventListener("click", () => openPerson());
staffArea.addEventListener("click", (e) => {
  if (e.target.closest("[data-retry]")) { load(); return; }
  if (e.target.closest("[data-add]")) { openPerson(); return; }

  const button = e.target.closest("[data-open], [data-menu]");
  if (!button) return;
  const id = Number(button.closest("[data-id]")?.dataset.id);
  const person = data.people.find((other) => other.id === id);
  if (!person || menuWasOpen === button) return; // the browser has just closed that menu

  const locked = whyLocked(person);
  if (locked) showToast(locked, "error");
  else if (button.matches("[data-menu]")) openMenu(button, person);
  else openPerson(person);
});

// ---------- start ----------

// The login check runs in shared.js. A page that isn't allowed stops here.
async function initStaff() {
  if (await window.adminAccessCheck) load();
}
initStaff();
