// === To-Do dashboard logic ===
//
// tasks.json is the source of truth from the repo. On every page load we fetch
// it fresh, so anything Claude adds (whiteboard tasks) shows up immediately.
// Anything you change locally (the + button, checkboxes, edits, deletes) that
// hasn't been synced yet is kept separately in localStorage as "overrides" and
// layered on top of the fresh fetch, so your unsynced work never gets lost.
// The Sync button flattens overrides + base into one file and downloads it —
// that's the copy that should get committed back into tasks.json.

const BASE_CACHE_KEY = "todoDashboard_base_v2";
const OVERRIDES_KEY = "todoDashboard_overrides_v2";

const DEFAULT_LABELS = [
  { name: "Research", color: "rgb(70, 130, 180)" },
  { name: "Teaching", color: "rgb(0, 40, 82)" },
  { name: "Admin", color: "rgb(219, 150, 52)" },
  { name: "Personal", color: "#5c8a5c" },
  { name: "Website", color: "#7d5a8c" },
];

let baseTasks = [];
let overrides = { newTasks: [], edits: {}, deletes: [] };
let tasks = [];
let currentView = "active";
let activeLabelFilter = null;
let searchTerm = "";
let editingTaskId = null;

const els = {
  taskList: document.getElementById("taskList"),
  labelFilters: document.getElementById("labelFilters"),
  viewToggle: document.getElementById("viewToggle"),
  searchBox: document.getElementById("searchBox"),
  achievementsList: document.getElementById("achievementsList"),
  statTotal: document.getElementById("statTotal"),
  statOpen: document.getElementById("statOpen"),
  statDone: document.getElementById("statDone"),
  statRate: document.getElementById("statRate"),
  addTaskBtn: document.getElementById("addTaskBtn"),
  syncBtn: document.getElementById("syncBtn"),
  syncStatus: document.getElementById("syncStatus"),
  modal: document.getElementById("taskModal"),
  modalTitle: document.getElementById("modalTitle"),
  titleInput: document.getElementById("taskTitleInput"),
  descInput: document.getElementById("taskDescInput"),
  labelInput: document.getElementById("taskLabelInput"),
  saveBtn: document.getElementById("saveTaskBtn"),
  cancelBtn: document.getElementById("cancelModalBtn"),
  deleteBtn: document.getElementById("deleteTaskBtn"),
};

