// API_ROOT and GOOGLE_CLIENT_ID come from config.js, which login.html loads
// before this script. The moving parts are at the top, logging in below.

const LOGIN_REDIRECT_URL = "/admin/index.html";
const SIGNUP_REDIRECT_URL = "/admin/onboarding.html";

// =========================================================
// ELEMENTS
// =========================================================
const byId = (id) => document.getElementById(id);
const card = document.querySelector(".login-card");
const loginTop = document.querySelector(".login-top");
const formsArea = document.querySelector(".login-forms");
const tabList = document.querySelector(".login-tabs");
const tabOwner = byId("tab-owner");
const tabStaff = byId("tab-staff");

const ownerForm = byId("owner-login-form");
const signupForm = byId("signup-form");
const staffForm = byId("staff-login-form");
const ownerErrorMessage = byId("owner-error");
const signupErrorMessage = byId("signup-error");
const staffErrorMessage = byId("staff-error");

const ownerEmailInput = byId("owner-email");
const ownerPasswordInput = byId("owner-password");
const signupNameInput = byId("signup-name");
const signupEmailInput = byId("signup-email");
const signupPasswordInput = byId("signup-password");
const passwordRulesList = byId("password-rules");
const staffUsernameInput = byId("staff-username");
const staffPasswordInput = byId("staff-password");

const authDescription = byId("auth-description");
const authSwitch = byId("auth-switch");
const authSwitchText = byId("auth-switch-text");
const authSwitchButton = byId("show-signup");

const emailVerificationPanel = byId("email-verification-panel");
const verificationTitle = byId("verification-title");
const openEmailButton = byId("open-email-button");
const resendButton = byId("resend-verification");
const resendMessage = byId("resend-message");
const helpModal = byId("help-modal");

// =========================================================
// MOVEMENT
// Every change travels: views slide past each other, messages fold open,
// words roll over. People who ask for less motion get instant changes.
// =========================================================
const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");
const SPRING = "cubic-bezier(0.22, 1.18, 0.36, 1)";
const GLIDE = "cubic-bezier(0.16, 1, 0.3, 1)";
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Opens or closes a block by its height, taking the gap above it along.
function fold(el, open, gap = 0) {
  el.getAnimations().forEach((a) => a.cancel());
  clearTimeout(el.foldTimer);
  if (open) el.hidden = false;
  if (lessMotion.matches) { el.hidden = !open; return; }
  const css = getComputedStyle(el);
  const full = { height: `${el.offsetHeight}px`, marginTop: css.marginTop, paddingTop: css.paddingTop, paddingBottom: css.paddingBottom, transform: "none" };
  const none = { height: "0px", marginTop: `${-gap}px`, paddingTop: "0px", paddingBottom: "0px", transform: "translateY(-14px)" };
  const ms = open ? 380 : 260;
  el.animate(open ? [none, full] : [full, none], { duration: ms, easing: open ? SPRING : GLIDE, fill: open ? "none" : "forwards" });
  if (!open) el.foldTimer = setTimeout(() => { el.hidden = true; el.getAnimations().forEach((a) => a.cancel()); }, ms);
}

// Old words leave upward, new ones come in from below.
function roll(el, content) {
  const line = document.createElement("span");
  line.className = "roll-line";
  if (typeof content === "string") line.textContent = content; else line.append(...content);
  const old = el.querySelector(".roll-line:not(.roll-old)");
  if (typeof content === "string" && old?.textContent === content) return; // same words: nothing to move
  el.querySelectorAll(".roll-old").forEach((x) => x.remove());
  if (!old || lessMotion.matches) { el.replaceChildren(line); return; }
  old.classList.add("roll-old");
  old.setAttribute("aria-hidden", "true");
  el.append(line);
  const move = { duration: 380, easing: GLIDE };
  old.animate([{ transform: "none" }, { transform: "translateY(-115%)" }], { ...move, fill: "forwards" });
  line.animate([{ transform: "translateY(115%)" }, { transform: "none" }], move);
  setTimeout(() => old.remove(), move.duration);
}

function shake(el) {
  if (lessMotion.matches) return;
  el.animate([0, -7, 6, -4, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 420, easing: "ease-out" });
}

