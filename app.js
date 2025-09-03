// Milliseconds ⇄ Date/Time Converter (Vanilla JS + Luxon)
// Assumes Luxon is globally available as `luxon` (via CDN script tag)

const { DateTime } = window.luxon ?? {};

// Basic state model
const state = {
  left: { date: "", time: "", zone: "", preferLater: false },
  right: { ms: "", zone: "" },
  lastChanged: null, // 'left' | 'right'
  mode: 'dt2ms', // 'dt2ms' or 'ms2dt'
};

let updatingUI = false; // prevent feedback loops

// Elements
const el = {
  // left
  lDate: document.getElementById("left-date"),
  lTime: document.getElementById("left-time"),
  lZone: document.getElementById("left-zone"),
  lMS: document.getElementById("left-ms"),
  lISO: document.getElementById("left-iso-utc"),
  lInfo: document.getElementById("left-info"),
  lWarn: document.getElementById("left-warning"),
  lAmbi: document.getElementById("left-ambiguous"),
  lUseLater: document.getElementById("left-use-later"),

  // right
  rMS: document.getElementById("right-ms"),
  rZone: document.getElementById("right-zone"),
  rDate: document.getElementById("right-date"),
  rTime: document.getElementById("right-time"),
  rISOZone: document.getElementById("right-iso-zone"),
  rISOUTC: document.getElementById("right-iso-utc"),
  rInfo: document.getElementById("right-info"),
  rWarn: document.getElementById("right-warning"),

  // misc
  tzList: document.getElementById("tz-list"),
  copyLeftMS: document.getElementById("copy-left-ms"),
  btnNow: document.getElementById("btn-now"),

  // single card UI
  uiZone: document.getElementById("ui-zone"),
  uiMsToggle: document.getElementById("ui-ms-toggle"),
  uiDateTime: document.getElementById("ui-datetime"),
  uiMsOut: document.getElementById("ui-ms-output"),
  swapBtn: document.getElementById("swap-mode"),
  labelDT: document.getElementById("label-datetime"),
  labelMS: document.getElementById("label-ms"),
  blockDT: document.getElementById("block-dt"),
  blockMS: document.getElementById("block-ms"),
  swapArea: document.getElementById("swap-area"),
};

// Flatpickr instance (calendar)
let fp = null;

// Utilities
function supportedTimeZones() {
  if (typeof Intl.supportedValuesOf === "function") {
    try {
      const vals = Intl.supportedValuesOf("timeZone");
      if (vals && vals.length) return vals;
    } catch {}
  }
  // Fallback minimal list
  return [
    "UTC",
    "Europe/Berlin",
    "America/New_York",
    "America/Los_Angeles",
    "Asia/Kolkata",
    "Asia/Tokyo",
    "Europe/London",
    "Australia/Sydney",
    "America/Sao_Paulo",
  ];
}

function detectUserZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function pad2(n) { return n.toString().padStart(2, "0"); }
function pad3(n) { return n.toString().padStart(3, "0"); }

function clampTimeToFormat(t) {
  // Normalize time strings to HH:mm:ss[.SSS]
  if (!t) return "";
  let parts = t.split(":");
  let h = parts[0] ?? "00";
  let m = parts[1] ?? "00";
  let sAndMs = (parts[2] ?? "00").split(".");
  let s = sAndMs[0] ?? "00";
  let ms = sAndMs[1] ?? "000";
  return `${pad2(+h||0)}:${pad2(+m||0)}:${pad2(+s||0)}.${pad3(+ms||0)}`;
}

function fmtISOUTCFromMillis(ms) {
  const dt = DateTime.fromMillis(ms, { zone: "utc" });
  return dt.toISO({ suppressMilliseconds: false });
}

function setText(elm, text) { if (!elm) return; elm.textContent = text ?? ""; }
function show(elm, flag) { if (!elm) return; elm.classList.toggle("hidden", !flag); }
function saveLocal(key, val) { try { localStorage.setItem(key, val); } catch {} }
function loadLocal(key, def = "") { try { return localStorage.getItem(key) ?? def; } catch { return def; } }

function populateTimeZones() {
  const zones = supportedTimeZones();
  el.tzList.innerHTML = zones.map(z => `<option value="${z}"></option>`).join("");
}

