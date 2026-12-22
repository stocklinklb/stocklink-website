const excelFile = document.getElementById("excel-file");
const validationBody = document.getElementById("validation-body");
const reviewSection = document.getElementById("review-section");

const uploadEmptyState = document.getElementById("upload-empty-state");
const selectedFile = document.getElementById("selected-file");
const reviewActionsBar = document.getElementById("review-actions-bar");
const paramsValue = new URLSearchParams(window.location.search).get("from");
const fileName = document.getElementById("file-name");
const fileSize = document.getElementById("file-size");
const totalCount = document.querySelector(".total-count");
const validCount = document.querySelector(".valid-count");
const invalidCount = document.querySelector(".invalid-count");
const uploadBtn = document.querySelector(".upload-btn");
const continueBtn = document.getElementById("continue-btn");
const removeFileBtn = document.getElementById("remove-file");
const backBtn = document.getElementById("back-btn");
const importBtn = document.getElementById("import-btn");
const parsingLoader = document.getElementById("parsing-loader");
const uploadCard = document.querySelector(".upload-card");
const steps = document.querySelectorAll(".step");
let excelHeaders = [];
let importedProducts = [];
const ROW_HEIGHT = 48;
const BUFFER = 5;
const scrollContainer = document.querySelector(".review-card");

excelFile.addEventListener("change", handleFileSelect);
const guideBtn = document.getElementById("guide-close");
continueBtn.addEventListener("click", readExcelFile);

removeFileBtn.addEventListener("click", removeSelectedFile);
backBtn.addEventListener("click", removeSelectedFile);
const onboardingGuide = document.querySelector(".onboarding-guide");
if ((paramsValue === "onboarding")) {
  onboardingGuide.classList.add("active");
}
guideBtn.addEventListener("click", () => {
  onboardingGuide.classList.remove("active");
});
function removeSelectedFile() {
  // Clear the actual file input
  excelFile.value = "";

  // Clear displayed info
  fileName.innerText = "";
  fileSize.innerText = "";

  // Reset UI
  selectedFile.style.display = "none";
  uploadEmptyState.style.display = "flex";
  reviewActionsBar.style.display = "none";
  // Clear stored data
  excelHeaders = [];
  importedProducts = [];

  // Optional: clear review table if user removes file after review
  validationBody.innerHTML = "";
  reviewSection.classList.remove("visible");
  setActiveSteps(1);
}

const REQUIRED_FIELDS = ["brand", "model", "price", "stock"];

// File columns that are variant options. Required only when the row's
// category has a matching field: a charger has no storage to fill in.
const OPTION_COLUMNS = ["storage", "color", "condition"];

const COLUMN_ALIASES = {
  brand: ["brand", "manufacturer", "make"],
  model: ["model", "phone name", "device name", "name"],
  storage: ["storage", "memory", "capacity"],
  color: ["color", "colour"],
  condition: ["condition", "state"],
  price: ["price", "selling price"],
  buyingPrice: ["buying price", "cost", "cost price", "purchase price"],
  stock: ["stock", "qty", "quantity"],
  category: ["category", "type", "product category"],
};

// ---------- The store's categories ----------
// The server needs each row's category id, and its options keyed by that
// category's field ids ({ "12": "256GB" }), not the words in the file.
let storeCategories = [];
const categoriesLoaded = loadStoreCategories();

async function loadStoreCategories() {
  try {
    const response = await fetch(`${API_ROOT}/categories`, { credentials: "include" });
    if (!response.ok) return false;
    storeCategories = (await response.json()).categories;
    return true;
  } catch (error) {
    console.error(error);
    return false;
  }
}

// "Phones", "phone " and "PHONE" are the same category
const categoryKey = (name) => normalizeHeader(String(name ?? "")).replace(/s$/, "");

// The category picked in the table, or else the one named in the file.
// null when the store has no such category: the row then asks for one.
function resolveCategory(data) {
  if (data.categoryId) {
    return storeCategories.find((category) => category.id === data.categoryId) || null;
  }
  const key = categoryKey(data.category);
  if (!key) return null;
  return storeCategories.find((category) => categoryKey(category.name) === key) || null;
}