function uid() {
  return "t-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}

function labelColor(name) {
  const found = DEFAULT_LABELS.find((l) => l.name === name);
  return found ? found.color : "#888";
}

function loadOverrides() {
  const raw = localStorage.getItem(OVERRIDES_KEY);
  if (!raw) return { newTasks: [], edits: {}, deletes: [] };
  try {
    const parsed = JSON.parse(raw);
    return {
      newTasks: parsed.newTasks || [],
      edits: parsed.edits || {},
      deletes: parsed.deletes || [],
    };
  } catch (e) {
    return { newTasks: [], edits: {}, deletes: [] };
  }
}

function saveOverrides() {
  localStorage.setItem(OVERRIDES_KEY, JSON.stringify(overrides));
}

function hasUnsyncedChanges() {
  return overrides.newTasks.length > 0 || Object.keys(overrides.edits).length > 0 || overrides.deletes.length > 0;
}

function computeWorkingTasks() {
  const merged = baseTasks
    .filter((t) => !overrides.deletes.includes(t.id))
    .map((t) => (overrides.edits[t.id] ? { ...t, ...overrides.edits[t.id] } : t));
  return merged.concat(overrides.newTasks);
}

async function init() {
  try {
    const res = await fetch("tasks.json", { cache: "no-store" });
    baseTasks = await res.json();
    localStorage.setItem(BASE_CACHE_KEY, JSON.stringify(baseTasks));
  } catch (e) {
    const cached = localStorage.getItem(BASE_CACHE_KEY);
    baseTasks = cached ? JSON.parse(cached) : [];
  }

  overrides = loadOverrides();
  tasks = computeWorkingTasks();

  buildLabelFilters();
  buildLabelSelect();
  render();
}

function refresh() {
  tasks = computeWorkingTasks();
  saveOverrides();
  render();
}

function buildLabelFilters() {
  els.labelFilters.innerHTML = "";
  const allChip = document.createElement("button");
  allChip.className = "label-chip" + (activeLabelFilter === null ? " active" : "");
  allChip.textContent = "All labels";
  if (activeLabelFilter === null) allChip.style.background = "var(--navy)";
  allChip.onclick = () => {
    activeLabelFilter = null;
    buildLabelFilters();
    render();
  };
  els.labelFilters.appendChild(allChip);

  DEFAULT_LABELS.forEach((label) => {
    const chip = document.createElement("button");
    chip.className = "label-chip" + (activeLabelFilter === label.name ? " active" : "");
    chip.textContent = label.name;
    if (activeLabelFilter === label.name) chip.style.background = label.color;
    chip.onclick = () => {
      activeLabelFilter = activeLabelFilter === label.name ? null : label.name;
      buildLabelFilters();
      render();
    };
    els.labelFilters.appendChild(chip);
  });
}

function buildLabelSelect() {
  els.labelInput.innerHTML = "";
  DEFAULT_LABELS.forEach((label) => {
    const opt = document.createElement("option");
    opt.value = label.name;
    opt.textContent = label.name;
    els.labelInput.appendChild(opt);
  });
}

function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function getFiltered() {
  return tasks.filter((t) => {
    if (currentView === "active" && t.status !== "open") return false;
    if (currentView === "done" && t.status !== "done") return false;
    if (activeLabelFilter && t.label !== activeLabelFilter) return false;
    if (searchTerm) {
      const hay = (t.title + " " + t.description).toLowerCase();
      if (!hay.includes(searchTerm.toLowerCase())) return false;
    }
    return true;
  });
}

function render() {
  const filtered = getFiltered().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  els.taskList.innerHTML = "";

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No tasks here. Add one with the + button.";
    els.taskList.appendChild(empty);
  }

  filtered.forEach((task) => {
    const card = document.createElement("div");
    card.className = "task-card" + (task.status === "done" ? " done" : "");
    card.style.borderLeftColor = labelColor(task.label);

    const check = document.createElement("input");
    check.type = "checkbox";
    check.className = "task-check";
    check.checked = task.status === "done";
    check.onclick = (e) => {
      e.stopPropagation();
      toggleDone(task.id);
    };

    const body = document.createElement("div");
    body.className = "task-body";
    body.onclick = () => openModal(task);

    const title = document.createElement("p");
    title.className = "task-title";
    title.textContent = task.title;

    const desc = document.createElement("p");
    desc.className = "task-desc";
    desc.textContent = task.description || "";

    const meta = document.createElement("div");
    meta.className = "task-meta";

    const labelChip = document.createElement("span");
    labelChip.className = "task-label-chip";
    labelChip.textContent = task.label;
    labelChip.style.background = labelColor(task.label);

    const date = document.createElement("span");
    date.className = "task-date";
    date.textContent = task.status === "done" ? "Done " + formatDate(task.completedAt) : formatDate(task.createdAt);

    meta.appendChild(labelChip);
    meta.appendChild(date);

    if (task.source === "whiteboard") {
      const src = document.createElement("span");
      src.className = "task-source";
      src.textContent = "from whiteboard";
      meta.appendChild(src);
    }

    body.appendChild(title);
    if (task.description) body.appendChild(desc);
    body.appendChild(meta);

    card.appendChild(check);
    card.appendChild(body);
    els.taskList.appendChild(card);
  });

  renderStats();
  renderAchievements();
  updateSyncStatus();
}

function renderStats() {
  const total = tasks.length;
  const done = tasks.filter((t) => t.status === "done").length;
  const open = total - done;
  const rate = total === 0 ? 0 : Math.round((done / total) * 100);
  els.statTotal.textContent = total;
  els.statOpen.textContent = open;
  els.statDone.textContent = done;
  els.statRate.textContent = rate + "%";
}

function renderAchievements() {
  const done = tasks
    .filter((t) => t.status === "done")
    .sort((a, b) => new Date(b.completedAt || 0) - new Date(a.completedAt || 0))
    .slice(0, 6);
  els.achievementsList.innerHTML = "";
  if (done.length === 0) {
    const li = document.createElement("li");
    li.textContent = "Nothing completed yet.";
    els.achievementsList.appendChild(li);
    return;
  }
  done.forEach((t) => {
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = t.title;
    const date = document.createElement("span");
    date.className = "ach-date";
    date.textContent = formatDate(t.completedAt);
    li.appendChild(label);
    li.appendChild(date);
    els.achievementsList.appendChild(li);
  });
}

