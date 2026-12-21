// =========================================================
// GUIDE TOUR (the "?" walkthrough)
// =========================================================
// Dims the page and moves a highlight from one element to the next, with a
// small card beside it saying what that element is for.
//
//   startGuideTour([
//     { target: "#category-name-input", title: "…", text: "…" },
//     { target: () => someElement,       title: "…", text: "…" },
//   ]);
//
// - target: a CSS selector, an element, or a function returning one.
//   Steps whose element is missing or hidden are skipped.
// - enterNext: true makes Enter in the step's text box go to the next step
//   (for boxes where Enter would otherwise submit a form).
// - The highlighted element stays usable (click into it, type in it);
//   everything else is blocked until the tour ends.
// - A step about a text box puts the cursor in it (not on touch screens).
// - Keys: Esc closes, → next, ← back (not while typing in a text box,
//   where the arrows move the cursor). Tab moves between the text box and
//   the card's buttons. Enter/Space press the focused button.
// - Plain script (no module): exposes window.startGuideTour.
// Styles: "GUIDE TOUR" section in shared.css.

(function () {
  const PAD = 6; // space between the element and the highlight's edge
  const GAP = 14; // space between the highlight and the card
  const MARGIN = 12; // the card never touches the window edge

  let tour = null; // { steps, index, els, onEnd, returnFocus }

  function resolveTarget(step) {
    const t = typeof step.target === "function" ? step.target() : step.target;
    const el = typeof t === "string" ? document.querySelector(t) : t;
    // offsetParent is null for display:none (and its children)
    return el && (el.offsetParent || el.getClientRects().length) ? el : null;
  }

  function buildElements() {
    const blocker = document.createElement("div");
    blocker.className = "tour-blocker"; // swallows clicks outside the card

    const spotlight = document.createElement("div");
    spotlight.className = "tour-spotlight";

    const card = document.createElement("div");
    card.className = "tour-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", "tour-card-title");
    card.innerHTML = `
      <div class="tour-card-top">
        <span class="tour-card-count"></span>
        <button type="button" class="tour-card-close" aria-label="Close the guide">
          <i class="fa-solid fa-xmark" aria-hidden="true"></i>
        </button>
      </div>
      <h3 class="tour-card-title" id="tour-card-title"></h3>
      <p class="tour-card-text"></p>
      <div class="tour-card-actions">
        <div class="tour-card-dots" aria-hidden="true"></div>
        <button type="button" class="tour-card-back">Back</button>
        <button type="button" class="tour-card-next">Next</button>
      </div>`;

    card.querySelector(".tour-card-close").addEventListener("click", endGuideTour);
    card.querySelector(".tour-card-back").addEventListener("click", () => go(-1));
    card.querySelector(".tour-card-next").addEventListener("click", () => go(1));

    document.body.append(blocker, spotlight, card);
    return { blocker, spotlight, card };
  }

  // Index of the next step (in `direction`) whose element is on screen.
  function findStep(from, direction) {
    for (let i = from; i >= 0 && i < tour.steps.length; i += direction) {
      if (resolveTarget(tour.steps[i])) return i;
    }
    return -1;
  }

  function go(direction) {
    const next = findStep(tour.index + direction, direction);
    if (next === -1) {
      if (direction > 0) endGuideTour(); // past the last step = done
      return;
    }
    tour.index = next;
    render();
  }

  function render() {
    const { card } = tour.els;
    const step = tour.steps[tour.index];
    const visibleSteps = tour.steps.filter((s) => resolveTarget(s));
    const position = visibleSteps.indexOf(step) + 1;
    const isLast = findStep(tour.index + 1, 1) === -1;
    const isFirst = findStep(tour.index - 1, -1) === -1;

    card.querySelector(".tour-card-count").textContent = `${position} of ${visibleSteps.length}`;
    card.querySelector(".tour-card-title").textContent = step.title;
    card.querySelector(".tour-card-text").textContent = step.text;
    card.querySelector(".tour-card-back").hidden = isFirst;
    card.querySelector(".tour-card-next").textContent = isLast ? "Done" : "Next";
    card.querySelector(".tour-card-dots").innerHTML = visibleSteps
      .map((s) => `<span class="${s === step ? "is-active" : ""}"></span>`)
      .join("");

    const target = resolveTarget(step);
    // bring it into view inside whatever scrolls (e.g. a modal's body)
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
    place();

    // A step about a text box puts the cursor in it, ready to type. On
    // touch screens that would pop up the on-screen keyboard every step,
    // so there (and on steps without a text box) Next gets the focus.
    const field = textFieldIn(target);
    const isTouch = window.matchMedia?.("(pointer: coarse)").matches;
    (field && !isTouch ? field : card.querySelector(".tour-card-next")).focus({ preventScroll: true });
  }

  // The highlighted element itself if it's a text box, else the first one inside it.
  function textFieldIn(element) {
    if (!element) return null;
    if (isTypingIn(element)) return element;
    return [...element.querySelectorAll("input, textarea, [contenteditable='true']")].find(
      (el) => isTypingIn(el) && !el.disabled && el.getClientRects().length,
    ) || null;
  }

  // Tab only moves between the highlighted text box (if any) and the card's
  // buttons, instead of wandering into the blocked page behind.
  function trapTab(event) {
    const { card } = tour.els;
    const field = textFieldIn(resolveTarget(tour.steps[tour.index]));
    const stops = [
      field,
      ...[...card.querySelectorAll("button")].filter((b) => !b.hidden),
    ].filter(Boolean);
    // order: text box -> Next -> Back -> close, then round again
    const next = card.querySelector(".tour-card-next");
    const ordered = [field, next, ...stops.filter((s) => s !== field && s !== next)].filter(Boolean);

    const current = ordered.indexOf(document.activeElement);
    const step = event.shiftKey ? -1 : 1;
    const to = ordered[(current + step + ordered.length) % ordered.length] || next;
    event.preventDefault();
    to.focus({ preventScroll: true });
  }

  // Puts the highlight on the element and the card next to it: right, then
  // left, then below, then above - the first side where it fits.
  function place() {
    if (!tour) return;
    const target = resolveTarget(tour.steps[tour.index]);
    if (!target) return;

    const { spotlight, card } = tour.els;
    const r = target.getBoundingClientRect();
    const box = {
      top: r.top - PAD,
      left: r.left - PAD,
      width: r.width + PAD * 2,
      height: r.height + PAD * 2,
    };
    Object.assign(spotlight.style, {
      top: `${box.top}px`,
      left: `${box.left}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    });

    // Cut a hole in the click blocker over the highlighted element, so it
    // can be clicked and typed in; everything else stays blocked.
    const x1 = box.left;
    const y1 = box.top;
    const x2 = box.left + box.width;
    const y2 = box.top + box.height;
    tour.els.blocker.style.clipPath =
      `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ` +
      `${x1}px ${y1}px, ${x2}px ${y1}px, ${x2}px ${y2}px, ${x1}px ${y2}px, ${x1}px ${y1}px)`;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    const fits = (top, left) =>
      top >= MARGIN && left >= MARGIN && top + ch <= vh - MARGIN && left + cw <= vw - MARGIN;
    const clampTop = (top) => Math.min(Math.max(top, MARGIN), vh - ch - MARGIN);
    const clampLeft = (left) => Math.min(Math.max(left, MARGIN), vw - cw - MARGIN);

    const options = [
      { side: "right", top: clampTop(box.top), left: box.left + box.width + GAP },
      { side: "left", top: clampTop(box.top), left: box.left - GAP - cw },
      { side: "bottom", top: box.top + box.height + GAP, left: clampLeft(box.left) },
      { side: "top", top: box.top - GAP - ch, left: clampLeft(box.left) },
    ];
    const choice =
      options.find((o) => fits(o.top, o.left)) ||
      // nowhere fits (small screen): pin it to the bottom of the window
      { side: "none", top: vh - ch - MARGIN, left: clampLeft(box.left) };

    card.style.top = `${choice.top}px`;
    card.style.left = `${choice.left}px`;
    card.dataset.side = choice.side;
  }

  let frame = 0;
  function onViewportChange() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(place);
  }

  function isTypingIn(element) {
    return (
      element instanceof HTMLElement &&
      (element.isContentEditable ||
        element.tagName === "TEXTAREA" ||
        (element.tagName === "INPUT" && !["radio", "checkbox", "button", "submit", "file"].includes(element.type)))
    );
  }

  function onKey(event) {
    if (!tour) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation(); // don't also close the modal underneath
      endGuideTour();
      return;
    }
    if (event.key === "Tab") {
      trapTab(event);
      return;
    }
    // Steps marked { enterNext: true }: Enter in their text box goes to the
    // next step instead of whatever Enter normally does there (e.g. the
    // browser submitting the form). Other boxes keep their own Enter.
    const step = tour.steps[tour.index];
    if (event.key === "Enter" && step.enterNext && isTypingIn(event.target)) {
      event.preventDefault();
      event.stopPropagation();
      go(1);
      return;
    }
    // in a text box the arrows move the cursor, not the tour
    if (isTypingIn(event.target)) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      go(1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      go(-1);
    }
  }

  function startGuideTour(steps, { onEnd } = {}) {
    if (tour) endGuideTour();
    tour = { steps, index: 0, els: null, onEnd, returnFocus: document.activeElement };

    const first = findStep(0, 1);
    if (first === -1) {
      tour = null;
      return;
    }
    tour.index = first;
    tour.els = buildElements();
    document.documentElement.classList.add("tour-active");

    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true); // any scrolling box
    document.addEventListener("keydown", onKey, true); // before the modal's Esc

    render();

    // Fade in: the dimming first, then the card eases up into place.
    if (!reducedMotion()) {
      tour.els.spotlight.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing: "ease-out" });
      tour.els.card.animate(
        [
          { opacity: 0, transform: "translateY(8px) scale(0.98)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 260, delay: 90, easing: "cubic-bezier(.2,.7,.3,1)", fill: "backwards" },
      );
    }
  }

  function reducedMotion() {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  }

  function endGuideTour() {
    if (!tour) return;
    const { els, onEnd, returnFocus } = tour;
    tour = null;

    window.removeEventListener("resize", onViewportChange);
    window.removeEventListener("scroll", onViewportChange, true);
    document.removeEventListener("keydown", onKey, true);
    document.documentElement.classList.remove("tour-active");

    // The page is usable again right away; the tour just fades out on top.
    els.blocker.remove();
    if (reducedMotion() || !els.card.animate) {
      els.spotlight.remove();
      els.card.remove();
    } else {
      const fade = { duration: 160, easing: "ease-in", fill: "forwards" };
      els.card.style.pointerEvents = "none";
      els.card.animate([{ opacity: 1 }, { opacity: 0, transform: "translateY(4px)" }], fade);
      els.spotlight
        .animate([{ opacity: 1 }, { opacity: 0 }], fade)
        .finished.catch(() => {})
        .then(() => {
          els.spotlight.remove();
          els.card.remove();
        });
    }

    returnFocus?.focus?.({ preventScroll: true });
    onEnd?.();
  }

  window.startGuideTour = startGuideTour;
  window.endGuideTour = endGuideTour;
})();