// Resolve local date+time in zone to epoch ms
// Returns: { ok, ms, ambiguous, laterMs, invalid, message, suggestionMs }
function resolveLocalToEpoch(dateStr, timeStr, zone, preferLater = false) {
  const result = { ok: false, ms: null, ambiguous: false, laterMs: null, invalid: false, message: "", suggestionMs: null };
  if (!dateStr || !timeStr || !zone) { result.message = "Date, time, and timezone required"; return result; }
  if (!DateTime || !DateTime.fromISO) { result.message = "Luxon not loaded"; return result; }

  const normTime = clampTimeToFormat(timeStr);
  const isoLocal = `${dateStr}T${normTime}`; // no offset; interpret in zone
  let dt = DateTime.fromISO(isoLocal, { zone });

  if (!dt.isValid) {
    // Likely invalid local time (DST gap). Try to find nearest valid instant.
    const MAX_MIN = 180; // 3h window
    let nextValid = null;
    let prevValid = null;
    for (let i = 1; i <= MAX_MIN; i++) {
      const candF = DateTime.fromISO(shiftLocalMinutes(dateStr, normTime, i), { zone });
      if (candF.isValid) { nextValid = candF; break; }
    }
    for (let i = 1; i <= MAX_MIN; i++) {
      const candB = DateTime.fromISO(shiftLocalMinutes(dateStr, normTime, -i), { zone });
      if (candB.isValid) { prevValid = candB; break; }
    }
    result.invalid = true;
    result.message = "Invalid local time (likely DST gap).";
    if (nextValid) result.suggestionMs = nextValid.toMillis();
    else if (prevValid) result.suggestionMs = prevValid.toMillis();
    return result;
  }

  // Check for ambiguity by probing common shift magnitudes
  const desiredStamp = `${dateStr} ${normTime.slice(0, 8)}`; // yyyy-mm-dd HH:mm:ss
  const earlierMs = dt.toMillis();
  let laterCandidate = null;
  const tryShifts = [60, 30]; // minutes
  for (const mins of tryShifts) {
    const cand = dt.plus({ minutes: mins });
    const local = cand.setZone(zone);
    const stamp = `${local.toISODate()} ${local.toFormat("HH:mm:ss")}`;
    if (stamp === desiredStamp) { laterCandidate = cand; break; }
  }

  if (laterCandidate) {
    result.ambiguous = true;
    result.laterMs = laterCandidate.toMillis();
  }

  result.ok = true;
  result.ms = preferLater && result.laterMs != null ? result.laterMs : earlierMs;
  return result;
}

// Shift a local (date, time) string by minutes (still as local wall time)
function shiftLocalMinutes(dateStr, timeStr, deltaMinutes) {
  const [H, M, S_ms] = clampTimeToFormat(timeStr).split(":");
  const [S, MS] = S_ms.split(".");
  const base = DateTime.fromISO(`${dateStr}T${H}:${M}:${S}.${MS}`);
  const shifted = base.plus({ minutes: deltaMinutes });
  return `${shifted.toISODate()}T${shifted.toFormat("HH:mm:ss.SSS")}`;
}

function isSafeIntegerString(s) {
  if (s == null || s === "") return false;
  try {
    // Accept a leading +/- and digits
    if (!/^[-+]?\d+$/.test(s.trim())) return false;
    const bi = BigInt(s);
    const min = BigInt(Number.MIN_SAFE_INTEGER);
    const max = BigInt(Number.MAX_SAFE_INTEGER);
    return bi >= min && bi <= max;
  } catch {
    return false;
  }
}

// UI update helpers (batch with rAF to avoid jank)
let pending = false;
function scheduleRender() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    render();
  });
}