// Which of storage / color / condition a category field stands for, if any.
function optionColumnOf(field) {
  const name = normalizeHeader(field.name);
  return OPTION_COLUMNS.find((column) => COLUMN_ALIASES[column].includes(name));
}

// { fieldId: value } for one row. Besides storage, color and condition, any
// other column named like one of the category's fields ("RAM") is used too.
function buildOptions(data, raw, category) {
  const options = {};
  const warnings = [];

  category.fields.forEach((field) => {
    const column = optionColumnOf(field);
    const header = Object.keys(raw).find((h) => normalizeHeader(h) === normalizeHeader(field.name));
    const value = String((column ? data[column] : raw[header]) ?? "").trim();
    if (!value) return;

    // use the list's own spelling ("black" -> "Black")
    const known = (field.values || []).find((v) => v.toLowerCase() === value.toLowerCase());
    if (!known && field.type === "SELECT") {
      warnings.push(`"${value}" isn't in your ${field.name} list`);
    }
    options[field.id] = known || value;
  });

  OPTION_COLUMNS.forEach((column) => {
    if (data[column] && !category.fields.some((field) => optionColumnOf(field) === column)) {
      warnings.push(`${category.name} has no ${column} field, so it won't be saved`);
    }
  });

  return { options, warnings };
}

