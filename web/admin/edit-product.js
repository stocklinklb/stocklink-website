if (editMode) {
  showEditModeButtons();
  loadProductForEdit();
}

// Also called after a new product's first save (addProductForm.js)
function showEditModeButtons() {
  // The button says what it will do: this page updates a product.
  saveProductButton.textContent = "Update Product";
  // Reset becomes "Discard changes": it reloads the saved product instead
  // of emptying the form (handled in addProductForm.js).
  resetProductButton.textContent = "Discard changes";
  document.getElementById("reset-form-title").textContent = "Discard your changes?";
  document.getElementById("reset-form-text").textContent =
    "Everything goes back to how this product was last saved.";
  document.getElementById("reset-form-confirm").textContent = "Discard";
}

async function loadProductForEdit() {
  const response = await fetch(`${API_ROOT}/products/${productId}`, {
    method: "GET",
    credentials: "include",
  })


  if (!response.ok) {
    showToast("Couldn't load edit mode, try again later", "error")
    return
  }

  const data = await response.json();
  await categoriesLoaded;

  renderEditMode(data);
}

function renderEditMode(data) {
  const neededCategory = categories.find((category) => category.id === data.categoryId);
  if (!neededCategory) {
    showToast("This product's category couldn't be found.", "error");
  }
  // Clears selections/variants and draws the category's field pickers.
  const imagesfromBackdn = data.productImages.map((image) => { return { ...image, oldTag: image.tag, existing: true, localId: makeLocalId() } })

  // The server keeps the cover flag and the order separately, so the cover
  // can come back in any slot. Put it first, like setCoverImage does.
  const coverIndex = imagesfromBackdn.findIndex((image) => image.isCover);
  if (coverIndex > 0) {
    const [cover] = imagesfromBackdn.splice(coverIndex, 1);
    imagesfromBackdn.unshift(cover);
  }
  formState.images = imagesfromBackdn;
  // Fresh load (first open or Discard): nothing is queued for deletion.
  formState.deleteImagesId = [];
  formState.savedPhotoIds = imagesfromBackdn.map((image) => image.id);
  formState.savedCoverId = imagesfromBackdn.find((image) => image.isCover)?.id ?? null;
  formState.specifications = data.specifications ?? {};
  formState.optionSchema = data.optionSchema ?? {};

  renderSelectedImages();
  setCategory(neededCategory && withDeletedFields(neededCategory, data));

  productNameInput.value = data.name ?? "";
  brandSearchInput.value = data.brand ?? "";
  brandOption.value = data.brand ?? "";
  selectedBrand = data.brand ?? "";
  warrantyInput.value = data.warranty ?? "";
  descriptionInput.value = data.description ?? "";
  featuredCheckBox.checked = !!data.featured;
  updateDescriptionCount();

  if (!neededCategory) return;

  fillVariantsForEdit(data.variants || []);
}

// The category plus its deleted (archived) fields that this product's variants
// still use, so their values are shown and saved back instead of being lost.
function withDeletedFields(category, data) {
  const deletedFields = (data.fields || [])
    .filter((field) => field.archived)
    .map((field) => {
      const used = (data.variants || [])
        .map((variant) => variant.options?.[field.id])
        .filter((value) => value !== undefined && value !== null && value !== "");
      return { ...field, type: "SELECT", values: [...new Set(used)] };
    })
    .filter((field) => field.values.length > 0);

  return { ...category, fields: [...category.fields, ...deletedFields] };
}

// Puts the saved variants back into the page state the same way the page
// builds them itself, then lets refresh() draw them:
//   1. formState.selections = every value each field uses (no repeats)
//   2. formState.variants   = Map keyed exactly like refresh() keys rows,
//                             holding the saved id / sku / price / stock
// refresh() then finds every key already there and keeps those rows as is.
function fillVariantsForEdit(savedVariants) {
  const fields = getOrderedFields(); // same order refresh() uses

  // 1. Selections, field by field, in the order the values first appear
  const selections = {};
  savedVariants.forEach((variant) => {
    fields.forEach((field) => {
      const value = variant.options?.[field.id];
      if (value === undefined || value === null || value === "") return;
      selections[field.id] ??= [];
      if (!selections[field.id].includes(value)) selections[field.id].push(value);
    });
  });
  // The backend returns variants in no fixed order, so put each field's
  // values in the category's own order (unknown values last), or the
  // table's row order would change from one load to the next.
  fields.forEach((field) => {
    if (!selections[field.id]) return;
    const order = Array.isArray(field.values) ? field.values : [];
    const rank = (value) => (order.includes(value) ? order.indexOf(value) : order.length);
    selections[field.id].sort((a, b) => rank(a) - rank(b));
  });
  formState.selections = selections;

  // refresh() only builds keys from fields that have selections
  const activeFields = fields.filter((field) => selections[field.id]);

  // 2. Variants, keyed with makeVariantKey over those same fields
  const variants = new Map();
  savedVariants.forEach((saved) => {
    const options = {};
    activeFields.forEach((field) => {
      const value = saved.options?.[field.id];
      if (value !== undefined && value !== null && value !== "") options[field.id] = value;
    });
    const key = makeVariantKey(options, activeFields);
    const row = makeRow(key, options, saved);
    // No value for one of the fields: refresh() keeps it next to the combinations
    row.partial = Object.keys(options).length < activeFields.length;
    variants.set(key, row);
  });
  formState.variants = variants;

  // Combinations of the selected values that the product doesn't have
  // (e.g. Black/128 and White/256 saved, but no White/128) count as
  // deleted rows, like a row deleted on the add page: refresh() skips
  // them and offers Restore, instead of adding empty rows.
  const removed = new Map();
  buildVariants(activeFields.map((field) => [field.id, selections[field.id]])).forEach((options) => {
    const key = makeVariantKey(options, activeFields);
    if (!variants.has(key)) {
      removed.set(key, makeRow(key, options));
    }
  });
  formState.removedVariants = removed;

  refresh();
}