function render() {
  updatingUI = true;
  // Write basic inputs from state (do not overwrite user if same)
  if (el.lDate && el.lDate.value !== state.left.date) el.lDate.value = state.left.date;
  if (el.lTime && el.lTime.value !== state.left.time.replace(/\.(\d{3})$/, "")) {
    // <input type=time> doesn't show milliseconds; keep HH:mm:ss
    el.lTime.value = state.left.time.slice(0, 8) || "";
  }
  if (el.lZone && el.lZone.value !== state.left.zone) el.lZone.value = state.left.zone;
  if (el.rMS && el.rMS.value !== state.right.ms) el.rMS.value = state.right.ms;
  if (el.rZone && el.rZone.value !== state.right.zone) el.rZone.value = state.right.zone;
  if (el.lUseLater) el.lUseLater.checked = !!state.left.preferLater;

  // Single-card bindings
  if (el.uiZone && el.uiZone.value !== state.left.zone) el.uiZone.value = state.left.zone;
  if (fp && state.left.date && state.left.time) {
    const base = `${state.left.date}T${state.left.time.slice(0,8)}`;
    // Set without firing change
    fp.setDate(base, false, "Y-m-d\TH:i:S");
    applyMsToAltInput();
  }
  if (el.uiMsOut && state.right.ms != null && el.uiMsOut.value !== String(state.right.ms)) el.uiMsOut.value = String(state.right.ms || "");
  // Mode-specific UI toggles
  if (el.swapBtn) el.swapBtn.setAttribute('aria-pressed', state.mode === 'ms2dt' ? 'true' : 'false');
  // Always show top block as Input, bottom as Output. We reorder blocks.
  reorderBlocksForMode();
  if (el.labelDT) el.labelDT.textContent = state.mode === 'dt2ms' ? 'Date & Time (Input)' : 'Date & Time (Output)';
  if (el.labelMS) el.labelMS.textContent = state.mode === 'dt2ms' ? 'Milliseconds (Output)' : 'Milliseconds (Input)';
  if (el.uiMsOut) {
    el.uiMsOut.readOnly = state.mode === 'dt2ms';
    try { el.uiMsOut.toggleAttribute('readonly', state.mode === 'dt2ms'); } catch {}
    // Visual cue
    el.uiMsOut.classList.toggle('active-input', state.mode === 'ms2dt');
  }
  if (fp) {
    if (fp.altInput) fp.altInput.disabled = state.mode === 'ms2dt';
    if (fp.altInput) fp.altInput.classList.toggle('active-input', state.mode === 'dt2ms');
    if (fp.input) fp.input.disabled = state.mode === 'ms2dt';
  } else if (el.uiDateTime) {
    el.uiDateTime.disabled = state.mode === 'ms2dt';
    el.uiDateTime.classList.toggle('active-input', state.mode === 'dt2ms');
  }
  updatingUI = false;

  // Compute depending on lastChanged
  if (state.lastChanged === "left") {
    computeLeftToRight();
  } else if (state.lastChanged === "right") {
    computeRightToLeft();
  } else {
    // Initial paint: try compute if we have enough
    if (state.left.date && state.left.time && state.left.zone) {
      computeLeftToRight();
    } else if (state.right.ms && state.right.zone) {
      computeRightToLeft();
    }
  }

  // After compute, ensure single-card fields reflect latest state
  if (el.uiZone && el.uiZone.value !== state.left.zone) el.uiZone.value = state.left.zone;
  if (fp && state.left.date && state.left.time) {
    const base2 = `${state.left.date}T${state.left.time.slice(0,8)}`;
    fp.setDate(base2, false, "Y-m-d\TH:i:S");
    applyMsToAltInput();
  }
  if (el.uiMsOut && state.right.ms != null && el.uiMsOut.value !== String(state.right.ms)) el.uiMsOut.value = String(state.right.ms || "");
}

// Show/hide .SSS directly in the visible Date & Time field (Flatpickr alt input)
function applyMsToAltInput() {
  if (!fp || !fp.altInput) return;
  const showMs = !!(el.uiMsToggle && el.uiMsToggle.checked);
  // Base visible value from flatpickr (e.g., dd/mm/yyyy, HH:mm:ss)
  let val = fp.altInput.value || "";
  // Strip existing .SSS, if present
  val = val.replace(/\.\d{1,3}\s*$/, "");
  if (showMs && state.left.time) {
    const ms = (state.left.time.split(".")[1] || "000").slice(0, 3).padStart(3, "0");
    fp.altInput.value = `${val}.${ms}`;
  } else {
    fp.altInput.value = val;
  }
  // Clear any separate hint if it exists
  if (el.dtMsHint) setText(el.dtMsHint, "");
}