// One view leaves to one side while the next arrives from the other, piece
// by piece, and the card grows or shrinks to fit.
let endSwap = null;
function swapViews(from, to, direction, pieces) {
  endSwap?.();
  const before = formsArea.offsetHeight;
  from.classList.add("is-leaving");
  to.classList.remove("is-hidden", "is-leaving");
  const tidy = () => {
    from.classList.add("is-hidden");
    from.classList.remove("is-leaving");
    clearTimeout(timer);
    endSwap = null;
  };
  let timer = null;
  if (lessMotion.matches) { tidy(); return; }
  const moves = [
    formsArea.animate([{ height: `${before}px` }, { height: `${to.offsetHeight}px` }], { duration: 480, easing: GLIDE }),
    from.animate([{ transform: "none" }, { transform: `translateX(${-direction * 105}%)` }], { duration: 420, easing: "cubic-bezier(0.5, 0, 0.2, 1)" }),
    ...pieces.map((piece, i) => piece.animate([{ transform: `translateX(${direction * 480}px)` }, { transform: "none" }], { duration: 620, delay: 40 + i * 45, easing: SPRING, fill: "backwards" })),
  ];
  timer = setTimeout(tidy, 420);
  endSwap = () => { moves.forEach((m) => m.finish()); tidy(); };
}

// =========================================================
// SLOW CONNECTIONS
// post() is every request to the server. After a few seconds it says so,
// and after 30 it gives up, so a button never spins forever.
// =========================================================
const SLOW_AFTER = 5000;
const GIVE_UP_AFTER = 30000;
async function post(path, body, onSlow) {
  const stop = new AbortController();
  const slow = setTimeout(() => onSlow?.(), SLOW_AFTER);
  const end = setTimeout(() => stop.abort(), GIVE_UP_AFTER);
  try {
    const response = await fetch(`${API_ROOT}${path}`, {
      method: "POST",
      credentials: "include", // so the session cookie is saved
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: stop.signal,
    });
    // errors from limiters or proxies may not be JSON
    return { response, data: await response.json().catch(() => ({})) };
  } finally {
    clearTimeout(slow);
    clearTimeout(end);
  }
}
const OFFLINE = "We can't reach StockLink. Check your internet, then try again.";
const TOO_SLOW = "Your connection is very slow, so we stopped waiting. Please try again.";
const TOO_SLOW_SIGNUP = "Your connection is very slow. Your store may already be created, so check your email before you try again.";
const troubleText = (error, view) => (error.name !== "AbortError" ? OFFLINE : view === "signup" ? TOO_SLOW_SIGNUP : TOO_SLOW);

// The photo slides over its blurred preview once it is all here. If it never
// comes, the preview stays.
const photo = byId("login-photo");
if (photo && !photo.complete) {
  photo.classList.add("is-coming");
  photo.addEventListener("load", () => photo.classList.remove("is-coming"));
}

// =========================================================
// BUTTON WORDS
// =========================================================
const BUTTONS = {
  "owner-login-form": ["Log in", "Logging in..."],
  "signup-form": ["Create store", "Creating your store..."],
  "staff-login-form": ["Log in", "Logging in..."],
};
const make = (html) => { const t = document.createElement("template"); t.innerHTML = html; return [...t.content.childNodes]; };
const SPINNER = '<span class="spinner" aria-hidden="true"></span>';
const TICK = '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="M5 12.500l4.500 4.500L19 7.500"/></svg>';
const submitOf = (form) => form.querySelector('button[type="submit"]');

function setBusy(form, isBusy) {
  const button = submitOf(form);
  const [idle, busy] = BUTTONS[form.id];
  button.disabled = isBusy;
  button.classList.toggle("is-loading", isBusy);
  roll(button.firstElementChild, isBusy ? make(`${SPINNER}${busy}`) : idle);
}

// A tick, then the card lifts away. Short, because people see it every day.
async function leaveFor(url, button) {
  if (button) roll(button.firstElementChild || button, make(`${TICK}Welcome`));
  if (!lessMotion.matches) {
    await wait(260);
    card.animate([{ transform: "none" }, { transform: "translateY(-115vh)" }], { duration: 380, easing: "cubic-bezier(0.6, 0, 0.9, 0.4)", fill: "forwards" });
    await wait(330);
  }
  window.location.href = url;
}

// Back button after the redirect: some browsers bring the page back exactly
// as it was left, so put the card and buttons back.
window.addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  card.getAnimations().forEach((a) => a.cancel());
  [ownerForm, signupForm, staffForm].forEach((form) => setBusy(form, false));
  googleButtons.forEach((wrap) => setGoogleLoading(wrap, false));
});

