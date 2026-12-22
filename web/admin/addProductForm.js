// Sends the product and returns what the backend answered, plus `ok`
// (true for 2xx): { ok: true, ...product } or { ok: false, error, code?, sku? }.
// No toasts here - the click handler decides what the user sees.
async function productsFetching(data) {
  const response = await fetch(editMode ? `${API_BASE}/${productId}` : `${API_BASE}`, {
    method: editMode ? "PUT" : "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

  // An error page that isn't JSON (e.g. a proxy error) shouldn't throw here.
  const answer = await response.json().catch(() => ({}));

  return { ...answer, ok: response.ok };
}

// The product is saved: from here on this page edits THAT product. Called
// before the photo steps, so if one of them fails, the next Save updates the
// product instead of creating it a second time.
function adoptSavedProduct(saved) {
  if (!editMode) {
    editMode = true;
    productId = saved.id;
    const url = new URL(window.location.href);
    url.searchParams.set("id", saved.id);
    window.history.replaceState({}, "", url);
    showEditModeButtons();
  }

  // New variants got their id and SKU from the server. Without the id, the
  // next Save would delete them and create them again.
  const fields = getOrderedFields();
  const savedByKey = new Map(
    (saved.variants || []).map((variant) => [makeVariantKey(variant.options, fields), variant])
  );
  formState.variants.forEach((row) => {
    const variant = savedByKey.get(makeVariantKey(row.options, fields));
    if (!variant) return;
    row.id = variant.id;
    row.sku = variant.sku ?? "";
  });
}

// Everything about the photos, in order. Stops at the first step that fails.
async function savePhotos() {
  const steps = [
    saveImageTags,
    () => updateImages(productId),
    deleteRemovedImages,
    // The cover is always kept first. No photos: setCoverImage gets
    // undefined and sends nothing.
    () => setCoverImage(formState.images[0]),
    () => saveImageOrder(productId),
  ];

  for (const step of steps) {
    const result = await step();
    if (!result.ok) return result;
  }
  return { ok: true };
}

saveProductButton.addEventListener("click", async () => {

  // Previously nothing stopped a double-click (or an impatient re-click on
  // a slow connection) from firing two concurrent saves - either two
  // duplicate products, or two overlapping updates racing each other.
  saveProductButton.disabled = true;
  const isNew = !editMode;
  saveProductButton.textContent = isNew ? "Saving..." : "Updating...";

  try {
    const body = buildFetchBody();
    if (!body) return;
    const saved = await productsFetching(body);
    if (!saved.ok) {
      if (saved.code === "SKU_TAKEN") {
        return showToast(`SKU "${saved.sku}" is already used by another product.`, "error");
      }
      return showToast(saved.error || (isNew ? "Failed to save product" : "Failed to update product"), "error");
    }

    adoptSavedProduct(saved);
    saveProductButton.textContent = "Updating...";

    const photos = await savePhotos();
    if (!photos.ok) {
      refresh(); // shows the SKUs the server picked
      return showToast(`The product was saved, but not all of its photos: ${photos.error}`, "error");
    }

    showToast(isNew ? "Product saved successfully." : "Product updated successfully.", "success");
    await loadProductForEdit();
  } catch (error) {
    console.error("SAVE ERROR:", error);
    showToast(isNew ? "Failed to save product" : "Failed to update product", "error");
  } finally {
    saveProductButton.disabled = false;
    saveProductButton.textContent = editMode ? "Update Product" : "Save Product";
  }
});

function updateDescriptionCount() {
  descriptionCount.textContent = `${descriptionInput.value.length} / 300`;
}
descriptionInput.addEventListener("input", updateDescriptionCount);

// --- Reset button: ask first, then clear the form ---
const resetFormModal = document.getElementById("reset-form-modal");

function formHasWork() {
  return Boolean(
    productNameInput.value.trim() ||
    brandSearchInput.value.trim() ||
    warrantyInput.value.trim() ||
    descriptionInput.value.trim() ||
    featuredCheckBox.checked ||
    formState.category,
  );
}

function closeResetFormModal() {
  resetFormModal.classList.remove("active");
}

resetProductButton.addEventListener("click", () => {
  // Add mode with nothing filled in: nothing to lose, so no need to ask.
  // (Edit mode always asks: the button discards changes there.)
  if (!editMode && !formHasWork()) return;
  resetFormModal.classList.add("active");
});

document.getElementById("reset-form-confirm").addEventListener("click", () => {
  closeResetFormModal();
  if (editMode) {
    // Edit mode: go back to the product as it was last saved.
    loadProductForEdit();
    showToast("Changes discarded.", "success");
    return;
  }
  resetProductForm();
  showToast("Form cleared.", "success");
});
document.getElementById("reset-form-cancel").addEventListener("click", closeResetFormModal);
resetFormModal.addEventListener("click", (event) => {
  if (event.target === resetFormModal) closeResetFormModal();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && resetFormModal.classList.contains("active")) closeResetFormModal();
});

// Empties the page for the next product.
function resetProductForm() {
  // Basics
  productNameInput.value = "";
  brandSearchInput.value = "";
  brandOption.value = "";
  selectedBrand = "";
  warrantyInput.value = "";
  descriptionInput.value = "";
  featuredCheckBox.checked = false;

  // Category, selections and variants: setCategory(null) already clears
  // the category (and its hidden input and search text), selections,
  // variants and deleted variants, removes the field pickers and redraws.
  setCategory(null);

  // Images (for the gallery, Phase 5)
  formState.images = [];
  formState.deleteImagesId = [];
  formState.specifications = {};
  formState.optionSchema = {};
  renderSelectedImages(); // clear the cards from the page too

  // Let anything listening (counters, the brand picker) see the empty values.
  [productNameInput, descriptionInput, warrantyInput].forEach((input) =>
    input.dispatchEvent(new Event("input")),
  );
  brandOption.dispatchEvent(new Event("change"));

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function buildFetchBody() {
  if (!validateProductField(productNameInput.value)) {
    return showToast(`The product name is missing.`, "error")
  }
  if (!validateProductField(brandSearchInput.value)) {
    return showToast(`This product brand is missing.`, "error")
  }
  if (!formState.category) {
    return showToast(`This product category is missing.`, "error")
  }
  const variants = buildVariantsShape();

  if (!variants) {
    return;
  }

  return {
    name: productNameInput.value,
    brand: brandSearchInput.value,
    categoryId: formState.category.id,
    description: descriptionInput.value,
    warranty: warrantyInput.value,
    specifications: formState.specifications,
    optionSchema: formState.optionSchema,
    featured: featuredCheckBox.checked,
    variants: variants,
  }
}

function buildVariantsShape() {
  const newVariants = [...formState.variants.values()].map((variant) => {
    return {
      options: variant.options,
      buyingPrice: variant.buyingPrice,
      price: Number(variant.price),
      stock: Number(variant.stock),
      sku: variant.sku,
      id: variant?.id,
    };
  });


  if (newVariants.length === 0) {
    showToast("Add at least one variant.", "error")
    return false;
  }

  for (const variant of newVariants) {
    if (!Number.isFinite(variant.price) || variant.price <= 0) {
      showToast("A variant price could not be 0 or less.", "error")
      return false;
    }
    if (!Number.isInteger(variant.stock) || variant.stock < 0) {
      showToast("A variant stock could not be less than 0.", "error")
      return false;
    }

  }

  return newVariants;
}

function validateProductField(field) {
  if (typeof field !== "string" || field.trim().length === 0) {
    return false;
  }
  return true;

}