function isDTTop() {
  // In dt2ms mode, DateTime block is the input (top).
  return state.mode === 'dt2ms';
}

function reorderBlocksForMode() {
  const parent = el.swapArea && el.swapArea.parentNode;
  if (!parent || !el.blockDT || !el.blockMS || !el.swapArea) return;
  if (state.mode === 'dt2ms') {
    // [DT] [swap] [MS]
    if (parent.children[0] !== el.blockDT || el.swapArea.previousSibling !== el.blockDT) {
      parent.insertBefore(el.blockDT, el.swapArea);
    }
    if (el.swapArea.nextSibling !== el.blockMS) {
      parent.insertBefore(el.blockMS, el.swapArea.nextSibling);
    }
  } else {
    // [MS] [swap] [DT]
    if (parent.children[0] !== el.blockMS || el.swapArea.previousSibling !== el.blockMS) {
      parent.insertBefore(el.blockMS, el.swapArea);
    }
    if (el.swapArea.nextSibling !== el.blockDT) {
      parent.insertBefore(el.blockDT, el.swapArea.nextSibling);
    }
  }
}

function computeLeftToRight() {
  const { date, time, zone, preferLater } = state.left;
  clearHints();
  const r = resolveLocalToEpoch(date, time, zone, preferLater);
  if (!r.ok) {
    if (el.lMS) el.lMS.value = "";
    setText(el.lISO, "");
    setText(el.lInfo, r.message || "");
    show(el.lAmbi, false);
    if (r.invalid && r.suggestionMs != null) {
      setText(el.lWarn, `Invalid local time. Nearest valid instant is ${fmtISOUTCFromMillis(r.suggestionMs)}.`);
    }
    if (el.uiMsOut) el.uiMsOut.value = "";
    return;
  }

  // Update left outputs
  const msStr = String(r.ms);
  if (el.lMS) el.lMS.value = msStr;
  setText(el.lISO, fmtISOUTCFromMillis(r.ms));
  show(el.lAmbi, !!r.ambiguous);
  if (el.uiMsOut) el.uiMsOut.value = msStr;

  // Cross-panel sync: update right
  updatingUI = true;
  state.right.ms = msStr;
  // Keep right zone unchanged (panels independent)
  updatingUI = false;
  writeRightFromMillis();
}

function computeRightToLeft() {
  clearHints();
  const msStr = (state.right.ms || "").trim();
  const zone = state.right.zone;
  if (!msStr || !zone) {
    writeRightFromMillis();
    return;
  }

  let warn = "";
  let n;
  if (isSafeIntegerString(msStr)) {
    n = Number(msStr);
  } else {
    // Try Number but warn about precision if not safe
    const maybe = Number(msStr);
    if (!Number.isFinite(maybe)) {
      setText(el.rWarn, "Milliseconds must be a finite integer.");
      writeRightFromMillis();
      return;
    }
    if (!Number.isSafeInteger(maybe)) {
      warn = "Value exceeds JavaScript's safe integer; conversion may be imprecise.";
    }
    n = maybe;
  }

  const dtZ = DateTime.fromMillis(n).setZone(zone);
  if (!dtZ.isValid) {
    setText(el.rWarn, "Invalid milliseconds for Date range.");
    writeRightFromMillis();
    return;
  }

  // Outputs
  setText(el.rDate, dtZ.toISODate());
  setText(el.rTime, dtZ.toFormat("HH:mm:ss"));
  setText(el.rISOZone, dtZ.toISO({ suppressMilliseconds: false }));
  setText(el.rISOUTC, dtZ.toUTC().toISO({ suppressMilliseconds: false }));
  if (warn) setText(el.rWarn, warn);

  // Cross-panel sync (do not overwrite left zone)
  updatingUI = true;
  state.left.date = dtZ.toISODate();
  state.left.time = dtZ.toFormat("HH:mm:ss.SSS");
  updatingUI = false;
  // In single-card ms→dt mode, do not immediately recompute back to ms.
}