// Fill the sidebar's cache (same keys sidebar.js reads) before leaving the
// login page, so the first admin page draws its sidebar instantly instead
// of showing it empty. Never blocks the redirect if it fails.
async function primeSidebarCache() {
  sessionStorage.removeItem("staffMe");
  sessionStorage.removeItem("subscriptionInfo");
  sessionStorage.removeItem("sidebarHTML");
  try {
    const [staffRes, subRes] = await Promise.all([
      fetch(`${API_ROOT}/staff/me`, { credentials: "include" }),
      fetch(`${API_ROOT}/subscription`, { credentials: "include" }),
    ]);
    if (staffRes.ok) {
      const { data } = await staffRes.json();
      sessionStorage.setItem("staffMe", JSON.stringify(data));
    }
    if (subRes.ok) {
      sessionStorage.setItem("subscriptionInfo", JSON.stringify(await subRes.json()));
    }
  } catch (error) {
    console.error("Couldn't preload the sidebar data", error);
  }
}

// =========================================================
// VIEW STATE
//   "login"  -> owner login   (Store owner tab)
//   "signup" -> owner signup  (Store owner tab)
//   "staff"  -> staff login   (Staff tab)
//   "verify" -> email states  (after signup or an unverified login)
// =========================================================
const VIEWS = {
  login: { el: ownerForm, order: 0, description: "Products, orders and sales in one place.", switchText: "New to StockLink?", switchButton: "Create a store", first: ownerEmailInput },
  signup: { el: signupForm, order: 1, description: "Create your store in a minute.", switchText: "Already have a store?", switchButton: "Log in", first: signupNameInput },
  staff: { el: staffForm, order: 2, description: "Use the details your store owner gave you.", switchText: "No login yet? Ask your store owner.", first: staffUsernameInput },
  verify: { el: emailVerificationPanel, order: 3 },
};
let currentView = null;

function setView(view, { focus = true } = {}) {
  if (view === currentView) return;
  const next = VIEWS[view];
  const last = VIEWS[currentView];
  // the email typed on one side is still there on the other
  if (view === "signup" && ownerEmailInput.value) signupEmailInput.value = ownerEmailInput.value;
  if (view === "login" && currentView === "signup" && signupEmailInput.value) ownerEmailInput.value = signupEmailInput.value;
  if (last && currentView !== "verify") clearErrors();
  if (currentView === "verify") stopResendCountdown();

  const isVerify = view === "verify";
  const isStaff = view === "staff";
  if (last && isVerify !== (currentView === "verify")) { fold(loginTop, !isVerify); fold(authSwitch, !isVerify); }

  if (!isVerify) {
    tabOwner.setAttribute("aria-selected", String(!isStaff));
    tabStaff.setAttribute("aria-selected", String(isStaff));
    tabOwner.tabIndex = isStaff ? -1 : 0;
    tabStaff.tabIndex = isStaff ? 0 : -1;
    tabOwner.setAttribute("aria-controls", view === "signup" ? "signup-form" : "owner-login-form");
    tabList.dataset.active = isStaff ? "staff" : "owner";
    roll(authDescription, next.description);
    roll(authSwitchText, next.switchText);
    authSwitchButton.hidden = isStaff;
    if (!isStaff) authSwitchButton.textContent = next.switchButton;
    try { localStorage.setItem("loginAs", isStaff ? "staff" : "owner"); } catch (error) { } // opens on the same tab next time
  }

  if (last) {
    const pieces = isVerify ? [byId("verification-back"), emailVerificationPanel.querySelector(".verification-icon"), ...emailVerificationPanel.querySelector(".verification-content").children] : [...next.el.children];
    swapViews(last.el, next.el, Math.sign(next.order - last.order), pieces);
  } else {
    Object.values(VIEWS).forEach(({ el }) => el.classList.toggle("is-hidden", el !== next.el));
  }
  currentView = view;
  if (blockedUntil > Date.now() && (view === "login" || isStaff)) showTooMany(Math.ceil((blockedUntil - Date.now()) / 1000));
  if (focus) (next.first || verificationTitle).focus({ preventScroll: true });
}

const isSending = () => Boolean(document.querySelector(".is-loading"));
tabOwner.addEventListener("click", () => { if (currentView === "staff" && !isSending()) setView("login"); });
tabStaff.addEventListener("click", () => { if (!isSending()) setView("staff"); });
tabList.addEventListener("keydown", (event) => {
  if (!["ArrowLeft", "ArrowRight"].includes(event.key) || isSending()) return;
  setView(currentView === "staff" ? "login" : "staff", { focus: false });
  (currentView === "staff" ? tabStaff : tabOwner).focus();
});
authSwitchButton.addEventListener("click", () => { if (!isSending()) setView(currentView === "signup" ? "login" : "signup"); });

