// =========================================================
// UPLOAD PROGRESS WINDOW
// =========================================================
// Small floating panel (bottom-right) that shows per-color upload
// progress bars plus one overall bar, driven entirely by
// XMLHttpRequest's upload.progress events (fetch() has no way to report
// upload progress, only download progress, so color-images.js uses XHR
// for the actual upload requests and calls into the functions below).
//
// No dependencies on other files - safe to load anywhere before
// color-images.js's uploadColorImages() actually runs (i.e. before the
// first Save click).

let uploadProgressPanel = null;
let uploadProgressList = null;
let uploadProgressOverallBar = null;
let uploadProgressOverallLabel = null;
let uploadProgressTitle = null;
let uploadProgressCount = null;
let uploadProgressTimeLeft = null;
// true once every byte is sent and we're waiting for the server to save.
let uploadProgressProcessing = false;

// name -> { loaded, total, done, error, indeterminate }
const uploadProgressState = {};
let uploadProgressHideTimer = null;

// ---- Time left ----
// Upload part: measured from how fast the bytes are actually going out.
// Processing part (server resizes + stores each photo, no progress events):
// estimated from how long it took on this browser before, saved in
// localStorage, with a starting guess until we've seen one real save.
const PROCESSING_SPEED_KEY = "stocklink-photo-processing-ms";
const PROCESSING_BASE_MS = 1000;        // fixed cost per save
const PROCESSING_DEFAULT_PER_PHOTO_MS = 900;
let uploadStartedAt = 0;
let processingStartedAt = 0;
let processingEstimateMs = 0;
let uploadTimeLeftTimer = null;

function getProcessingMsPerPhoto() {
  const saved = Number(localStorage.getItem(PROCESSING_SPEED_KEY));
  return Number.isFinite(saved) && saved > 0 ? saved : PROCESSING_DEFAULT_PER_PHOTO_MS;
}

function estimateProcessingMs(photoCount) {
  return PROCESSING_BASE_MS + photoCount * getProcessingMsPerPhoto();
}

// After a real save: remember how long processing took per photo,
// blended with what we knew, so one slow save doesn't swing it too far.
function rememberProcessingSpeed(photoCount, tookMs) {
  if (photoCount <= 0) return;
  const perPhoto = Math.max(100, (tookMs - PROCESSING_BASE_MS) / photoCount);
  const blended = Math.round(getProcessingMsPerPhoto() * 0.5 + perPhoto * 0.5);
  try {
    localStorage.setItem(PROCESSING_SPEED_KEY, String(blended));
  } catch {
    // Storage full or blocked: just keep the old guess.
  }
}

