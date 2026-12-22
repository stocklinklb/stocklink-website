// Photo tags (add-product page).
// A tag links a photo to the variant values it shows: { "<fieldId>": "<value>" },
// or null for a general photo.
// Each photo card has an empty <div class="image-tags"> under the photo
// (see renderSelectedImages in color-images.js) to put the tags in.


document.addEventListener("change", (e) => {
  if (!e.target.classList.contains("image-tag-select")) return;
  const localId = e?.target?.closest(".image-tags").dataset.localId;

  // your part: find the photo, find the variant, set image.tag

  const image = formState.images.find((image) => image.localId === localId);

  const key = e.target.value;
  image.tag = key ? Object.fromEntries(JSON.parse(key)) : null;


});


// The tag as the variants on screen allow it. A value the product no longer
// has leaves the tag; image.tag itself isn't touched, so selecting the value
// again brings the tag back. This is what's shown and what Save sends.
function currentTag(image) {
  if (!image.tag) return null;

  const variants = [...formState.variants.values()];
  const hasValue = (variant, [fieldId, value]) =>
    String(variant.options[fieldId] ?? "") === String(value);

  const entries = Object.entries(image.tag).filter((entry) =>
    variants.some((variant) => hasValue(variant, entry))
  );
  // One variant has to match the whole tag (the backend checks the same)
  const isSold = variants.some((variant) => entries.every((entry) => hasValue(variant, entry)));

  return entries.length > 0 && isSold ? Object.fromEntries(entries) : null;
}

// Sends one photo's tag (null = no tag). Returns { ok: true } or { ok: false, error }.
async function updateTag(imageId, tag) {
  try {
    const response = await fetch(`${API_ROOT}/upload/product-images/${imageId}/tag`, {
      method: "PUT",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ tag }), // the route reads req.body.tag
    });

    if (!response.ok) {
      const json = await response.json().catch(() => ({}));
      return { ok: false, error: json.error || json.message || "Couldn't save the photo tags." };
    }
    return { ok: true };
  } catch (error) {
    console.error("Failed to save a photo tag:", error);
    return { ok: false, error: "Couldn't save the photo tags." };
  }
}

// Sends the tags of the saved photos whose tag changed since the product was
// loaded (tag = on screen, oldTag = on the server), one request each.
// Save calls it BEFORE updateImages: after it, the new photos are "existing"
// too, and their tag was already sent with the upload.
async function saveImageTags() {
  for (const image of formState.images) {
    if (!image.existing) continue;

    const tag = currentTag(image);
    if (JSON.stringify(tag) === JSON.stringify(image.oldTag ?? null)) continue;

    const result = await updateTag(image.id, tag);
    if (!result.ok) return result;

    // The server has it now: a second Save doesn't send it again.
    image.oldTag = tag;
  }

  return { ok: true };
}

function htmlForDropDown(imageTag) {



  // A tag with only some of the fields (e.g. just 128GB) fits several variants,
  // so it's none of the options below: give it its own.
  const isOneVariant = [...formState.variants.values()].some(
    (variant) => JSON.stringify(variant.options) === JSON.stringify(imageTag)
  );
  const partialOption = imageTag && !isOneVariant
    ? `<option class = "image-tag-option" value="${escapeHtml(JSON.stringify(Object.entries(imageTag)))}" selected>All ${escapeHtml(Object.values(imageTag).join(" · "))}</option>`
    : "";

  const options = [...formState.variants.values()]
    .map((variant) => {
      const isSelected = JSON.stringify(imageTag) === JSON.stringify(variant.options);

      const label = Object.values(variant.options).join(" · ");
      return `<option class = "image-tag-option" value="${escapeHtml(variant.key)}" ${isSelected ? "selected" : ""}>${escapeHtml(label)}</option>`;
    })
    .join("");

  return `
    <select class="image-tag-select" aria-label="Variant this photo shows">
      <button><selectedcontent></selectedcontent></button>
      <option class = "image-tag-option" value="" >All variants</option>
      ${partialOption}
      ${options}
    </select>
  `;

}

// ---- Room for the open list ----
// The list always opens under its dropdown (add-product.css). Near the bottom
// of the window there may be no room for it, so:
//   1. before it opens, its height is set to what can fit, counting how far
//      the page can still scroll. The rest scrolls inside the list.
//   2. once it's open, the page scrolls down just enough to show it.
// Browsers that show their own list (no base-select) don't need this.
const TAG_LIST_MAX_HEIGHT = 264;
const TAG_LIST_MARGIN = 12; // space kept above and below the list

if (CSS.supports("appearance", "base-select")) {
  const roomBelow = (select) =>
    window.innerHeight - select.getBoundingClientRect().bottom - TAG_LIST_MARGIN;

  const setListHeight = (e) => {
    const select = e.target.closest?.(".image-tag-select");
    if (!select || select.matches(":open")) return;
    const page = document.documentElement;
    const canScroll = page.scrollHeight - window.innerHeight - window.scrollY;
    const height = Math.min(TAG_LIST_MAX_HEIGHT, roomBelow(select) + canScroll);
    select.style.setProperty("--tag-list-height", `${Math.max(height, 80)}px`);
  };

  const scrollToShowList = (e) => {
    const select = e.target.closest?.(".image-tag-select");
    if (!select?.matches(":open")) return;
    // 36px per option + the list's padding and border
    const listHeight = Math.min(
      parseFloat(select.style.getPropertyValue("--tag-list-height")) || TAG_LIST_MAX_HEIGHT,
      select.options.length * 36 + 12,
    );
    const missing = listHeight - roomBelow(select);
    if (missing > 0) {
      window.scrollBy({ top: missing, behavior: prefersLessMotion() ? "auto" : "smooth" });
    }
  };

  document.addEventListener("pointerdown", setListHeight);
  document.addEventListener("keydown", setListHeight);
  // click / keyup: after the mouse button is released, so the moving page
  // can't put an option under the pointer and pick it by accident.
  document.addEventListener("click", scrollToShowList);
  document.addEventListener("keyup", scrollToShowList);
}

// The "?" next to Product Photos: walks through the photo section
// (guide-tour.js). Always 4 steps: with no photos yet, the two about a photo
// point at the empty box and say what will be there.
document.getElementById("images-help").addEventListener("click", () => {
  const hasPhotos = formState.images.length > 0;

  startGuideTour([
    {
      target: ".image-upload-bar",
      title: "Add photos",
      text: "Click \"Choose Images\". You can also skip photos and add them later.",
    },
    {
      target: hasPhotos ? ".image-card .image-photo" : ".selected-images",
      title: "Main photo",
      text: hasPhotos
        ? "This is the photo people see first. To use another one, click its star."
        : "Your photos show up here. The first one is what people see first. To use another one, click its star.",
    },
    {
      target: hasPhotos ? ".image-card .image-tag-select" : ".selected-images",
      title: "What's in the photo?",
      text: hasPhotos
        ? "Only the black one? Pick black here. If it fits all of them, leave \"All variants\"."
        : "Each photo has a list under it. Only the black one? Pick black there. If it fits all of them, leave \"All variants\".",
    },
    {
      target: "#save-product-btn",
      title: "Save",
      text: "Click here when you're done. Your photos are saved with the product.",
    },
  ]);
});