// =========================================================
// SHOW/HIDE PASSWORD, CAPS LOCK
// =========================================================
document.querySelectorAll(".toggle-password").forEach((button) => {
  button.addEventListener("click", () => {
    const input = byId(button.dataset.targetInput);
    const isVisible = input.type === "text";
    const change = () => {
      input.type = isVisible ? "password" : "text";
      button.setAttribute("aria-pressed", String(!isVisible));
      button.setAttribute("aria-label", isVisible ? "Show password" : "Hide password");
    };
    if (lessMotion.matches) { change(); return; }
    button.animate([{ transform: "none" }, { transform: "scaleY(0.05)" }, { transform: "none" }], { duration: 260, easing: "ease-in-out" }); // a blink
    setTimeout(change, 130);
  });
});
document.addEventListener("keyup", (event) => {
  if (!event.target.closest?.(".password-field") || !event.getModifierState) return;
  const hint = byId(`${event.target.id}-hint`);
  if (!hint || hint.classList.contains("is-bad")) return;
  setHint(event.target, event.getModifierState("CapsLock") ? "Caps Lock is on." : "");
});

// =========================================================
// MESSAGES
// =========================================================
const frameOf = (input) => input.closest(".password-field") || input;

function setHint(input, text, isBad = false) {
  const hint = byId(`${input.id}-hint`);
  if (!text) { if (!hint.hidden) fold(hint, false); hint.classList.remove("is-bad"); return; }
  const isNew = hint.hidden || hint.textContent !== text;
  hint.textContent = text;
  hint.classList.toggle("is-bad", isBad);
  if (isNew) fold(hint, true);
}
function flag(input, text) { // a problem with one field is said under that field
  frameOf(input).classList.add("input-error");
  input.setAttribute("aria-invalid", "true");
  if (text) setHint(input, text, true);
  shake(frameOf(input));
}
function unflag(input) {
  frameOf(input).classList.remove("input-error");
  input.removeAttribute("aria-invalid");
  if (byId(`${input.id}-hint`)?.classList.contains("is-bad")) setHint(input, "");
}
function clearErrors() {
  [ownerErrorMessage, signupErrorMessage, staffErrorMessage].forEach((el) => { if (!el.hidden) fold(el, false, 18); });
  passwordRulesList.classList.remove("has-error");
  document.querySelectorAll("[aria-invalid]").forEach(unflag);
}
// message: text, or a list of text and elements
function showError(targetErrorEl, message, fieldsToFlag = [], isWait = false) {
  const line = document.createElement("span");
  line.append(...[].concat(message));
  targetErrorEl.replaceChildren(line);
  targetErrorEl.classList.toggle("is-wait", isWait);
  fold(targetErrorEl, true, 18);
  fieldsToFlag.forEach((input) => flag(input));
}
document.addEventListener("input", (event) => { if (event.target.hasAttribute("aria-invalid")) unflag(event.target); });

function link(text, href) {
  const a = document.createElement("a");
  a.textContent = text;
  a.href = href;
  return a;
}
const HELP_URL = "/contact.html";

// The server's answers in plain words. Anything unknown is shown as it came.
function explain(status, message, view) {
  if (status >= 500) return ["Something went wrong on our side. Try again in a moment."];
  if (/invalid credentials|could not accept/i.test(message)) return [view === "staff" ? "The username or password is wrong." : "The email or password is wrong."];
  if (/is (suspended|cancelled)/i.test(message)) return [`This store is ${/suspended/i.test(message) ? "suspended" : "closed"}. `, link("Contact us", HELP_URL), " to open it again."];
  if (/not (active|available)/i.test(message)) return ["This staff login is turned off. Ask your store owner."];
  if (/haven't been linked|isn't linked/i.test(message)) return ["This Google account isn't linked to a staff login yet. Use your username and password."];
  if (/account with this email already exists/i.test(message)) return ["This email already has a store with a password. Log in with the password instead."];
  if (/already taken/i.test(message)) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Log in instead";
    button.addEventListener("click", () => setView("login"));
    return ["This email already has a store. ", button];
  }
  return [message || "Something went wrong. Please try again."];
}