function readExcelFile() {
  const file = excelFile.files[0];
  const reader = new FileReader();

  parsingLoader.classList.add("visible");

  reader.onload = async function (e) {
    const data = e.target.result;
    const workbook = XLSX.read(data, { type: "array" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const jsonData = XLSX.utils.sheet_to_json(sheet, { defval: "" });

    const hasCategories = await categoriesLoaded;
    parsingLoader.classList.remove("visible");

    if (!hasCategories) {
      showToast("Could not load your categories. Refresh the page and try again.", "error");
      return;
    }

    if (storeCategories.length === 0) {
      showToast("Create a category on the Add Product page first", "error");
      return;
    }

    if (jsonData.length === 0) {
      showToast("The selected file is empty", "error");
      return;
    }

    excelHeaders = Object.keys(jsonData[0]);

    const mapping = generateMapping(excelHeaders);
    const results = processExcelRows(jsonData, mapping);

    importedProducts = results;
    renderResultsTable(results);
    updateCount();
    continueToImport();
    reviewActionsBar.style.display = "flex";
    setActiveSteps(2);
  };

  reader.onerror = function () {
    parsingLoader.classList.remove("visible");
    showToast(
      "Something went wrong reading that file. Please try again.",
      "error",
    );
  };

  reader.readAsArrayBuffer(file);
}

const VALID_EXCEL_EXTENSIONS = [".xlsx", ".xls"];

function isValidExcelFile(file) {
  if (!file) return false;
  const name = file.name.toLowerCase();
  return VALID_EXCEL_EXTENSIONS.some((ext) => name.endsWith(ext));
}

// dragenter/dragleave fire on every child element the pointer crosses
// (the icon, the instructions text, the button...), not just on
// uploadCard itself. Listening for those directly meant "leaving" a
// child briefly cleared the active state and made the animation
// flicker on and off while a file was still hovering the card. A
// counter fixes it: increment on enter, decrement on leave, only
// clear the state once the count returns to zero.
let dragCounter = 0;

uploadCard.addEventListener("dragover", (e) => {
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
});

uploadCard.addEventListener("dragenter", (e) => {
  e.preventDefault();
  dragCounter++;
  uploadCard.classList.remove("drag-invalid");
  uploadCard.classList.add("drag-active");
});

uploadCard.addEventListener("dragleave", (e) => {
  e.preventDefault();
  dragCounter = Math.max(0, dragCounter - 1);
  if (dragCounter === 0) {
    uploadCard.classList.remove("drag-active");
  }
});

uploadCard.addEventListener("drop", (e) => {
  e.preventDefault();

  // The previous version never cleared this class here, so if a
  // person actually dropped a file (rather than dragging away) the
  // card was left permanently mid-animation.
  dragCounter = 0;
  uploadCard.classList.remove("drag-active");

  const file = e.dataTransfer.files && e.dataTransfer.files[0];

  if (!isValidExcelFile(file)) {
    uploadCard.classList.add("drag-invalid");
    showToast("Please drop a .xlsx or .xls file", "error");
    setTimeout(() => uploadCard.classList.remove("drag-invalid"), 450);
    return;
  }

  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(file);
  excelFile.files = dataTransfer.files;

  uploadCard.classList.add("drop-success");
  setTimeout(() => uploadCard.classList.remove("drop-success"), 500);

  handleFileSelect();
});

// Safety net: if the file is dragged off the browser window entirely
// (or the OS cancels the drag), no dragleave ever reaches the card
// and it would otherwise stay stuck mid-animation.
window.addEventListener("dragend", () => {
  dragCounter = 0;
  uploadCard.classList.remove("drag-active");
});
function updateCount() {
  totalCount.textContent = `${importedProducts.length}`;
  const validCountLen = importedProducts.filter((p) => p.valid).length;
  const invalidCountLen = importedProducts.filter((p) => !p.valid).length;
  validCount.textContent = `${validCountLen}`;
  invalidCount.textContent = `${invalidCountLen}`;
}
// Picking a category also fills the other rows that named the same unknown
// one, so a file full of "Phone" doesn't have to be fixed row by row.
validationBody.addEventListener("change", function (e) {
  if (!e.target.matches("select")) return;

  const picked = importedProducts[e.target.dataset.index];
  const categoryId = Number(e.target.value) || null;
  const sameName = categoryKey(picked.data.category);

  importedProducts.forEach((product) => {
    const alsoUnknown =
      !product.category && categoryKey(product.data.category) === sameName;
    if (product !== picked && !alsoUnknown) return;
    product.data.categoryId = categoryId;
    Object.assign(product, evaluateRow(product.data, product.raw));
  });

  renderVisibleRows(Math.floor(scrollContainer.scrollTop / ROW_HEIGHT));
  updateCount();
  continueToImport();
});
validationBody.addEventListener("input", function (e) {
  if (!e.target.matches("input")) return;

  const index = e.target.dataset.index;
  const field = e.target.dataset.field;

  importedProducts[index].data[field] = e.target.value;
  e.target.title = e.target.value;
  revalidateRow(index);
});
function normalizeHeader(header) {
  return header.toLowerCase().trim().replace(/[_-]/g, " ");
}

function generateMapping(headers) {
  const mapping = {};

  for (const header of headers) {
    const cleanHeader = normalizeHeader(header);
    for (const field in COLUMN_ALIASES) {
      const aliases = COLUMN_ALIASES[field].map(normalizeHeader);
      if (aliases.includes(cleanHeader)) {
        mapping[field] = header;
      }
    }
  }

  return mapping;
}

function extractRowData(row, mapping) {
  const data = {};
  for (const field in mapping) {
    // Excel gives numbers for cells like 1290 or a model named "13"
    data[field] = String(row[mapping[field]] ?? "").trim();
  }
  return data;
}

function validateRow(data, category) {
  const errors = [];

  if (!category) {
    errors.push(
      data.category ? `"${data.category}" isn't one of your categories` : "Missing category",
    );
  }

  const required = REQUIRED_FIELDS.concat(
    OPTION_COLUMNS.filter((column) =>
      // the exact name only: a power bank's "Capacity" isn't required storage
      category?.fields.some((field) => normalizeHeader(field.name) === column),
    ),
  );

  for (const field of required) {
    if (!data[field]) errors.push(`Missing ${field}`);
  }

  // Number(), like the server: "1,290" or "12 pcs" would be saved as 0
  if (data.price && !(Number(data.price) >= 0)) {
    errors.push("Price must be a number");
  }

  // Empty is fine, it means "unknown". Same rule as the server.
  if (canSeeCost && data.buyingPrice) {
    const cost = Number(data.buyingPrice);
    if (!Number.isFinite(cost) || cost < 0) {
      errors.push("Buying price must be 0 or more");
    }
  }

  if (data.stock && !(Number.isInteger(Number(data.stock)) && Number(data.stock) >= 0)) {
    errors.push("Stock must be a whole number");
  }

  return errors;
}

function evaluateRow(data, raw) {
  const rawSpecRow = findPhoneSpecs(data.brand, data.model);
  const category = resolveCategory(data);
  const specifications = getSpecifications(rawSpecRow, rawSpecRow?.category) || {};

  if (data.brand?.trim().toLowerCase() === "apple") {
    specifications.ram = null;
  }
  const errors = validateRow(data, category);
  const { options, warnings } = category
    ? buildOptions(data, raw, category)
    : { options: {}, warnings: [] };
  if (!rawSpecRow) {
    warnings.push("Specifications not found - will import without them");
  }

  return {
    category,
    options,
    specifications,
    errors,
    warnings,
    valid: errors.length === 0,
  };
}

function processExcelRows(jsonData, mapping) {
  return jsonData.map((row) => {
    const data = extractRowData(row, mapping);
    return { raw: row, data, ...evaluateRow(data, row) };
  });
}

function fieldsWithIssues(errors) {
  const flagged = new Set();
  errors.forEach((err) => {
    const match = err.match(/^Missing (\w+)$/);
    if (match) flagged.add(match[1]);
    if (err.endsWith("one of your categories")) flagged.add("category");
    if (err === "Price must be a number") flagged.add("price");
    if (err === "Buying price must be 0 or more") flagged.add("buyingPrice");
    if (err === "Stock must be a whole number") flagged.add("stock");
  });
  return flagged;
}

function handleFileSelect() {
  const file = excelFile.files[0];

  if (!file) return;

  uploadEmptyState.style.display = "none";
  selectedFile.style.display = "flex";

  document.querySelector(".cards-stats").style.display = "flex";

  fileName.innerText = file.name;
  fileSize.innerText = `${Math.floor(file.size / 1024)} KB`;
  setActiveSteps(1);
}
function fieldCell(product, index, field, options = {}) {
  const flagged = fieldsWithIssues(product.errors);
  const invalidClass = flagged.has(field) ? " field-invalid" : "";
  const classes = [options.numeric && "numeric", options.cost && "cost-col"].filter(Boolean);
  const tdClass = classes.length ? ` class="${classes.join(" ")}"` : "";
  const value = product.data[field] || "";
  const escaped = String(value).replace(/"/g, "&quot;");

  return `
      <td${tdClass}>
        <input
          value="${escaped}"
          title="${escaped}"
          data-index="${index}"
          data-field="${field}"
          class="${invalidClass.trim()}"
        >
      </td>`;
}

function categoryCell(product, index) {
  const invalid = fieldsWithIssues(product.errors).has("category");
  const choices = storeCategories
    .map(
      (category) =>
        `<option value="${category.id}"${category.id === product.category?.id ? " selected" : ""}>${escapeHtml(category.name)}</option>`,
    )
    .join("");

  return `
      <td>
        <select data-index="${index}" data-field="category" aria-label="Category" class="${invalid ? "field-invalid" : ""}">
          <option value="">Choose…</option>
          ${choices}
        </select>
      </td>`;
}

function statusBadgeHtml(valid) {
  return `<span class="status-badge ${valid ? "valid" : "invalid"}"><i class="fa-solid fa-${valid ? "check" : "xmark"}"></i></span>`;
}

function issuesHtml(errors, warnings = []) {
  if (errors.length) {
    return `<i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(errors.join(", "))}`;
  }
  if (warnings.length) {
    return `<i class="fa-solid fa-circle-info"></i> ${escapeHtml(warnings.join(", "))}`;
  }
  return `<span class="none"><i class="fa-solid fa-check"></i>No issues</span>`;
}

function buildRowElement(product, index) {
  const tr = document.createElement("tr");
  tr.dataset.index = `${index}`;
  tr.classList.toggle("row-invalid", !product.valid);
  tr.innerHTML = `
      <td>${statusBadgeHtml(product.valid)}</td>
      ${fieldCell(product, index, "brand")}
      ${fieldCell(product, index, "model")}
      ${fieldCell(product, index, "storage")}
      ${fieldCell(product, index, "color")}
      ${fieldCell(product, index, "condition")}
      ${fieldCell(product, index, "price", { numeric: true })}
      ${fieldCell(product, index, "buyingPrice", { numeric: true, cost: true })}
      ${fieldCell(product, index, "stock", { numeric: true })}
      ${categoryCell(product, index)}
      <td class="issues-cell" title="${escapeHtml([...product.errors, ...product.warnings].join(", "))}">${issuesHtml(product.errors, product.warnings)}</td>
    `;
  return tr;
}

// Builds a single spacer <tr> that stands in for `rowCount` rows
// that aren't being rendered. colspan matches the visible columns
// so it doesn't distort table layout; height is rowCount * ROW_HEIGHT.
function buildSpacerRow(rowCount) {
  const tr = document.createElement("tr");
  tr.className = "spacer-row";
  const td = document.createElement("td");
  td.colSpan = canSeeCost ? 11 : 10;
  td.style.height = `${rowCount * ROW_HEIGHT}px`;
  td.style.padding = "0";
  td.style.border = "none";
  tr.appendChild(td);
  return tr;
}

// Renders only the rows visible in the scroll window (+ buffer),
// with two spacer rows standing in for everything above/below so
// the scrollbar's size/position stays correct.
function renderVisibleRows(startIndex) {
  const visibleRow = Math.ceil(scrollContainer.clientHeight / ROW_HEIGHT);

  const renderStart = Math.max(startIndex - BUFFER, 0);
  const renderEnd = Math.min(
    startIndex + visibleRow + BUFFER,
    importedProducts.length,
  );

  const sliceToRender = importedProducts.slice(renderStart, renderEnd);
  const rowElements = [];

  sliceToRender.forEach((product, sliceIndex) => {
    const realIndex = renderStart + sliceIndex;
    rowElements.push(buildRowElement(product, realIndex));
  });

  const fragment = document.createDocumentFragment();

  if (renderStart > 0) {
    fragment.appendChild(buildSpacerRow(renderStart));
  }

  rowElements.forEach((tr) => fragment.appendChild(tr));

  if (renderEnd < importedProducts.length) {
    fragment.appendChild(buildSpacerRow(importedProducts.length - renderEnd));
  }

  validationBody.innerHTML = "";
  validationBody.appendChild(fragment);
}

// Registered ONCE, at setup time - not inside renderVisibleRows,
// which would stack a new listener on every render.
scrollContainer.addEventListener("scroll", () => {
  const startIndex = Math.floor(scrollContainer.scrollTop / ROW_HEIGHT);
  renderVisibleRows(startIndex);
});

// Shrunk down to: reset scroll, kick off the first render. All the
// actual row-building now lives in renderVisibleRows/buildRowElement.
function renderResultsTable(results) {
  scrollContainer.scrollTop = 0;
  reviewSection.classList.add("visible"); // first, so the table has a height to fill
  renderVisibleRows(0);
}

// Buying prices are only shown to, checked for and sent by people who can see
// them. sidebar.js fires the event when the saved permission was out of date.
function applyCostPermission() {
  document.body.classList.toggle("hide-cost", !canSeeCost);
}
applyCostPermission();

document.addEventListener("cost-permission-changed", () => {
  applyCostPermission();
  if (importedProducts.length === 0) return;

  importedProducts.forEach((product) => {
    Object.assign(product, evaluateRow(product.data, product.raw));
  });
  renderVisibleRows(Math.floor(scrollContainer.scrollTop / ROW_HEIGHT));
  updateCount();
  continueToImport();
});

function validRows() {
  return importedProducts.filter((product) => product.valid);
}

// Re-runs validation for a single row after an edit and patches just
// that row's badge, flagged inputs, and issues text - no full
// re-render, so the input the person is typing in never loses focus.
function revalidateRow(index) {
  const product = importedProducts[index];
  Object.assign(product, evaluateRow(product.data, product.raw));
  const { errors, warnings } = product;
  updateCount();
  continueToImport();

  // Look up by data-index rather than DOM position - once virtualized,
  // the Nth child of validationBody is no longer necessarily
  // importedProducts[N]. If this row isn't currently mounted (scrolled
  // out of view), this returns null and we just bail - importedProducts
  // is already updated, so it'll render correctly next time it scrolls
  // into view.
  const tr = validationBody.querySelector(`tr[data-index="${index}"]`);
  if (!tr) return;

  tr.classList.toggle("row-invalid", !product.valid);

  const statusCell = tr.querySelector("td:first-child");
  statusCell.innerHTML = statusBadgeHtml(product.valid);

  const flagged = fieldsWithIssues(errors);
  tr.querySelectorAll("[data-field]").forEach((input) => {
    input.classList.toggle("field-invalid", flagged.has(input.dataset.field));
  });

  const issuesCell = tr.querySelector(".issues-cell");
  issuesCell.innerHTML = issuesHtml(errors, warnings);
  issuesCell.title = [...errors, ...warnings].join(", ");
}
function setActiveSteps(stepNumber) {
  steps.forEach((step) => {
    const current = Number(step.dataset.step);
    step.classList.remove("active", "completed");
    if (current < stepNumber) {
      step.classList.add("completed");
    } else if (current === stepNumber) {
      step.classList.add("active");
    }
  });
}

function markAllStepsCompleted() {
  steps.forEach((step) => {
    step.classList.remove("active");
    step.classList.add("completed");
  });
}
function continueToImport() {
  const products = validRows();

  if (products.length === 0) {
    importBtn.innerHTML = `No Valid Products To Import <i class="fa-solid fa-xmark"></i>`;
    importBtn.style.backgroundColor = "#ef4444";
    importBtn.disabled = true;
  } else {
    importBtn.innerHTML = `Import ${products.length} Products <i class="fa-solid fa-arrow-right"></i>`;
    importBtn.style.backgroundColor = "";
    importBtn.disabled = false;
  }
}
importBtn.addEventListener("click", importProducts);

const IMPORTING_MESSAGES = [
  "Importing...",
  "Finishing things up...",
  "Setting it up for you...",
  "Almost there...",
];

function startImportingAnimation() {
  let i = 0;
  importBtn.disabled = true;
  importBtn.style.backgroundColor = "";
  importBtn.innerHTML = `${IMPORTING_MESSAGES[i]} <i class="fa-solid fa-spinner fa-spin"></i>`;

  const intervalId = setInterval(() => {
    i = (i + 1) % IMPORTING_MESSAGES.length;
    importBtn.innerHTML = `${IMPORTING_MESSAGES[i]} <i class="fa-solid fa-spinner fa-spin"></i>`;
  }, 1500);

  return () => clearInterval(intervalId);
}

// Some products couldn't be saved: leave only their rows in the table, each
// with the server's reason, so they can be fixed and imported again.
function keepFailedRows({ imported, failed }) {
  const reasons = new Map(failed.map((item) => [item.product, item.error]));

  importedProducts = importedProducts.filter((product) => {
    const reason = reasons.get(`${product.data.brand} ${product.data.model}`);
    if (product.valid && !reason) return false; // saved
    if (product.valid) {
      product.valid = false;
      product.errors = [reason];
    }
    return true;
  });

  renderResultsTable(importedProducts);
  updateCount();
  continueToImport();
  setActiveSteps(2);
  showToast(`Imported ${imported}, ${failed.length} failed. See the Issues column.`, "error");
}

async function importProducts() {
  setActiveSteps(3);
  const stockMode =
    document.querySelector('input[name="stock-mode"]:checked')?.value ||
    "replace";

  const products = validRows().map((product) => ({
    model: product.data.model,
    brand: product.data.brand,
    category: product.category.name,
    categoryId: product.category.id,
    options: product.options,
    price: product.data.price,
    // undefined isn't sent at all, so the server keeps any saved cost
    buyingPrice: canSeeCost ? product.data.buyingPrice : undefined,
    stock: product.data.stock,
    specifications: product.specifications,
  }));

  const stopAnimation = startImportingAnimation();

  try {
    const response = await fetch(`${API_BASE}/import`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ products, stockMode }),
    });

    const data = await response.json();

    stopAnimation();

    if (!response.ok) {
      importBtn.disabled = false;
      importBtn.innerHTML = `Import ${products.length} Products <i class="fa-solid fa-arrow-right"></i>`;
      showToast(data.error || "Import failed", "error");
      return;
    }

    if (data.failed.length > 0) {
      keepFailedRows(data);
      return;
    }

    showToast(
      `Imported ${data.imported} product${data.imported !== 1 ? "s" : ""}!`,
      "success",
    );

    importBtn.innerHTML = `Imported <i class="fa-solid fa-check"></i>`;

    markAllStepsCompleted();
  } catch (err) {
    stopAnimation();
    importBtn.disabled = false;
    importBtn.innerHTML = `Import ${products.length} Products <i class="fa-solid fa-arrow-right"></i>`;
    console.error(err);
    showToast("Could not reach the server.", "error");
  }
}