function writeRightFromMillis() {
  const msStr = state.right.ms;
  if (!msStr) {
    setText(el.rDate, "");
    setText(el.rTime, "");
    setText(el.rISOZone, "");
    setText(el.rISOUTC, "");
    return;
  }

  if (!state.right.zone) return; // need zone to render

  let n;
  let warn = "";
  if (isSafeIntegerString(msStr)) n = Number(msStr);
  else {
    const maybe = Number(msStr);
    if (!Number.isFinite(maybe)) {
      setText(el.rWarn, "Milliseconds must be a finite integer.");
      return;
    }
    if (!Number.isSafeInteger(maybe)) warn = "Value exceeds JavaScript's safe integer; conversion may be imprecise.";
    n = maybe;
  }
  const dtZ = DateTime.fromMillis(n).setZone(state.right.zone);
  if (!dtZ.isValid) {
    setText(el.rWarn, "Invalid milliseconds for Date range.");
    return;
  }
  setText(el.rDate, dtZ.toISODate());
  setText(el.rTime, dtZ.toFormat("HH:mm:ss"));
  setText(el.rISOZone, dtZ.toISO({ suppressMilliseconds: false }));
  setText(el.rISOUTC, dtZ.toUTC().toISO({ suppressMilliseconds: false }));
  if (warn) setText(el.rWarn, warn);
}

function clearHints() {
  setText(el.lInfo, "");
  setText(el.lWarn, "");
  setText(el.rInfo, "");
  setText(el.rWarn, "");
}

// Event wiring
function addInputListeners() {
  // Left inputs
  if (el.lDate) el.lDate.addEventListener("input", () => { if (updatingUI) return; state.left.date = el.lDate.value; state.lastChanged = "left"; scheduleRender(); });
  if (el.lTime) el.lTime.addEventListener("input", () => { if (updatingUI) return; const t = el.lTime.value; state.left.time = clampTimeToFormat(t); state.lastChanged = "left"; scheduleRender(); });
  if (el.lZone) el.lZone.addEventListener("input", () => { if (updatingUI) return; state.left.zone = el.lZone.value; saveLocal("tz-left", state.left.zone); state.lastChanged = "left"; scheduleRender(); });
  if (el.lUseLater) el.lUseLater.addEventListener("change", () => { if (updatingUI) return; state.left.preferLater = el.lUseLater.checked; state.lastChanged = "left"; scheduleRender(); });

  // Right inputs
  el.rMS.addEventListener("input", () => { if (updatingUI) return; state.right.ms = el.rMS.value.trim(); state.lastChanged = "right"; scheduleRender(); });
  el.rZone.addEventListener("input", () => { if (updatingUI) return; state.right.zone = el.rZone.value; saveLocal("tz-right", state.right.zone); state.lastChanged = "right"; scheduleRender(); });

  // Clear buttons (event delegation)
  document.body.addEventListener("click", (e) => {
    const btn = e.target.closest(".btn-icon.clear");
    if (!btn) return;
    const targetId = btn.getAttribute("data-clear");
    const input = targetId && document.getElementById(targetId);
    if (input) {
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });

  // Copy button
  if (el.copyLeftMS) el.copyLeftMS.addEventListener("click", async () => {
    const val = el.lMS.value;
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      const prev = el.copyLeftMS.textContent;
      el.copyLeftMS.textContent = "Copied!";
      setTimeout(() => (el.copyLeftMS.textContent = prev), 800);
    } catch {}
  });

  // Now button
  if (el.btnNow) el.btnNow.addEventListener("click", () => {
    const now = Date.now();
    state.right.ms = String(now);
    if (!state.right.zone) {
      state.right.zone = state.left.zone || detectUserZone();
    }
    state.lastChanged = "right";
    scheduleRender();
  });

  // Single-card UI listeners
  if (el.uiZone) {
    el.uiZone.addEventListener("input", () => {
      if (updatingUI) return;
      const z = el.uiZone.value;
      state.left.zone = z;
      state.right.zone = z; // keep unified for single-card
      saveLocal("tz-left", z);
      saveLocal("tz-right", z);
      state.lastChanged = state.mode === 'dt2ms' ? 'left' : 'right';
      scheduleRender();
    });
  }
  if (el.uiMsToggle) {
    el.uiMsToggle.addEventListener("change", () => {
      // Only affects whether we keep/show milliseconds; for Flatpickr we'll keep ms=000
      if (state.left.date && state.left.time) { state.lastChanged = state.mode === 'dt2ms' ? "left" : "right"; scheduleRender(); }
    });
  }
  if (el.uiDateTime) {
    const handle = () => {
      if (updatingUI) return;
      if (state.mode !== 'dt2ms') return;
      const v = el.uiDateTime.value; // format per flatpickr dateFormat
      if (!v) { state.left.date = ""; state.left.time = ""; state.lastChanged = "left"; scheduleRender(); return; }
      const [d, t] = v.split("T");
      state.left.date = d;
      const [hh, mm, ssRaw = "00"] = (t || "").split(":");
      const ss = (ssRaw || "00").replace(/\D.*/, "");
      const ms = state.left.time?.split(".")[1] || "000"; // keep previous ms
      state.left.time = `${pad2(+hh||0)}:${pad2(+mm||0)}:${pad2(+ss||0)}.${pad3(+ms||0)}`;
      state.lastChanged = "left";
      scheduleRender();
    };
    el.uiDateTime.addEventListener("change", handle);
    el.uiDateTime.addEventListener("input", handle);
  }

  // When in ms2dt mode, the milliseconds field acts as input
  if (el.uiMsOut) {
    el.uiMsOut.addEventListener('input', () => {
      if (updatingUI) return;
      if (state.mode !== 'ms2dt') return;
      state.right.ms = el.uiMsOut.value.trim();
      state.lastChanged = 'right';
      scheduleRender();
    });
  }

  if (el.swapBtn) {
    el.swapBtn.addEventListener('click', () => {
      state.mode = state.mode === 'dt2ms' ? 'ms2dt' : 'dt2ms';
      state.lastChanged = state.mode === 'dt2ms' ? 'left' : 'right';
      scheduleRender();
    });
  }
}