function setOverrideForTask(id, patch) {
  const isLocalOnly = overrides.newTasks.some((t) => t.id === id);
  if (isLocalOnly) {
    overrides.newTasks = overrides.newTasks.map((t) => (t.id === id ? { ...t, ...patch } : t));
  } else {
    overrides.edits[id] = { ...(overrides.edits[id] || {}), ...patch };
  }
}

function toggleDone(id) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return;
  const patch =
    task.status === "open"
      ? { status: "done", completedAt: new Date().toISOString() }
      : { status: "open", completedAt: null };
  setOverrideForTask(id, patch);
  refresh();
}

function openModal(task) {
  editingTaskId = task ? task.id : null;
  els.modalTitle.textContent = task ? "Edit Task" : "New Task";
  els.titleInput.value = task ? task.title : "";
  els.descInput.value = task ? task.description : "";
  els.labelInput.value = task ? task.label : DEFAULT_LABELS[0].name;
  els.deleteBtn.classList.toggle("hidden", !task);
  els.modal.classList.remove("hidden");
  els.titleInput.focus();
}

function closeModal() {
  els.modal.classList.add("hidden");
  editingTaskId = null;
}

function saveTaskFromModal() {
  const title = els.titleInput.value.trim();
  if (!title) {
    els.titleInput.focus();
    return;
  }
  const description = els.descInput.value.trim();
  const label = els.labelInput.value;

  if (editingTaskId) {
    setOverrideForTask(editingTaskId, { title, description, label });
  } else {
    overrides.newTasks.push({
      id: uid(),
      title,
      description,
      label,
      status: "open",
      createdAt: new Date().toISOString(),
      completedAt: null,
      source: "manual",
      whiteboardRef: null,
    });
  }
  refresh();
  closeModal();
}

function deleteTask() {
  if (!editingTaskId) return;
  const isLocalOnly = overrides.newTasks.some((t) => t.id === editingTaskId);
  if (isLocalOnly) {
    overrides.newTasks = overrides.newTasks.filter((t) => t.id !== editingTaskId);
  } else {
    overrides.deletes.push(editingTaskId);
    delete overrides.edits[editingTaskId];
  }
  refresh();
  closeModal();
}

function updateSyncStatus() {
  const unsynced = hasUnsyncedChanges();
  els.syncBtn.style.opacity = unsynced ? "1" : "0.55";
  els.syncBtn.title = unsynced ? "Unsynced changes — click to download tasks.json" : "Synced — nothing new to push";
}

function downloadTasksJson() {
  const merged = computeWorkingTasks();
  const data = JSON.stringify(merged, null, 2);
  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "tasks.json";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  baseTasks = merged;
  overrides = { newTasks: [], edits: {}, deletes: [] };
  localStorage.setItem(BASE_CACHE_KEY, data);
  saveOverrides();
  tasks = computeWorkingTasks();
  render();

  showToast("Downloaded tasks.json. Tell Claude to sync — it'll pick this up, check for new whiteboard photos, and commit.");
}

let toastTimer = null;
function showToast(message) {
  els.syncStatus.textContent = message;
  els.syncStatus.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.syncStatus.classList.add("hidden"), 6000);
}

els.addTaskBtn.addEventListener("click", () => openModal(null));
els.syncBtn.addEventListener("click", downloadTasksJson);
els.saveBtn.addEventListener("click", saveTaskFromModal);
els.cancelBtn.addEventListener("click", closeModal);
els.deleteBtn.addEventListener("click", deleteTask);
els.modal.addEventListener("click", (e) => {
  if (e.target === els.modal) closeModal();
});
els.searchBox.addEventListener("input", (e) => {
  searchTerm = e.target.value;
  render();
});
els.viewToggle.addEventListener("click", (e) => {
  if (e.target.tagName !== "BUTTON") return;
  currentView = e.target.dataset.view;
  [...els.viewToggle.children].forEach((b) => b.classList.toggle("active", b === e.target));
  render();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeModal();
});

init();
