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
      return { ok: false, error: json.error || "Couldn't save the photo tags." };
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

    const tag = image.tag ?? null;
    if (JSON.stringify(tag) === JSON.stringify(image.oldTag ?? null)) continue;

    const result = await updateTag(image.id, tag);
    if (!result.ok) return result;

    // The server has it now: a second Save doesn't send it again.
    image.oldTag = tag;
  }

  return { ok: true };
}

function htmlForDropDown(imageTag) {



  const options = [...formState.variants.values()]
    .map((variant) => {
      const isSelected = JSON.stringify(imageTag) === JSON.stringify(variant.options);

      const label = Object.values(variant.options).join(" · ");
      return `<option class = "image-tag-option" value="${escapeHtml(variant.key)}" ${isSelected ? "selected" : ""}>${escapeHtml(label)}</option>`;
    })
    .join("");

  return `
    <select class="image-tag-select">
      <option class = "image-tag-option" value="" >No tag</option>
      ${options}
    </select>
  `;

}