// Init
function init() {
  populateTimeZones();
  addInputListeners();

  const userZone = detectUserZone();
  state.left.zone = loadLocal("tz-left", userZone);
  state.right.zone = loadLocal("tz-right", userZone);

  // Pre-fill time with current local time seconds
  const now = DateTime.now();
  state.left.date = now.toISODate();
  state.left.time = `${now.toFormat("HH:mm:ss")}.000`;
  state.right.ms = String(now.toMillis());
  state.lastChanged = "left";

  // Init Flatpickr calendar/time picker
  if (window.flatpickr && el.uiDateTime) {
    fp = window.flatpickr(el.uiDateTime, {
      enableTime: true,
      enableSeconds: true,
      time_24hr: true,
      allowInput: true,
      altInput: true,
      altFormat: "d/m/Y, H:i:S",
      dateFormat: "Y-m-d\\TH:i:S",
      defaultDate: `${state.left.date}T${state.left.time.slice(0,8)}`,
    });
  }
  scheduleRender();

  // Small console test harness to verify examples
  setTimeout(runExamples, 0);
}

document.addEventListener("DOMContentLoaded", init);

// Example tests (console)
function runExamples() {
  try {
    console.group("Examples");
    // 1970-01-01 00:00:00 UTC -> 0 ms
    const zero = DateTime.fromISO("1970-01-01T00:00:00.000Z");
    console.log("Epoch zero UTC toMillis:", zero.toMillis());

    // DST gap: Europe/Berlin 2025-03-30 02:30 -> invalid
    const gap = resolveLocalToEpoch("2025-03-30", "02:30:00.000", "Europe/Berlin", false);
    console.log("Berlin gap 2025-03-30 02:30:", gap);

    // DST fold: America/New_York 2025-11-02 01:30 -> ambiguous
    const foldEarly = resolveLocalToEpoch("2025-11-02", "01:30:00.000", "America/New_York", false);
    const foldLate = resolveLocalToEpoch("2025-11-02", "01:30:00.000", "America/New_York", true);
    console.log("NY fold earlier ms:", foldEarly.ms, "later ms:", foldLate.ms, "ambiguous:", foldEarly.ambiguous || foldLate.ambiguous);

    // -2208988800000 -> 1900-01-01T00:00:00Z
    const old = DateTime.fromMillis(-2208988800000, { zone: "utc" });
    console.log("1900-01-01 UTC from ms:", old.toISO());
    console.groupEnd();
  } catch {}
}