// Too many tries: the button counts down when the server says how long.
// Retry-After is only readable if the API sends
// `exposedHeaders: ["Retry-After"]`; without it the message has to do.
let blockedUntil = 0;
let blockTimer = null;
function showTooMany(seconds) {
  const isStaff = currentView === "staff";
  const errorEl = currentView === "signup" ? signupErrorMessage : isStaff ? staffErrorMessage : ownerErrorMessage;
  showError(errorEl, "Too many tries. To keep your store safe, wait a little and try again.", [], true);
  if (!Number.isFinite(seconds) || seconds <= 0 || currentView === "signup") return;
  blockedUntil = Date.now() + seconds * 1000;
  clearInterval(blockTimer);
  const tick = () => {
    const left = Math.ceil((blockedUntil - Date.now()) / 1000);
    [ownerForm, staffForm].forEach((form) => {
      const button = submitOf(form);
      if (left > 0) {
        button.disabled = true;
        const text = `Try again in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
        const now = button.querySelector(".roll-line:not(.roll-old)");
        if (button.classList.contains("is-waiting") && now) now.textContent = text; else roll(button.firstElementChild, text);
        button.classList.add("is-waiting");
      } else {
        button.disabled = false;
        button.classList.remove("is-waiting");
        roll(button.firstElementChild, BUTTONS[form.id][0]);
      }
    });
    if (left <= 0) { clearInterval(blockTimer); clearErrors(); }
  };
  tick();
  blockTimer = setInterval(tick, 500);
}

// =========================================================
// GOOGLE SIGN-IN
// Google draws its button inside a cross-origin iframe, so its look can't
// be changed with CSS. Our own button (.google-button-face) is what people
// see, and Google's real one lies on top of it, invisible, to take the
// click. The iframe needs a pixel width, so it is redrawn on resize.
// =========================================================
const googleButtons = document.querySelectorAll(".google-button");

function setGoogleLoading(wrap, isLoading) {
  if (!wrap || wrap.classList.contains("is-loading") === isLoading) return;
  wrap.classList.toggle("is-loading", isLoading);
  roll(wrap.querySelector(".roll"), isLoading ? make(`${SPINNER}Logging you in...`) : "Continue with Google");
}

function renderGoogleButtons() {
  googleButtons.forEach((wrap) => {
    const overlay = wrap.querySelector(".google-button-overlay");
    const width = Math.round(wrap.getBoundingClientRect().width);
    if (!overlay || !width) return;
    overlay.innerHTML = "";
    google.accounts.id.renderButton(overlay, {
      type: "standard",
      theme: "outline",
      size: "large",
      text: wrap.dataset.googleText || "continue_with",
      shape: "rectangular",
      width: Math.min(400, Math.max(200, width)), // Google accepts 200-400px
    });
  });
}

// Google's script loads on its own, so a slow connection never holds up the
// form. If it can't load, its button folds away.
let googleReady = false;
function startGoogle() {
  if (googleReady || !window.google?.accounts?.id) return;
  googleReady = true;
  googleButtons.forEach((wrap) => wrap.classList.add("is-ready"));
  google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: handleGoogleCredential });
  renderGoogleButtons();
  let googleResizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(googleResizeTimer);
    googleResizeTimer = setTimeout(renderGoogleButtons, 150);
  });
}
const googleScript = byId("google-script");
googleScript?.addEventListener("load", startGoogle);
const hideGoogle = () => document.querySelectorAll(".google-auth").forEach((el) => fold(el, false, 18));
googleScript?.addEventListener("error", hideGoogle);
if (googleScript?.dataset.failed) hideGoogle(); // it had already failed before this script arrived

async function handleGoogleCredential(response) {
  // One Google callback serves every form, so the open view decides the
  // endpoint and where a problem is shown.
  const isStaff = currentView === "staff";
  const form = VIEWS[currentView].el;
  const errorEl = isStaff ? staffErrorMessage : currentView === "signup" ? signupErrorMessage : ownerErrorMessage;
  const wrap = form.querySelector(".google-button");
  let leaving = false; // stay in the loading state until the page changes

  try {
    clearErrors();
    setGoogleLoading(wrap, true);
    const { response: res, data } = await post(isStaff ? "/staff/google" : "/auth/google", { credential: response.credential }, () => roll(wrap.querySelector(".roll"), make(`${SPINNER}Still trying...`)));
    if (res.status === 429) { showTooMany(parseInt(res.headers.get("Retry-After"), 10)); return; }
    if (!res.ok) { showError(errorEl, explain(res.status, data.message || "Google sign-in failed.", currentView)); return; }

    // Staff never go through onboarding; only brand-new owner stores do.
    leaving = true;
    await Promise.race([primeSidebarCache(), wait(2500)]);
    await leaveFor(!isStaff && data.isNewStore ? SIGNUP_REDIRECT_URL : LOGIN_REDIRECT_URL, wrap.querySelector(".google-button-face .roll"));
  } catch (error) {
    console.error(error);
    leaving = false;
    showError(errorEl, troubleText(error, currentView));
  } finally {
    if (!leaving) setGoogleLoading(wrap, false);
  }
}

// =========================================================
// PASSWORD RULES (must mirror the server exactly)
//   at least 8 characters, one uppercase letter,
//   one digit, one symbol (any non-letter, non-digit char)
// =========================================================
const PASSWORD_RULES = {
  length: (pw) => pw.length >= 8,
  upper: (pw) => /[A-Z]/.test(pw),
  number: (pw) => /[0-9]/.test(pw),
  symbol: (pw) => /[^A-Za-z0-9]/.test(pw),
};
const passwordIsStrong = (pw) => Object.values(PASSWORD_RULES).every((test) => test(pw));
function renderPasswordRules() {
  passwordRulesList.querySelectorAll("li").forEach((li) => li.classList.toggle("is-met", PASSWORD_RULES[li.dataset.rule](signupPasswordInput.value)));
  if (passwordIsStrong(signupPasswordInput.value)) passwordRulesList.classList.remove("has-error");
}
signupPasswordInput.addEventListener("input", renderPasswordRules);

// =========================================================
// SENDING (shared by the three forms)
//   checks               - [[input, problem text or ""]], checked first
//   onSuccess(data)      - called instead of opening the app on a 2xx
//   onFailure(status, data) - return true if the error was handled
//   fieldsFor(message)   - inputs to mark for that error
// =========================================================
async function handleAuth({ form, endpoint, payload, errorEl, checks, onSuccess, onFailure, fieldsFor = () => [] }) {
  const view = currentView;
  clearErrors();
  const problems = checks.filter(([, text]) => text);
  problems.forEach(([input, text]) => flag(input, text));
  if (problems.length) { problems[0][0].focus(); return; }

  let leaving = false;
  setBusy(form, true);
  try {
    const { response, data } = await post(endpoint, payload, () => roll(submitOf(form).firstElementChild, make(`${SPINNER}Slow connection, still trying...`)));

    if (response.ok) {
      if (onSuccess) { onSuccess(data); return; }
      leaving = true;
      await Promise.race([primeSidebarCache(), wait(2500)]);
      await leaveFor(LOGIN_REDIRECT_URL, submitOf(form));
      return;
    }
    if (response.status === 429) {
      setBusy(form, false);
      leaving = true; // the countdown owns the button now
      showTooMany(parseInt(response.headers.get("Retry-After"), 10));
      return;
    }
    if (onFailure && onFailure(response.status, data)) return;
    const message = data.message || "";
    const fields = fieldsFor(message);
    showError(errorEl, explain(response.status, message, view), fields);
    const last = fields[fields.length - 1];
    if (last) { last.focus(); last.select(); }
  } catch (error) {
    console.error(error);
    leaving = false;
    showError(errorEl, troubleText(error, view));
  } finally {
    if (!leaving) setBusy(form, false);
  }
}
function emailProblem(value) {
  if (!value) return "Enter your email.";
  return /^\S+@\S+\.\S+$/.test(value) ? "" : "This email doesn't look right.";
}

// =========================================================
// EMAIL STATES
//   mode "sent"       -> signup worked and the email went out
//   mode "failed"     -> account created, but the email didn't send
//   mode "unverified" -> tried to log in with an unverified email
// =========================================================
const RESEND_COOLDOWN_SECONDS = 60;
const VERIFY_PANEL_COPY = {
  sent: {
    title: "Check your email",
    prefix: "We sent a verification link to ",
    suffix: ".",
    hint: "Click the link in the email to verify your account and finish setting up StockLink.",
  },
  failed: {
    title: "Account created",
    prefix: "Your account is ready, but we couldn't send the verification email to ",
    suffix: ".",
    hint: "Press Resend below to try again.",
  },
  unverified: {
    title: "Verify your email",
    prefix: "Your email address ",
    suffix: " hasn't been verified yet.",
    hint: "Press Resend below and we'll send you a new link.",
  },
};

// Only the webmail sites listed here can become the "Open your email"
// button. The link is never built from user input.
const WEBMAIL_LINKS = {
  "gmail.com": "https://mail.google.com",
  "googlemail.com": "https://mail.google.com",
  "outlook.com": "https://outlook.live.com/mail",
  "hotmail.com": "https://outlook.live.com/mail",
  "live.com": "https://outlook.live.com/mail",
  "msn.com": "https://outlook.live.com/mail",
  "yahoo.com": "https://mail.yahoo.com",
  "icloud.com": "https://www.icloud.com/mail",
  "me.com": "https://www.icloud.com/mail",
  "proton.me": "https://mail.proton.me",
  "protonmail.com": "https://mail.proton.me",
};

// The address the panel is about. Resend uses this, not the form fields.
let pendingVerificationEmail = "";
let resendTimer = null;
const resendIcon = () => make('<svg class="again" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.500-5.800" /><path d="M20.500 3v4.500H16" /></svg>')[0];

// state: "success" | "warning" | "error"
function setResendMessage(text, state) {
  if (!text) { if (!resendMessage.hidden) fold(resendMessage, false); return; }
  resendMessage.textContent = text;
  resendMessage.dataset.state = state;
  fold(resendMessage, true);
}
function stopResendCountdown() { clearInterval(resendTimer); resendTimer = null; }
function resetResendButton() {
  resendButton.disabled = false;
  resendButton.classList.remove("is-sending");
  roll(resendButton.firstElementChild, [resendIcon(), "Resend verification email"]);
}
function startResendCountdown(seconds) {
  stopResendCountdown();
  let left = seconds;
  const words = document.createElement("span");
  const say = () => { words.textContent = `Resend again in ${left}s`; };
  say();
  resendButton.disabled = true;
  roll(resendButton.firstElementChild, [resendIcon(), words]);
  requestAnimationFrame(() => resendButton.classList.add("is-sending"));
  resendTimer = setInterval(() => {
    left -= 1;
    if (left <= 0) { stopResendCountdown(); resetResendButton(); } else say();
  }, 1000);
}
function updateOpenEmailButton(email) {
  const url = WEBMAIL_LINKS[(email.split("@")[1] || "").toLowerCase()];
  openEmailButton.classList.toggle("is-off", !url);
  if (url) openEmailButton.href = url; else openEmailButton.removeAttribute("href");
}

function showVerifyPanel(email, mode = "sent") {
  const copy = VERIFY_PANEL_COPY[mode] || VERIFY_PANEL_COPY.sent;
  pendingVerificationEmail = email;
  emailVerificationPanel.dataset.mode = VERIFY_PANEL_COPY[mode] ? mode : "sent";

  // Fresh panel: no old countdown or message from an earlier attempt.
  stopResendCountdown();
  resetResendButton();
  resendMessage.hidden = true;

  // Always textContent, never innerHTML: the address is user input.
  verificationTitle.textContent = copy.title;
  const strong = document.createElement("strong");
  strong.id = "verification-email";
  strong.textContent = email;
  emailVerificationPanel.querySelector(".verification-description").replaceChildren(copy.prefix, strong, copy.suffix);
  emailVerificationPanel.querySelector(".verification-hint").textContent = copy.hint;
  updateOpenEmailButton(email);

  emailVerificationPanel.classList.remove("is-playing");
  void emailVerificationPanel.offsetWidth; // so the envelope draws itself again
  emailVerificationPanel.classList.add("is-playing");
  setView("verify");
}
byId("verification-back").addEventListener("click", () => setView("login"));

resendButton.addEventListener("click", async () => {
  if (!pendingVerificationEmail) return;
  setResendMessage("");
  startResendCountdown(RESEND_COOLDOWN_SECONDS); // right away, before the server answers
  const giveBack = (text, state) => { stopResendCountdown(); resetResendButton(); setResendMessage(text, state); };
  try {
    const { response } = await post("/auth/resend-verification", { email: pendingVerificationEmail });
    if (response.ok) { setResendMessage("A new verification email is on its way. If it doesn't arrive in a minute, check your spam folder.", "success"); return; }
    if (response.status === 429) { giveBack("Too many tries. Please wait a little while and try again.", "warning"); return; }
    giveBack("Couldn't send the email. Please try again.", "error");
  } catch (error) {
    console.error(error);
    giveBack("Couldn't send the email. Please try again.", "error");
  }
});

// =========================================================
// THE THREE FORMS
// =========================================================
ownerForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const email = ownerEmailInput.value.trim();
  handleAuth({
    form: ownerForm,
    endpoint: "/auth/login",
    payload: { email, password: ownerPasswordInput.value },
    errorEl: ownerErrorMessage,
    checks: [[ownerEmailInput, emailProblem(email)], [ownerPasswordInput, ownerPasswordInput.value ? "" : "Enter your password."]],
    fieldsFor: (message) => (/invalid/i.test(message) ? [ownerEmailInput, ownerPasswordInput] : []),
    // Right password, but the email isn't verified yet: offer a new link.
    onFailure: (status, data) => {
      if (data.code !== "EMAIL_NOT_VERIFIED") return false;
      showVerifyPanel(email.toLowerCase(), "unverified");
      return true;
    },
  });
});

signupForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = signupNameInput.value.trim();
  const email = signupEmailInput.value.trim();
  const password = signupPasswordInput.value;
  const strong = passwordIsStrong(password);
  handleAuth({
    form: signupForm,
    endpoint: "/auth/signup",
    payload: { name, email, password },
    errorEl: signupErrorMessage,
    checks: [[signupNameInput, name ? "" : "Give your store a name."], [signupEmailInput, emailProblem(email)], [signupPasswordInput, strong ? "" : "Your password still needs the points below."]],
    fieldsFor: (message) => [/name/i.test(message) && signupNameInput, /email/i.test(message) && signupEmailInput, /password|weak/i.test(message) && signupPasswordInput].filter(Boolean),
    // The store exists but isn't logged in until the email is verified.
    // emailSent === false: the store was created but the email failed.
    onSuccess: (data) => showVerifyPanel(email.toLowerCase(), data.emailSent === false ? "failed" : "sent"),
  });
  passwordRulesList.classList.toggle("has-error", !strong);
});

staffForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const username = staffUsernameInput.value.trim();
  handleAuth({
    form: staffForm,
    endpoint: "/staff/login",
    payload: { username, password: staffPasswordInput.value },
    errorEl: staffErrorMessage,
    checks: [[staffUsernameInput, username ? "" : "Enter your username."], [staffPasswordInput, staffPasswordInput.value ? "" : "Enter your password."]],
    fieldsFor: (message) => (/invalid|could not accept/i.test(message) ? [staffUsernameInput, staffPasswordInput] : []),
  });
});

// =========================================================
// FORGOT PASSWORD
// There is no reset email yet, so this says who can help.
// =========================================================
const helpContact = byId("help-contact");
function openHelp() {
  const isStaff = currentView === "staff";
  byId("help-text").textContent = isStaff ? "Your store owner can set a new one for you, from the Staff page." : "Send us a message from the email you signed up with, and we'll help you get back in.";
  helpContact.hidden = isStaff;
  helpModal.showModal();
  if (lessMotion.matches) return;
  helpModal.animate([{ transform: "translateY(70vh) rotate(3deg)" }, { transform: "none" }], { duration: 560, easing: SPRING });
  helpModal.querySelector(".help-key").animate([{ transform: "rotate(-50deg) scale(0.4)" }, { transform: "none" }], { duration: 700, delay: 120, easing: SPRING, fill: "backwards" });
}
let helpClosing = false;
async function closeHelp() {
  if (helpClosing) return;
  helpClosing = true;
  if (!lessMotion.matches) {
    helpModal.animate([{ transform: "none" }, { transform: "translateY(80vh) rotate(-3deg)" }], { duration: 320, easing: "cubic-bezier(0.5, 0, 0.9, 0.5)", fill: "forwards" });
    await wait(300);
  }
  helpModal.close();
  helpModal.getAnimations().forEach((a) => a.cancel());
  helpClosing = false;
}
document.querySelectorAll("[data-forgot]").forEach((button) => button.addEventListener("click", openHelp));
helpModal.addEventListener("cancel", (event) => { event.preventDefault(); closeHelp(); });
helpModal.addEventListener("click", (event) => { if (event.target === helpModal || event.target.closest("[data-close]")) closeHelp(); });

// =========================================================
// START
// ?view=signup opens "Create your store" (links from the website)
// =========================================================
startGoogle();
renderPasswordRules();
let startAs = "login";
try { if (localStorage.getItem("loginAs") === "staff") startAs = "staff"; } catch (error) { }
if (new URLSearchParams(window.location.search).get("view") === "signup") startAs = "signup";
setView(startAs, { focus: matchMedia("(hover: hover) and (pointer: fine)").matches }); // ready to type, without opening a phone's keyboard
// Someone pressed the button before this script arrived: do it now.
const early = document.querySelector("form[data-waiting]:not(.is-hidden)");
if (early) early.requestSubmit();
document.querySelectorAll("form[data-waiting]").forEach((form) => delete form.dataset.waiting);
