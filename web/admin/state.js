// ==================================
// DECLARATION IN AN OBJECTS < 
// BETTER WRITING SYNTAX , 
// READEBILTY AND STATES FROM ONE
//  SHARED PLACE.
// ==================================

const rawId = new URLSearchParams(window.location.search).get('id');
let productId = Number(rawId); // set after the first save too (see adoptSavedProduct)

let editMode = productId ? true : false;


const formState = {
  category: null,
  selections: {},
  variants: new Map(),
  removedVariants: new Map(), // key → the deleted variant, kept so Restore brings its price back
  oldVariants: new Map(), // key → a row that left the table, so reselecting its value brings it back
  lastFieldIds: [], // the fields that had selected values at the last refresh()
  specifications: {}, // no editor on the page yet: kept from the saved product and sent back as is
  optionSchema: {}, // same
  images: [],
  deleteImagesId: [],
  savedPhotoIds: [], // the photo order at load, so an unchanged order isn't sent
  savedCoverId: null,
  viewMode: "table"
}

const MAX_COMBINATIONS = 200; // Q8

// Brands offered by brand-picker.js. Fixed list for now; a typed brand that
// isn't here can still be added. Later each store manages its own brands,
// like categories (add-product plan, step 31).
const BRANDS = [
  "Apple",
  "Samsung",
  "Xiaomi",
  "POCO",
  "Google",
  "Huawei",
  "Honor",
  "Oppo",
  "Realme",
  "Vivo",
  "OnePlus",
  "Nothing",
  "Tecno",
  "Infinix",
  "Anker",
  "JBL",
  "HollyLand",
  "ONEMUST",
  "SoundCore",
  "Moxom",
  "HAVIT",
  "BWOO",
  "VIDIVE",
  "Jmary",
  "Oraimo",
  "DADU",
  "Ace Fast",
  "UGREEN",
];

// The chosen brand; brand-picker.js keeps it in sync with the hidden #brand input.
let selectedBrand = "";

// =================================
//            FUNCTIONS
// =================================

// How many combinations there would be with one more value in fieldId.
// Combinations = the number of selected values of each field, multiplied.
function countWithOneMore(fieldId) {
  return Object.entries(formState.selections).reduce(
    (total, [id, values]) =>
      total * (id === String(fieldId) ? values.length + 1 : values.length),
    1
  );
}

function setCategory(category) {
  formState.category = category || null;
  formState.selections = {};
  formState.variants = new Map();
  formState.removedVariants = new Map();
  formState.oldVariants = new Map();
  formState.lastFieldIds = [];

  resetCategoryText();
  categoryInput.value = category ? category.id : "";

  // Fields are drawn only when the category changes, so a half-typed
  // search input isn't wiped on every refresh
  buildCategoryFields(formState.category);
  refresh();
}

// The open product's category was edited (renamed, fields changed). Unlike
// setCategory, this keeps the selections and every typed price.
function updateCategory(category) {
  const isActive = (id) => category.fields.some((field) => String(field.id) === String(id));

  // A field removed from the category: a saved product keeps it as a deleted
  // field (its variants still use it), a new product drops it.
  const deletedFields = editMode
    ? formState.category.fields
        .filter((field) => !isActive(field.id) && formState.selections[field.id])
        .map((field) => ({ ...field, archived: true }))
    : [];

  formState.category = { ...category, fields: [...category.fields, ...deletedFields] };

  Object.keys(formState.selections).forEach((id) => {
    const isKept = isActive(id) || deletedFields.some((field) => String(field.id) === id);
    if (!isKept) delete formState.selections[id];
  });

  resetCategoryText();
  buildCategoryFields(formState.category);
  refresh();
}

function toggleValue(fieldId, value) {
  formState.selections ??= {};

  formState.selections[fieldId] ??= [];

  const selections = formState.selections[fieldId];

  if (!selections.includes(value)) {
    // Q8: refuse the click instead of building more than the limit
    if (countWithOneMore(fieldId) > MAX_COMBINATIONS) {
      showToast(
        `Too many combinations (max ${MAX_COMBINATIONS}). Deselect some values first.`,
        "error"
      );
    } else {
      const isFirstValue = selections.length === 0;
      selections.push(value);
      if (isFirstValue) {
        // it just got it's first value , we return it's fieldId.
        return fieldId;
      } else {
        return null;
      }

    }
  } else {
    formState.selections[fieldId] = selections.filter(
      (v) => v !== value
    );
  }

  if (!formState.selections[fieldId].length) {
    delete formState.selections[fieldId];
  }
}

// making a key for variants in the next form [[10,"BLK"] , [8,"WHITE"]] , as 10 is the id , and WHITE or BLK is the value selected

// Sorted by id, so changing the order of a category's fields doesn't change the keys.
function makeVariantKey(options, fields) {
  return JSON.stringify([...fields].sort((a, b) => a.id - b.id).map(field =>
    [field.id, options[field.id]]
  ))
}

// One table row.
//   uid     = who the row is. It stays the same when a field is added or
//             removed and the key changes shape ("128GB" → "128GB, Black").
//   homeKey = the key it started with. If two rows end up with the same uid,
//             the one at its homeKey is the real one (see refresh).
let lastUid = 0;
function makeRow(key, options, saved = {}) {
  return {
    key,
    options,
    uid: ++lastUid,
    homeKey: key,
    id: saved.id ?? null,
    sku: saved.sku ?? "",
    price: saved.price ?? "",
    buyingPrice: saved.buyingPrice ?? "",
    stock: saved.stock ?? "",
  };
}

// The selected category's fields, in the category's own order
function getOrderedFields() {
  if (!formState.category) return []; // if not category is set
  return [...formState.category.fields].sort((a, b) => a.position - b.position);
  // return the category fields sorted  by position (small to high)
}

