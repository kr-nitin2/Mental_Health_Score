/* ==========================================================
   Student Mental Health Score Predictor — frontend logic
   Talks to the FastAPI backend: POST /predict
   ========================================================== */

// ---------- Configuration ----------
const API_BASE = "https://mental-health-score-6g8h.onrender.com";
const REQUEST_TIMEOUT_MS = 20000;

// The backend does not say what range the score is on.
// Change these two numbers to match your dataset; they only affect the gauge.
const SCORE_MIN = 0;
const SCORE_MAX = 10;

// ---------- Field rules (mirror the Pydantic StudentData model) ----------
const NUMBER_FIELDS = {
  age:                     { label: "Age", min: 0, max: 100, integer: true },
  avg_daily_usage_hours:   { label: "Daily usage", min: 4, max: 24, integer: false },
  daily_unlocks:           { label: "Phone unlocks", min: 0, max: null, integer: true },
  study_hours:             { label: "Study hours", min: 4, max: 24, integer: false },
  physical_activity_hours: { label: "Physical activity", min: 0, max: 24, integer: false },
  sleep_hours_per_night:   { label: "Sleep", min: 0, max: 24, integer: false },
};

const CHOICE_FIELDS = {
  gender:         "Choose a gender.",
  academic_level: "Choose an academic level.",
  purpose_of_use: "Choose a main purpose of use.",
  stress_level:   "Choose a stress level.",
};

const FIELD_LABELS = {
  age: "Age",
  gender: "Gender",
  country: "Country",
  academic_level: "Academic level",
  most_used_platform: "Most used platform",
  purpose_of_use: "Purpose of use",
  avg_daily_usage_hours: "Daily usage",
  daily_unlocks: "Phone unlocks",
  study_hours: "Study hours",
  physical_activity_hours: "Physical activity",
  sleep_hours_per_night: "Sleep",
  stress_level: "Stress level",
};

// ---------- Elements ----------
const form = document.getElementById("predict-form");
const submitBtn = document.getElementById("submit-btn");
const resetBtn = document.getElementById("reset-btn");
const retryBtn = document.getElementById("retry-btn");
const resultCard = document.querySelector(".result-card");
const resultPanel = document.querySelector(".result-panel");

const states = {
  idle: document.getElementById("state-idle"),
  loading: document.getElementById("state-loading"),
  result: document.getElementById("state-result"),
  error: document.getElementById("state-error"),
};

const scoreValue = document.getElementById("score-value");
const scoreScale = document.getElementById("score-scale");
const gaugeFill = document.getElementById("gauge-fill");
const errorTitle = document.getElementById("error-title");
const errorMessage = document.getElementById("error-message");
const errorList = document.getElementById("error-list");
const hoursNote = document.getElementById("hours-note");
const apiStatus = document.getElementById("api-status");
const apiStatusText = document.getElementById("api-status-text");

const GAUGE_LENGTH = 2 * Math.PI * 58; // matches r="58" in index.html
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

document.getElementById("base-url").textContent = API_BASE;

// ---------- UI state helpers ----------
function showState(name) {
  Object.entries(states).forEach(([key, el]) => { el.hidden = key !== name; });
  resultCard.dataset.mode = name;
}

function setLoading(isLoading) {
  submitBtn.disabled = isLoading;
  submitBtn.textContent = isLoading ? "Predicting…" : "Predict score";
}

function fieldWrapper(name) {
  const slot = document.querySelector(`[data-error-for="${name}"]`);
  return slot ? slot.closest(".field") : null;
}

function setFieldError(name, message) {
  const wrapper = fieldWrapper(name);
  if (!wrapper) return;
  wrapper.classList.add("invalid");
  wrapper.querySelector(".error").textContent = message;
}

function clearFieldError(name) {
  const wrapper = fieldWrapper(name);
  if (!wrapper) return;
  wrapper.classList.remove("invalid");
  wrapper.querySelector(".error").textContent = "";
}

function clearAllErrors() {
  document.querySelectorAll(".field.invalid").forEach((el) => {
    el.classList.remove("invalid");
    el.querySelector(".error").textContent = "";
  });
}