// 4200 -> "about 5 seconds left", 75000 -> "about 2 minutes left"
function formatTimeLeft(ms) {
  const seconds = Math.ceil(ms / 1000);
  if (seconds <= 3) return "a few seconds left";
  if (seconds < 60) return `about ${seconds} seconds left`;
  const minutes = Math.round(seconds / 60);
  return minutes === 1 ? "about 1 minute left" : `about ${minutes} minutes left`;
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function stopTimeLeftTimer() {
  clearInterval(uploadTimeLeftTimer);
  uploadTimeLeftTimer = null;
}

function ensureUploadProgressUI() {
  if (uploadProgressPanel) return;

  const style = document.createElement("style");
  style.textContent = `
    #upload-progress-panel {
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: 9999;
      width: 340px;
      max-width: calc(100vw - 32px);
      overflow: hidden;
      border: 1px solid var(--adm-border);
      border-radius: var(--adm-radius-lg);
      background: var(--adm-surface);
      box-shadow: var(--adm-shadow-lg);
      color: var(--adm-ink);
      font-family: inherit;
      /* Slides up and fades in/out instead of popping. */
      opacity: 0;
      visibility: hidden;
      transform: translateY(12px);
      transition:
        opacity 0.22s var(--adm-ease),
        transform 0.22s var(--adm-ease),
        visibility 0s linear 0.22s;
    }
    #upload-progress-panel.open {
      opacity: 1;
      visibility: visible;
      transform: none;
      transition:
        opacity 0.22s var(--adm-ease),
        transform 0.22s var(--adm-ease);
    }
    #upload-progress-header {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 14px 16px 10px;
    }
    #upload-progress-title {
      flex: 1;
      font-size: 14px;
      font-weight: 600;
    }
    #upload-progress-count {
      font-size: 12px;
      color: var(--adm-ink-soft);
      font-variant-numeric: tabular-nums;
    }
    #upload-progress-close {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 26px;
      height: 26px;
      padding: 0;
      border: none;
      border-radius: var(--adm-radius-sm);
      background: none;
      color: var(--adm-ink-soft);
      font-size: 13px;
      cursor: pointer;
    }
    #upload-progress-close:hover {
      background: var(--adm-surface-muted);
      color: var(--adm-ink);
    }
    #upload-progress-overall-wrap {
      padding: 0 16px 12px;
    }
    #upload-progress-overall-bar-bg {
      height: 6px;
      overflow: hidden;
      border-radius: var(--adm-radius-pill);
      background: var(--adm-surface-muted);
    }
    #upload-progress-overall-bar {
      height: 100%;
      width: 0%;
      border-radius: inherit;
      background: var(--adm-accent);
      transition: width 0.35s var(--adm-ease), background 0.2s ease;
    }
    #upload-progress-overall-bar.done {
      background: var(--adm-success);
    }
    #upload-progress-overall-bar.error {
      background: var(--adm-danger);
    }
    #upload-progress-overall-label {
      margin-top: 6px;
      font-size: 12px;
      color: var(--adm-ink-soft);
      font-variant-numeric: tabular-nums;
    }
    /* Time left: its own line under the status. */
    #upload-progress-time-left {
      margin-top: 2px;
      font-size: 12px;
      font-weight: 500;
      color: var(--adm-ink);
      font-variant-numeric: tabular-nums;
    }
    #upload-progress-time-left:empty {
      display: none;
    }
    /* Many photos: the list scrolls instead of the panel growing. */
    #upload-progress-list {
      max-height: 216px;
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: 4px 16px 10px;
      border-top: 1px solid var(--adm-border);
    }
    .upload-progress-row {
      padding: 7px 0 6px;
    }
    .upload-progress-row-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 5px;
      font-size: 12.5px;
    }
    .upload-progress-row-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--adm-ink);
    }
    .upload-progress-row-status {
      flex-shrink: 0;
      font-size: 11.5px;
      color: var(--adm-ink-faint);
      font-variant-numeric: tabular-nums;
    }
    .upload-progress-row-status.done {
      color: var(--adm-success);
    }
    .upload-progress-row-status.error {
      color: var(--adm-danger);
    }
    .upload-progress-bar-bg {
      height: 3px;
      overflow: hidden;
      border-radius: var(--adm-radius-pill);
      background: var(--adm-surface-muted);
    }
    .upload-progress-bar {
      height: 100%;
      width: 0%;
      border-radius: inherit;
      background: var(--adm-accent);
      transition: width 0.35s var(--adm-ease), background 0.2s ease;
    }
    .upload-progress-bar.done {
      width: 100% !important;
      background: var(--adm-success);
    }
    .upload-progress-bar.error {
      background: var(--adm-danger);
    }
    /* Sent, waiting for the server to save it: a soft pulse, not a fake %. */
    .upload-progress-bar.processing {
      width: 100% !important;
      animation: upload-progress-pulse 1.2s ease-in-out infinite;
    }
    #upload-progress-overall-bar.processing {
      width: 100% !important;
      animation: upload-progress-pulse 1.2s ease-in-out infinite;
    }
    @keyframes upload-progress-pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.45; }
    }
    .upload-progress-bar.indeterminate {
      width: 40% !important;
      animation: upload-progress-indeterminate 1.1s ease-in-out infinite;
    }
    @keyframes upload-progress-indeterminate {
      0% { margin-left: -40%; }
      100% { margin-left: 100%; }
    }
    @media (max-width: 560px) {
      #upload-progress-panel {
        right: 16px;
        bottom: 16px;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      #upload-progress-panel,
      #upload-progress-panel.open { transition: none; }
      .upload-progress-bar.processing,
      #upload-progress-overall-bar.processing { animation: none; }
    }
  `;
  document.head.appendChild(style);

  uploadProgressPanel = document.createElement("div");
  uploadProgressPanel.id = "upload-progress-panel";
  uploadProgressPanel.setAttribute("role", "status");
  uploadProgressPanel.innerHTML = `
    <div id="upload-progress-header">
      <span id="upload-progress-title">Uploading photos...</span>
      <span id="upload-progress-count"></span>
      <button type="button" id="upload-progress-close" aria-label="Close">
        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
      </button>
    </div>
    <div id="upload-progress-overall-wrap">
      <div id="upload-progress-overall-bar-bg">
        <div id="upload-progress-overall-bar"></div>
      </div>
      <div id="upload-progress-overall-label">Starting...</div>
      <div id="upload-progress-time-left"></div>
    </div>
    <div id="upload-progress-list"></div>
  `;
  document.body.appendChild(uploadProgressPanel);

  uploadProgressList = uploadProgressPanel.querySelector("#upload-progress-list");
  uploadProgressOverallBar = uploadProgressPanel.querySelector("#upload-progress-overall-bar");
  uploadProgressOverallLabel = uploadProgressPanel.querySelector("#upload-progress-overall-label");
  uploadProgressTitle = uploadProgressPanel.querySelector("#upload-progress-title");
  uploadProgressCount = uploadProgressPanel.querySelector("#upload-progress-count");
  uploadProgressTimeLeft = uploadProgressPanel.querySelector("#upload-progress-time-left");

  uploadProgressPanel
    .querySelector("#upload-progress-close")
    .addEventListener("click", () => {
      uploadProgressPanel.classList.remove("open");
    });
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// items: [{ name, totalBytes }]
function showUploadProgress(items) {
  ensureUploadProgressUI();

  clearTimeout(uploadProgressHideTimer);

  Object.keys(uploadProgressState).forEach((key) => delete uploadProgressState[key]);

  uploadProgressProcessing = false;
  stopTimeLeftTimer();
  uploadStartedAt = performance.now();
  processingStartedAt = 0;
  uploadProgressTitle.textContent = "Uploading photos...";
  uploadProgressCount.textContent = `0 / ${items.length}`;
  uploadProgressOverallBar.classList.remove("done", "error", "processing", "indeterminate");
  uploadProgressOverallBar.style.width = "0%";
  uploadProgressOverallLabel.textContent = "Starting...";
  uploadProgressTimeLeft.textContent = "";

  uploadProgressList.innerHTML = items
    .map((item) => {
      const knownSize = item.totalBytes > 0;

      uploadProgressState[item.name] = {
        loaded: 0,
        total: item.totalBytes || 0,
        done: false,
        error: false,
        indeterminate: !knownSize,
      };

      return `
        <div class="upload-progress-row" data-upload-row="${escapeHtml(item.name)}">
          <div class="upload-progress-row-top">
            <span class="upload-progress-row-name">${escapeHtml(item.name)}</span>
            <span class="upload-progress-row-status">Waiting...</span>
          </div>
          <div class="upload-progress-bar-bg">
            <div class="upload-progress-bar${knownSize ? "" : " indeterminate"}"></div>
          </div>
        </div>
      `;
    })
    .join("");

  uploadProgressPanel.classList.add("open");
}

function updateUploadProgress(name, loaded, total) {
  const state = uploadProgressState[name];
  if (!state || state.done || state.error) return;

  state.loaded = loaded;
  state.total = total;
  state.indeterminate = false;

  const row = uploadProgressList?.querySelector(`[data-upload-row="${CSS.escape(name)}"]`);
  if (row) {
    const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
    const bar = row.querySelector(".upload-progress-bar");
    const status = row.querySelector(".upload-progress-row-status");
    bar.classList.remove("indeterminate");
    bar.style.width = `${percent}%`;
    status.textContent = `${percent}% - ${formatBytes(loaded)} / ${formatBytes(total)}`;

    // Long list: keep the photo that's uploading right now in view
    // (scrolls only the list, never the page).
    if (percent > 0 && percent < 100) {
      const list = uploadProgressList;
      const rowTop = row.offsetTop - list.offsetTop;
      if (rowTop < list.scrollTop || rowTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = rowTop - list.clientHeight / 2 + row.offsetHeight / 2;
      }
    }
  }

  recalcOverallUploadProgress();
}

function completeUploadProgress(name) {
  const state = uploadProgressState[name];
  if (!state) return;

  state.done = true;
  state.loaded = state.total || state.loaded;

  const row = uploadProgressList?.querySelector(`[data-upload-row="${CSS.escape(name)}"]`);
  if (row) {
    const bar = row.querySelector(".upload-progress-bar");
    const status = row.querySelector(".upload-progress-row-status");
    bar.classList.remove("indeterminate", "error", "processing");
    bar.classList.add("done");
    status.textContent = "Done";
    status.classList.add("done");
    status.classList.remove("error");
  }

  recalcOverallUploadProgress();
  maybeFinishUploadProgress();
}

function errorUploadProgress(name) {
  const state = uploadProgressState[name];
  if (!state) return;

  state.error = true;

  const row = uploadProgressList?.querySelector(`[data-upload-row="${CSS.escape(name)}"]`);
  if (row) {
    const bar = row.querySelector(".upload-progress-bar");
    const status = row.querySelector(".upload-progress-row-status");
    bar.classList.remove("indeterminate", "done", "processing");
    bar.classList.add("error");
    status.textContent = "Failed";
    status.classList.add("error");
    status.classList.remove("done");
  }

  recalcOverallUploadProgress();
  maybeFinishUploadProgress();
}

function recalcOverallUploadProgress() {
  const entries = Object.values(uploadProgressState);
  if (!entries.length) return;

  const settled = entries.filter((state) => state.done || state.error).length;
  uploadProgressCount.textContent = `${settled} / ${entries.length}`;

  // Bytes are all sent; the server is still saving. Keep the pulse until
  // maybeFinishUploadProgress() says everything is done.
  if (uploadProgressProcessing) return;

  let loadedSum = 0;
  let totalSum = 0;
  let hasIndeterminate = false;

  entries.forEach((state) => {
    if (state.indeterminate && !state.done && !state.error) {
      hasIndeterminate = true;
      return;
    }
    loadedSum += state.loaded;
    totalSum += state.total;
  });

  if (hasIndeterminate || totalSum === 0) {
    uploadProgressOverallBar.classList.add("indeterminate");
    uploadProgressOverallLabel.textContent = "Uploading...";
    return;
  }

  uploadProgressOverallBar.classList.remove("indeterminate");
  const percent = Math.min(100, Math.round((loadedSum / totalSum) * 100));
  uploadProgressOverallBar.style.width = `${percent}%`;
  uploadProgressOverallLabel.textContent = `${percent}% · ${formatBytes(loadedSum)} / ${formatBytes(totalSum)}`;
  uploadProgressTimeLeft.textContent = uploadTimeLeftText(loadedSum, totalSum, entries.length);
}

// Time left while still sending = bytes still to send at the current speed
// + the processing that comes after.
function uploadTimeLeftText(loadedSum, totalSum, photoCount) {
  const elapsed = performance.now() - uploadStartedAt;
  // Too early to know the speed: say so instead of guessing wildly.
  if (elapsed < 400 || loadedSum <= 0) return "Working out the time left...";

  const bytesPerMs = loadedSum / elapsed;
  const uploadLeftMs = (totalSum - loadedSum) / bytesPerMs;
  return capitalize(formatTimeLeft(uploadLeftMs + estimateProcessingMs(photoCount)));
}

function maybeFinishUploadProgress() {
  const entries = Object.values(uploadProgressState);
  const allSettled = entries.every((state) => state.done || state.error);
  if (!allSettled) return;

  const anyError = entries.some((state) => state.error);
  stopTimeLeftTimer();
  uploadProgressTimeLeft.textContent = "";
  if (!anyError && processingStartedAt) {
    rememberProcessingSpeed(entries.length, performance.now() - processingStartedAt);
  }
  uploadProgressProcessing = false;
  uploadProgressOverallBar.classList.remove("processing", "indeterminate");

  if (anyError) {
    uploadProgressTitle.textContent = "Upload failed";
    uploadProgressOverallBar.classList.add("error");
    uploadProgressOverallLabel.textContent = "Nothing was saved. Check your connection and press Save again.";
    // Leave it open - admin needs to notice the failure and can close manually.
    return;
  }

  uploadProgressTitle.textContent = "Photos saved";
  uploadProgressOverallBar.style.width = "100%";
  uploadProgressOverallBar.classList.add("done");
  uploadProgressOverallLabel.textContent = "All done";

  clearTimeout(uploadProgressHideTimer);
  uploadProgressHideTimer = setTimeout(() => {
    uploadProgressPanel?.classList.remove("open");
  }, 1500);
}

// Every byte has reached the server, but it still has to resize the photos
// and store them before it answers. Show that honestly (a pulse and
// "Processing...") instead of a bar stuck at 100% that looks frozen.
function setUploadProcessing() {
  if (uploadProgressProcessing) return;
  uploadProgressProcessing = true;

  uploadProgressTitle.textContent = "Processing photos...";
  uploadProgressOverallBar.classList.remove("indeterminate");
  uploadProgressOverallBar.classList.add("processing");
  // Count down the estimate every second. Past it, say it's taking longer
  // rather than showing a negative or frozen number.
  processingStartedAt = performance.now();
  processingEstimateMs = estimateProcessingMs(Object.keys(uploadProgressState).length);
  const showProcessingTimeLeft = () => {
    const spent = performance.now() - processingStartedAt;
    const left = processingEstimateMs - spent;
    let text;
    if (left > 0) text = formatTimeLeft(left);
    else if (spent < processingEstimateMs * 1.6) text = "almost done...";
    else text = "taking a bit longer than usual, still working...";
    uploadProgressOverallLabel.textContent = "Uploaded. Saving to your store...";
    uploadProgressTimeLeft.textContent = capitalize(text);
  };
  showProcessingTimeLeft();
  stopTimeLeftTimer();
  uploadTimeLeftTimer = setInterval(showProcessingTimeLeft, 1000);

  Object.entries(uploadProgressState).forEach(([name, state]) => {
    if (state.done || state.error) return;
    const row = uploadProgressList?.querySelector(`[data-upload-row="${CSS.escape(name)}"]`);
    if (!row) return;
    row.querySelector(".upload-progress-bar").classList.add("processing");
    row.querySelector(".upload-progress-row-status").textContent = "Processing...";
  });
}