// Delete one variant: out of the table, into removedVariants (with its price)
function removeVariant(key) {
  const variant = formState.variants.get(key);
  if (!variant) return;

  formState.variants.delete(key);
  formState.removedVariants.set(key, variant);
}

// Put every deleted variant back. refresh() then keeps the ones whose
// combination is still selected (with their prices) and drops the rest.
function restoreVariants() {
  formState.removedVariants.forEach((variant, key) => {
    formState.variants.set(key, variant);
  });
  formState.removedVariants.clear();
}

function hasWork() {
  return Object.keys(formState.selections).length > 0;
}

// Show the current category's name in the search box (or empty if none)
function resetCategoryText() {
  categorySearch.value = formState.category ? capitalize(formState.category.name) : "";
}

// The one redraw. Every action updates formState, then calls this.
// The screen is only drawn FROM formState, never read back.
function refresh(newFieldId) {
  // fields with no selected values drop out of the combinations (Q7)
  const activeFields = getOrderedFields().filter(
    (field) => formState.selections[field.id]
  );

  // we fitler any selections field that is present in the active field

  const combinations = buildVariants(
    activeFields.map((field) => [field.id, formState.selections[field.id]])
  );
  const nextVariant = new Map();
  let removedCount = 0; // deleted variants that would otherwise be on screen

  // A field lost its last value: every key changed shape. For each new key,
  // the rows it could come from (more than one = no way to tell which).
  const hasLostField = formState.lastFieldIds.some(
    (id) => !activeFields.some((field) => field.id === id)
  );
  const shrunkRows = new Map();
  if (hasLostField) {
    [...formState.variants.values(), ...formState.removedVariants.values()].forEach((row) => {
      const key = makeVariantKey(row.options, activeFields);
      shrunkRows.set(key, [...(shrunkRows.get(key) || []), row]);
    });
  }

  // The row a new key grew from (first value of a new field) or shrank to
  function findParent(options, key) {
    if (hasLostField) {
      const rows = shrunkRows.get(key) || [];
      return rows.length === 1 ? rows[0] : null;
    }
    if (!newFieldId) return null;

    // newFieldId comes from data-field-id (a string), field.id is a number
    const oldFields = activeFields.filter(
      (field) => String(field.id) !== String(newFieldId)
    );
    const oldKey = makeVariantKey(options, oldFields);
    return formState.variants.get(oldKey) || formState.removedVariants.get(oldKey) || null;
  }

  combinations.forEach((options) => {
    const key = makeVariantKey(options, activeFields);

    if (formState.removedVariants.has(key)) {
      removedCount++;
      return;
    }

    // same combination as before: keep it as it is
    if (formState.variants.has(key)) {
      nextVariant.set(key, formState.variants.get(key));
      return;
    }

    const parent = findParent(options, key);
    const old = formState.oldVariants.get(key);

    // It was in the table earlier: bring it back with everything typed in it.
    // (Not when the parent is that same row: the parent's values are newer.)
    if (old && old.uid !== parent?.uid) {
      nextVariant.set(key, old);
      return;
    }

    // a new combination starts empty
    if (!parent) {
      nextVariant.set(key, makeRow(key, options));
      return;
    }

    // Same variant, one field more or less: carry its values over. The stock
    // only comes along for a saved variant (it's still the same one in the
    // database) or for this same row, never for a new combination.
    const row = { ...parent, key, options, partial: false };
    if (newFieldId && parent.id === null && !old) row.stock = "";

    // the parent was deleted, so this row stays deleted
    if ([...formState.removedVariants.values()].includes(parent)) {
      formState.removedVariants.set(key, row);
      removedCount++;
      return;
    }

    nextVariant.set(key, row);
  });

  // Saved variants that miss a value for one of the fields (an import can make
  // them) match no combination. They stay while their own values are selected.
  const isSelected = (row) =>
    Object.entries(row.options).every(([id, value]) => formState.selections[id]?.includes(value));
  const shownUids = new Set([...nextVariant.values()].map((row) => row.uid));
  const deletedPartials = new Set(
    [...formState.removedVariants.values()].filter((row) => row.partial && isSelected(row)).map((row) => row.uid)
  );
  removedCount += deletedPartials.size;

  [...formState.variants.values(), ...formState.oldVariants.values()].forEach((row) => {
    if (!row.partial || !isSelected(row)) return;
    if (shownUids.has(row.uid) || deletedPartials.has(row.uid)) return;
    const key = makeVariantKey(row.options, activeFields);
    if (nextVariant.has(key)) return;
    row.key = key;
    nextVariant.set(key, row);
    shownUids.add(row.uid);
  });

  // Two rows can't be the same variant. The one at its own key stays; the
  // other becomes a new variant (it keeps its price, not its id or SKU).
  const rowByUid = new Map();
  nextVariant.forEach((row) => {
    const other = rowByUid.get(row.uid);
    if (!other) {
      rowByUid.set(row.uid, row);
      return;
    }
    const copy = row.homeKey === row.key ? other : row;
    rowByUid.set(row.uid, copy === row ? other : row);
    Object.assign(copy, { uid: ++lastUid, homeKey: copy.key, id: null, sku: "", stock: "" });
  });

  // Rows that left the table, in case their value is selected again
  formState.variants.forEach((row, key) => {
    if (!nextVariant.has(key)) formState.oldVariants.set(key, row);
  });

  formState.variants = nextVariant;
  formState.lastFieldIds = activeFields.map((field) => field.id);

  syncFieldSelections();
  renderVariants(formState.variants, activeFields, removedCount);
  renderSelectedImages();
}