function focusField(name) {
  const el = form.elements[name];
  if (!el) return;
  // RadioNodeList has no focus(); focus the first radio instead
  (el.length ? el[0] : el).focus();
}

// ---------- Validation ----------
function readValue(name) {
  const el = form.elements[name];
  return el.value !== undefined ? String(el.value).trim() : "";
}

function validate() {
  const errors = {};

  Object.entries(NUMBER_FIELDS).forEach(([name, rule]) => {
    const raw = readValue(name);
    if (raw === "") { errors[name] = `Enter ${rule.label.toLowerCase()}.`; return; }

    const num = Number(raw);
    if (!Number.isFinite(num)) { errors[name] = "Enter a valid number."; return; }
    if (rule.integer && !Number.isInteger(num)) { errors[name] = "Use a whole number."; return; }
    if (rule.min !== null && num < rule.min) { errors[name] = `Must be at least ${rule.min}.`; return; }
    if (rule.max !== null && num > rule.max) { errors[name] = `Must be at most ${rule.max}.`; }
  });

  if (readValue("country") === "") errors.country = "Enter a country.";
  if (readValue("most_used_platform") === "") errors.most_used_platform = "Choose a platform.";

  Object.entries(CHOICE_FIELDS).forEach(([name, message]) => {
    if (!form.elements[name].value) errors[name] = message;
  });

  return errors;
}

function buildPayload() {
  const payload = {
    gender: readValue("gender"),
    country: readValue("country"),
    academic_level: readValue("academic_level"),
    most_used_platform: readValue("most_used_platform"),
    purpose_of_use: readValue("purpose_of_use"),
    stress_level: readValue("stress_level"),
  };
  Object.keys(NUMBER_FIELDS).forEach((name) => { payload[name] = Number(readValue(name)); });
  return payload;
}

function updateHoursNote() {
  const names = ["avg_daily_usage_hours", "study_hours", "physical_activity_hours", "sleep_hours_per_night"];
  const values = names.map((n) => Number(readValue(n)));
  const allFilled = names.every((n) => readValue(n) !== "");
  const total = values.reduce((sum, v) => sum + (Number.isFinite(v) ? v : 0), 0);
  hoursNote.hidden = !(allFilled && total > 24);
}

