// Sends the product and returns what the backend answered, plus `ok`
// (true for 2xx): { ok: true, ...product } or { ok: false, error, code?, sku? }.
// No toasts here - the click handler decides what the user sees.
async function productsFetching(data) {
  const response = await fetch(`${API_BASE}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

  // An error page that isn't JSON (e.g. a proxy error) shouldn't throw here.
  const answer = await response.json().catch(() => ({}));

  return { ...answer, ok: response.ok };
}

saveProductButton.addEventListener("click", async () => {

  // Previously nothing stopped a double-click (or an impatient re-click on
  // a slow connection) from firing two concurrent saves - either two
  // duplicate products, or two overlapping updates racing each other.
  saveProductButton.disabled = true;
  const originalText = saveProductButton.textContent;
  saveProductButton.textContent = "Saving...";

  try {
    const body = buildFetchBody();
    if (!body) return;
    const fetching = await productsFetching(body);
    console.log(fetching);
    if (!fetching.ok) {
      if (fetching.code === "SKU_TAKEN") {
        return showToast(`SKU "${fetching.sku}" is already used by another product.`, "error");
      }
      return showToast(fetching.error || "Failed to save product", "error");
    }

    showToast("Product saved successfully.", "success");
    // Only reset if the save actually succeeded.
  } catch (error) {
    console.error("SAVE ERROR:", error);
    showToast("Failed to save product", "error");
  } finally {
    saveProductButton.disabled = false;
    saveProductButton.textContent = originalText;
  }
});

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
    specifications: {},
    optionSchema: {},
    featured: featuredCheckBox.checked,
    variants: variants,
  }
}

function buildVariantsShape() {
  const newVariants = [...formState.variants.values()].map((variant) => {
    return {
      options: variant.options,
      price: Number(variant.price),
      stock: Number(variant.stock),
      sku: variant.sku,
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