// ---------- Result rendering ----------
function animateScore(target) {
  const fraction = Math.min(1, Math.max(0, (target - SCORE_MIN) / (SCORE_MAX - SCORE_MIN)));
  const offset = GAUGE_LENGTH * (1 - fraction);

  scoreScale.textContent = `on a scale of ${SCORE_MIN} to ${SCORE_MAX}`;

  if (reduceMotion) {
    scoreValue.textContent = target.toFixed(2);
    gaugeFill.style.strokeDashoffset = offset;
    return;
  }

  // Reset, then let the browser paint before animating
  gaugeFill.style.transition = "none";
  gaugeFill.style.strokeDashoffset = GAUGE_LENGTH;
  void gaugeFill.getBoundingClientRect();
  gaugeFill.style.transition = "";
  gaugeFill.style.strokeDashoffset = offset;

  const duration = 1000;
  const start = performance.now();
  function tick(now) {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    scoreValue.textContent = (target * eased).toFixed(2);
    if (t < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

function showResult(score) {
  showState("result");
  animateScore(score);
}

function showError(title, message, details = []) {
  errorTitle.textContent = title;
  errorMessage.textContent = message;
  errorList.replaceChildren();

  details.forEach(({ field, text }) => {
    const li = document.createElement("li");
    const b = document.createElement("b");
    b.textContent = `${field}: `;
    li.append(b, document.createTextNode(text));
    errorList.appendChild(li);
  });
  errorList.hidden = details.length === 0;

  showState("error");
}

// ---------- API ----------
async function requestPrediction(payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${API_BASE}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    let body = null;
    try { body = await response.json(); } catch { /* non-JSON body */ }

    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      error.body = body;
      throw error;
    }

    if (!body || typeof body.predicted_mental_health_score !== "number") {
      const error = new Error("Unexpected response");
      error.status = "shape";
      throw error;
    }

    return body.predicted_mental_health_score;
  } finally {
    clearTimeout(timer);
  }
}

// FastAPI 422 body: { detail: [{ loc: ["body", "age"], msg: "...", type: "..." }] }
function handleValidationResponse(body) {
  const details = [];
  const detail = body && Array.isArray(body.detail) ? body.detail : [];

  detail.forEach((item) => {
    const field = Array.isArray(item.loc) ? item.loc[item.loc.length - 1] : null;
    const text = item.msg || "Invalid value.";
    if (field && fieldWrapper(field)) setFieldError(field, text);
    details.push({ field: FIELD_LABELS[field] || String(field || "Request"), text });
  });

  showError(
    "The server rejected some values",
    "Fix the highlighted fields and try again.",
    details
  );

  if (detail.length) {
    const first = Array.isArray(detail[0].loc) ? detail[0].loc[detail[0].loc.length - 1] : null;
    if (first) focusField(first);
  }
}

function handleRequestError(error) {
  if (error.name === "AbortError") {
    showError(
      "The request timed out",
      `The server did not answer within ${REQUEST_TIMEOUT_MS / 1000} seconds. Check that it is still running, then try again.`
    );
    return;
  }

  if (error.status === 422) {
    handleValidationResponse(error.body);
    return;
  }

  if (typeof error.status === "number") {
    const serverText = error.body && typeof error.body.detail === "string" ? ` ${error.body.detail}` : "";
    if (error.status >= 500) {
      showError(
        "The server hit an error",
        `The model could not produce a prediction (HTTP ${error.status}).${serverText} Check the uvicorn terminal for the traceback.`
      );
    } else {
      showError("The request was not accepted", `The server replied with HTTP ${error.status}.${serverText}`);
    }
    return;
  }

  if (error.status === "shape") {
    showError(
      "Unexpected response",
      "The server replied, but without a predicted_mental_health_score number."
    );
    return;
  }

  // fetch() itself failed: server down, wrong port, or blocked by CORS
  showError(
    "Can't reach the API",
    `No response from ${API_BASE}. Start the server with: python -m uvicorn main:app --reload`
  );
}

async function checkApi() {
  try {
    const response = await fetch(`${API_BASE}/`, { method: "GET" });
    if (!response.ok) throw new Error();
    apiStatus.dataset.state = "online";
    apiStatusText.textContent = "API online";
  } catch {
    apiStatus.dataset.state = "offline";
    apiStatusText.textContent = "API offline";
  }
}

// ---------- Events ----------
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearAllErrors();

  const errors = validate();
  const names = Object.keys(errors);
  if (names.length) {
    names.forEach((name) => setFieldError(name, errors[name]));
    showError(
      "Some fields need attention",
      "Complete the highlighted fields, then predict again.",
      names.map((name) => ({ field: FIELD_LABELS[name], text: errors[name] }))
    );
    focusField(names[0]);
    return;
  }

  setLoading(true);
  showState("loading");
  if (window.matchMedia("(max-width: 900px)").matches) {
    resultPanel.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  }

  try {
    const score = await requestPrediction(buildPayload());
    apiStatus.dataset.state = "online";
    apiStatusText.textContent = "API online";
    showResult(score);
  } catch (error) {
    if (!error.status || error.name === "AbortError") {
      apiStatus.dataset.state = "offline";
      apiStatusText.textContent = "API offline";
    }
    handleRequestError(error);
  } finally {
    setLoading(false);
  }
});

resetBtn.addEventListener("click", () => {
  form.reset();
  clearAllErrors();
  hoursNote.hidden = true;
  showState("idle");
});

retryBtn.addEventListener("click", () => {
  showState("idle");
  form.requestSubmit();
});

// Clear a field's error as soon as the person edits it
form.addEventListener("input", (event) => {
  const name = event.target.name;
  if (name) clearFieldError(name);
  updateHoursNote();
});

form.addEventListener("change", (event) => {
  if (event.target.name) clearFieldError(event.target.name);
});

// ---------- Init ----------
showState("idle");
checkApi();
