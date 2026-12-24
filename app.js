const KEY = "daymark.v1";
const PALETTE = ["#d4532b", "#2f6f4e", "#3d5a80", "#8a5a2a", "#6b4c7a", "#3f6f6a"];
const WINDOW = { paper: "#e6e0d4", ink: "#141311" };
const ICONS = {
  pin: '<path d="M6 2.8h4L9.4 7.2 11.2 8.6v1.1H4.8V8.6L6.6 7.2zM8 9.7V13.2"/>',
  check: '<path d="M3.2 8.2 6.4 11.2 12.6 4.8"/>',
};

const listEl = document.getElementById("list");
const toastEl = document.getElementById("toast");
const ui = {
  searchOpen: false,
  query: "",
  settingsOpen: false,
  expandedId: null,
  showLater: false,
  clickTimer: null,
  settledId: null,
  draftingList: false,
  draftWhere: "chips",
  draftName: "",
  focusDraft: false,
  justAddedId: null,
};

let state = DaymarkLogic.normalizeState(readRaw(), { id: uuid });
let lastWritten = "";
let pendingRemote = null;
let syncTimer = null;
let toastTimer = null;
const notified = new Set();

(function purgeOnOpen() {
  const before = state.tasks.length;
  state.tasks = DaymarkLogic.purgeDeleted(state.tasks, Date.now());
  if (state.tasks.length !== before) {
    state.contentUpdatedAt = Date.now();
    saveLocal();
  }
})();

function uuid() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return "id-" + Math.random().toString(16).slice(2) + Date.now().toString(16);
}

function readRaw() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "null");
  } catch (error) {
    return null;
  }
}

function saveLocal() {
  localStorage.setItem(KEY, JSON.stringify(state));
}

function el(tag, attrs, children) {
  const node = document.createElement(tag);
  const props = attrs || {};
  Object.keys(props).forEach((key) => {
    const value = props[key];
    if (value == null || value === false) return;
    if (key === "class") node.className = value;
    else node.setAttribute(key, value === true ? "" : String(value));
  });
  const list = children == null ? [] : Array.isArray(children) ? children : [children];
  list.forEach((child) => {
    if (child == null || child === false) return;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  });
  return node;
}

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ICONS[name];
  return svg;
}

function todayIso() {
  return DaymarkLogic.isoDay(new Date());
}

function formatKicker(date) {
  const week = date.toLocaleDateString(undefined, { weekday: "short" }).toUpperCase();
  const month = date.toLocaleDateString(undefined, { month: "short" }).toUpperCase();
  return week + " · " + date.getDate() + " " + month;
}

function formatTime(hhmm) {
  const parts = hhmm.split(":").map(Number);
  const date = new Date();
  date.setHours(parts[0], parts[1], 0, 0);
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function weekdayShort(iso) {
  return DaymarkLogic.parseIsoDay(iso).toLocaleDateString(undefined, { weekday: "short" });
}

function dayName(iso, today) {
  if (iso === today) return "today";
  if (iso === DaymarkLogic.addDays(today, 1)) return "tomorrow";
  return DaymarkLogic.parseIsoDay(iso).toLocaleDateString(undefined, { weekday: "long" });
}

function nowHHMM() {
  const date = new Date();
  return String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
}

function toMinutes(hhmm) {
  const parts = hhmm.split(":").map(Number);
  return parts[0] * 60 + parts[1];
}

function isDue(task, today) {
  if (task.done || !task.time) return false;
  if (task.day < today) return true;
  if (task.day > today) return false;
  return task.time <= nowHHMM();
}

function currentView() {
  return DaymarkLogic.selectTasks(state.tasks, todayIso(), {
    listId: state.settings.listId,
    query: ui.query,
    focus: state.settings.focus && !ui.query,
  });
}

function announce(text) {
  document.getElementById("live").textContent = text;
}

function showToast(build, sticky, ms) {
  clearTimeout(toastTimer);
  toastEl.replaceChildren();
  build(toastEl);
  toastEl.hidden = false;
  if (!sticky) {
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
      toastEl.replaceChildren();
    }, ms || 2400);
  }
}

function commit(options) {
  const opts = options || {};
  if (opts.content) state.contentUpdatedAt = Date.now();
  saveLocal();
  if (opts.content) scheduleSync();
  if (opts.render !== false) renderApp();
}

function applyTheme() {
  const theme = state.settings.theme === "ink" ? "ink" : "paper";
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", WINDOW[theme]);
  if (window.daymark) window.daymark.setBackground(WINDOW[theme]);
}

function renderHint() {
  const bits = [];
  if (state.settings.listId !== "all") {
    const list = state.lists.find((item) => item.id === state.settings.listId);
    if (list) bits.push("Adds to " + list.name);
  }
  bits.push("tomorrow", "9am", "#home", "every day");
  document.getElementById("hint").textContent = bits.join(" · ");
}

function renderHeader() {
  const view = currentView();
  document.getElementById("kicker").textContent = formatKicker(new Date());
  const count = document.getElementById("count");
  const caption = document.getElementById("caption");
  const clear = view.todayOpenCount === 0 && view.todayDoneCount > 0;
  if (clear) {
    count.textContent = "Clear";
    count.classList.add("is-word");
    count.title = "Clear the finished tasks";
    caption.textContent = "Nothing left today";
  } else {
    count.textContent = String(view.todayOpenCount);
    count.classList.remove("is-word");
    count.title = "";
    caption.textContent = "left today";
  }
  const total = view.todayOpenCount + view.todayDoneCount;
  const pct = total === 0 ? 0 : Math.round((view.todayDoneCount / total) * 100);
  const fill = document.getElementById("fill");
  fill.style.width = (clear ? 100 : pct) + "%";
  fill.classList.toggle("is-clear", clear);
  const meter = document.getElementById("meter");
  meter.setAttribute("aria-valuenow", String(clear ? 100 : pct));
  meter.setAttribute("aria-valuetext", total === 0 ? "Nothing scheduled" : view.todayDoneCount + " of " + total + " done");
  const focusBtn = document.getElementById("btn-focus");
  focusBtn.classList.toggle("is-on", !!state.settings.focus);
  focusBtn.setAttribute("aria-pressed", state.settings.focus ? "true" : "false");
  document.getElementById("app").classList.toggle("is-compact", !!state.settings.compact);
  renderHint();
  if (window.daymark) {
    const label = clear ? "Daymark — clear" : "Daymark — " + view.todayOpenCount + " left today";
    window.daymark.setTray(label);
  }
}

function draftInput() {
  const input = el("input", {
    type: "text",
    maxlength: "40",
    placeholder: "List name",
    "aria-label": "New list name",
  });
  input.value = ui.draftName || "";
  input.addEventListener("input", () => {
    ui.draftName = input.value;
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      createList(input.value);
    } else if (event.key === "Escape") {
      event.preventDefault();
      ui.draftingList = false;
      ui.draftName = "";
      renderChips();
      if (ui.settingsOpen) renderSettingsLists();
    }
  });
  if (ui.focusDraft) {
    ui.focusDraft = false;
    queueMicrotask(() => input.focus());
  }
  return input;
}

function renderChips() {
  const row = document.getElementById("chips");
  row.replaceChildren();
  const all = el("button", {
    class: "chip" + (state.settings.listId === "all" ? " is-on" : ""),
    type: "button",
  }, "Today");
  all.addEventListener("click", () => {
    state.settings.listId = "all";
    commit({ content: false });
  });
  row.append(all);
  state.lists.forEach((list) => {
    const chip = el("button", {
      class: "chip" + (state.settings.listId === list.id ? " is-on" : ""),
      type: "button",
    });
    const dot = el("span", { class: "dot" });
    dot.style.background = list.color;
    chip.append(dot, document.createTextNode(list.name));
    chip.addEventListener("click", () => {
      state.settings.listId = list.id;
      commit({ content: false });
    });
    row.append(chip);
    if (list.id !== "inbox") {
      const del = el("button", {
        class: "chip-delete",
        type: "button",
        "aria-label": "Delete " + list.name,
        title: "Delete list",
      }, "×");
      del.addEventListener("click", () => removeList(list.id));
      row.append(del);
    }
  });
  if (ui.draftingList && ui.draftWhere === "chips") {
    row.append(draftInput());
    return;
  }
  const plus = el("button", { class: "chip chip-add", type: "button", "aria-label": "New list" }, "New");
  plus.addEventListener("click", () => {
    ui.draftingList = true;
    ui.draftWhere = "chips";
    ui.draftName = "";
    ui.focusDraft = true;
    renderChips();
  });
  row.append(plus);
}

function taskStatus(task, today) {
  const bits = [];
  if (task.done) bits.push("Done");
  else if (task.day < today) bits.push("From " + weekdayShort(task.day));
  else if (task.day > today) bits.push(dayName(task.day, today));
  if (state.settings.listId === "all") {
    const list = state.lists.find((item) => item.id === task.listId);
    if (list && list.id !== "inbox") bits.push(list.name);
  }
  if (task.recurrence === "daily") bits.push("Daily");
  if (task.recurrence === "weekdays") bits.push("Weekdays");
  if (task.tags && task.tags.length) bits.push(task.tags.map((tag) => "#" + tag).join(" "));
  const steps = task.subtasks || [];
  if (steps.length) bits.push(steps.filter((step) => step.done).length + "/" + steps.length);
  return bits.join(" · ");
}

function selectEl(field, label, options, value) {
  const node = el("select", { "data-field": field, "aria-label": label });
  options.forEach((option) => node.append(el("option", { value: option.value }, option.label)));
  node.value = value || "";
  return node;
}

function checkButton(task) {
  const button = el("button", {
    class: "check" + (task.done ? " is-on" : ""),
    type: "button",
    "data-action": "toggle",
    "aria-label": (task.done ? "Mark not done: " : "Mark done: ") + task.title,
    "aria-pressed": task.done ? "true" : "false",
  });
  const mark = el("span", { class: "box", "aria-hidden": "true" });
  mark.append(icon("check"));
  button.append(mark);
  return button;
}

function renderPanel(task) {
  const panel = el("div", { class: "panel" });
  const title = el("input", {
    class: "field",
    type: "text",
    maxlength: "500",
    "data-field": "title",
    "aria-label": "Task",
    spellcheck: "false",
  });
  title.value = task.title;
  const notes = el("textarea", {
    class: "field",
    maxlength: "5000",
    rows: "2",
    placeholder: "Note",
    "data-field": "notes",
    "aria-label": "Note",
  });
  notes.value = task.notes || "";
  const when = el("div", { class: "split" });
  const day = el("input", { type: "date", "data-field": "day", "aria-label": "Day" });
  day.value = task.day;
  const time = el("input", { type: "time", "data-field": "time", "aria-label": "Time" });
  time.value = task.time || "";
  when.append(day, time);

  const steps = el("div", { class: "steps" });
  (task.subtasks || []).forEach((sub) => {
    const row = el("div", { class: "step" });
    const box = el("input", {
      type: "checkbox",
      "data-field": "sub-toggle",
      "data-sub": sub.id,
      "aria-label": "Mark step done",
    });
    box.checked = !!sub.done;
    const name = el("input", {
      type: "text",
      "data-field": "subtask",
      "data-sub": sub.id,
      "aria-label": "Step",
      maxlength: "300",
    });
    name.value = sub.title;
    const remove = el("button", {
      type: "button",
      class: "danger",
      "data-action": "remove-sub",
      "data-sub": sub.id,
      "aria-label": "Remove step",
    }, "×");
    row.append(box, name, remove);
    steps.append(row);
  });

  const add = el("form", { "data-action": "add-subtask", class: "step-add" });
  add.append(
    el("input", { type: "text", placeholder: "Add a step", "aria-label": "Add a step", maxlength: "300" }),
    el("button", { type: "submit" }, "Add")
  );

  const place = el("div", { class: "split" });
  place.append(
    selectEl("list", "List", state.lists.map((list) => ({ value: list.id, label: list.name })), task.listId),
    selectEl("repeat", "Repeat", [
      { value: "", label: "Does not repeat" },
      { value: "daily", label: "Every day" },
      { value: "weekdays", label: "Weekdays" },
    ], task.recurrence || "")
  );

  const actions = el("div", { class: "actions" });
  actions.append(
    el("button", { type: "button", "data-action": "tomorrow" }, "Tomorrow"),
    el("button", { type: "button", "data-action": "pin" }, task.pinned ? "Unpin" : "Pin"),
    el("button", { type: "button", class: "danger", "data-action": "delete" }, "Delete")
  );
  panel.append(title, when, notes, steps, add, place, actions);
  return panel;
}

function renderTask(task, today) {
  const open = ui.expandedId === task.id;
  const settling = ui.settledId === task.id;
  const article = el("article", {
    class: "task" + (task.done ? " is-done" : "") + (task.id === ui.justAddedId ? " is-new" : "") + (open ? " is-open" : "") + (settling ? " is-settling" : ""),
    "data-id": task.id,
  });
  const main = el("div", { class: "task-main" });
  const body = el("div", { class: "body" });
  body.append(el("button", {
    class: "title",
    type: "button",
    title: "Double-click for details",
    "aria-expanded": open ? "true" : "false",
  }, task.title));
  const status = taskStatus(task, today);
  if (status) body.append(el("p", { class: "meta" }, status));
  const tail = el("div", { class: "tail" });
  const pin = el("button", {
    class: "pin" + (task.pinned ? " is-on" : ""),
    type: "button",
    "data-action": "pin",
    "aria-label": task.pinned ? "Unpin" : "Pin",
    "aria-pressed": task.pinned ? "true" : "false",
  });
  pin.append(icon("pin"));
  const remove = el("button", {
    class: "task-delete",
    type: "button",
    "data-action": "delete",
    "aria-label": "Delete " + task.title,
    title: "Delete",
  }, "×");
  tail.append(pin, remove);
  if (task.time) {
    tail.append(el("time", {
      class: "when" + (isDue(task, today) ? " is-due" : ""),
      datetime: task.time,
    }, formatTime(task.time)));
  }
  main.append(checkButton(task), body, tail);
  article.append(main);
  return article;
}

function renderPopover() {
  const host = document.getElementById("popover");
  const task = state.tasks.find((item) => item.id === ui.expandedId && !item.deletedAt);
  if (!task || ui.settingsOpen) {
    host.hidden = true;
    host.replaceChildren();
    return;
  }
  const card = el("div", { class: "popover-card task", "data-id": task.id });
  const bar = el("div", { class: "popover-bar" });
  bar.append(el("p", { class: "popover-kicker" }, task.title));
  const close = el("button", { type: "button", "data-action": "close-pop" }, "Close");
  bar.append(close);
  card.append(bar, renderPanel(task));
  host.hidden = false;
  host.replaceChildren(card);
}

function emptyBlock(title, detail) {
  const node = el("div", { class: "empty" });
  node.append(el("strong", {}, title));
  if (detail) node.append(el("span", {}, detail));
  return node;
}

function disclosure(action, label, open) {
  return el("button", {
    class: "disclosure",
    type: "button",
    "data-action": action,
    "aria-expanded": open ? "true" : "false",
  }, label);
}

function renderList() {
  const view = currentView();
  const today = todayIso();
  const scroll = listEl.scrollTop;
  const before = new Map();
  listEl.querySelectorAll(".task").forEach((node) => {
    before.set(node.dataset.id, node.getBoundingClientRect());
  });
  const full = DaymarkLogic.selectTasks(state.tasks, today, {
    listId: state.settings.listId,
    query: ui.query,
  });
  const nodes = [];
  if (state.settings.focus && view.mode === "today" && view.open.length) {
    nodes.push(el("p", { class: "focus-label" }, "Next up"));
  }
  if (view.mode === "search") {
    if (!view.open.length) nodes.push(emptyBlock("Nothing matches."));
    else view.open.forEach((task) => nodes.push(renderTask(task, today)));
  } else if (!view.open.length && !view.later.length && !full.done.length) {
    nodes.push(emptyBlock("Nothing waiting.", "Add more below. It stays in this widget."));
  } else {
    if (!view.open.length && full.done.length) nodes.push(emptyBlock("That's everything for today."));
    view.open.forEach((task) => nodes.push(renderTask(task, today)));
    full.done.forEach((task) => nodes.push(renderTask(task, today)));
    if (full.done.length) nodes.push(disclosure("clear-finished", "Clear finished", false));
    if (view.later.length) {
      nodes.push(disclosure("show-later", "Later · " + view.later.length, ui.showLater));
      if (ui.showLater) view.later.forEach((task) => nodes.push(renderTask(task, today)));
    }
  }
  listEl.replaceChildren(...nodes);
  listEl.scrollTop = scroll;
  settleMovedTask(before);
}

function settleMovedTask(before) {
  const id = ui.settledId;
  if (!id) return;
  const escapeId = window.CSS && CSS.escape ? CSS.escape(id) : id;
  const node = listEl.querySelector('.task[data-id="' + escapeId + '"]');
  const prev = before.get(id);
  if (!node || !prev) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const next = node.getBoundingClientRect();
  const dy = prev.top - next.top;
  if (Math.abs(dy) < 2) return;
  node.animate(
    [{ transform: "translateY(" + dy + "px)" }, { transform: "translateY(0)" }],
    { duration: 420, easing: "cubic-bezier(.22, .8, .24, 1)" }
  );
}

function renderApp() {
  renderHeader();
  renderChips();
  renderList();
  renderPopover();
}

function taskFrom(node) {
  const taskEl = node.closest(".task");
  if (!taskEl) return null;
  return state.tasks.find((item) => item.id === taskEl.dataset.id) || null;
}

function toggleTask(task) {
  const today = todayIso();
  const result = DaymarkLogic.completeTask(task, today, new Date());
  const index = state.tasks.findIndex((item) => item.id === task.id);
  state.tasks[index] = result.task;
  if (result.spawn) {
    result.spawn.id = uuid();
    result.spawn.subtasks = (result.spawn.subtasks || []).map((sub) => ({ ...sub, id: uuid() }));
    state.tasks.push(result.spawn);
    showToast((node) => node.append(el("span", {}, "Repeats " + dayName(result.spawn.day, today) + ".")));
  }
  announce((result.task.done ? "Done. " : "Back open. ") + task.title);
  ui.settledId = task.id;
  commit({ content: true });
  setTimeout(() => {
    if (ui.settledId === task.id) ui.settledId = null;
  }, 500);
}

function clearFinished() {
  const today = todayIso();
  const gone = DaymarkLogic.selectTasks(state.tasks, today, { listId: state.settings.listId }).done;
  if (!gone.length) return;
  const ids = gone.map((task) => task.id);
  const stamp = new Date().toISOString();
  gone.forEach((task) => {
    task.deletedAt = stamp;
  });
  if (ids.includes(ui.expandedId)) ui.expandedId = null;
  commit({ content: true });
  showToast((node) => {
    node.append(el("span", {}, "Cleared " + ids.length));
    const undo = el("button", { type: "button" }, "Undo");
    undo.addEventListener("click", () => {
      state.tasks.forEach((task) => {
        if (ids.includes(task.id)) task.deletedAt = null;
      });
      toastEl.hidden = true;
      commit({ content: true });
    });
    node.append(undo);
  }, false, 4500);
}

function removeTask(task) {
  task.deletedAt = new Date().toISOString();
  const id = task.id;
  const title = task.title;
  if (ui.expandedId === id) ui.expandedId = null;
  commit({ content: true });
  showToast((node) => {
    node.append(el("span", {}, "Removed " + title));
    const undo = el("button", { type: "button" }, "Undo");
    undo.addEventListener("click", () => {
      const current = state.tasks.find((item) => item.id === id);
      if (current) current.deletedAt = null;
      toastEl.hidden = true;
      commit({ content: true });
      if (ui.settingsOpen) renderDeleted();
    });
    node.append(undo);
  }, false, 4500);
  if (ui.settingsOpen) renderDeleted();
}

function addTask(raw) {
  const today = todayIso();
  const parsed = DaymarkLogic.parseQuickAdd(raw, today, state.lists);
  const composer = document.getElementById("composer");
  if (!parsed) {
    composer.classList.remove("is-shake");
    void composer.offsetWidth;
    composer.classList.add("is-shake");
    return;
  }
  const listId = parsed.listId || (state.settings.listId === "all" ? "inbox" : state.settings.listId);
  const task = {
    id: uuid(),
    listId: listId,
    title: parsed.title,
    notes: "",
    subtasks: [],
    done: false,
    doneAt: null,
    createdAt: new Date().toISOString(),
    day: parsed.day,
    pinned: false,
    tags: parsed.tags,
    time: parsed.time,
    recurrence: parsed.recurrence,
    deletedAt: null,
  };
  state.tasks.push(task);
  ui.justAddedId = task.id;
  const input = document.getElementById("add-input");
  input.value = "";
  const list = state.lists.find((item) => item.id === listId);
  const inView = state.settings.listId === "all" || state.settings.listId === listId;
  if (!inView) showToast((node) => node.append(el("span", {}, "Added to " + (list ? list.name : "the list") + ".")));
  else if (task.day > today) {
    ui.showLater = true;
    showToast((node) => node.append(el("span", {}, "Added for " + dayName(task.day, today) + ".")));
  }
  announce("Added " + task.title);
  commit({ content: true });
  input.focus();
  setTimeout(() => {
    if (ui.justAddedId === task.id) ui.justAddedId = null;
  }, 400);
}

function createList(name) {
  const trimmed = name.trim().slice(0, 40);
  ui.draftingList = false;
  ui.draftName = "";
  if (!trimmed) {
    renderChips();
    if (ui.settingsOpen) renderSettingsLists();
    return;
  }
  const id = DaymarkLogic.listId(trimmed, state.lists);
  state.lists.push({ id: id, name: trimmed, color: PALETTE[state.lists.length % PALETTE.length] });
  state.settings.listId = id;
  commit({ content: true });
  if (ui.settingsOpen) renderSettingsLists();
}

function removeList(id) {
  if (id === "inbox") return;
  state.lists = state.lists.filter((list) => list.id !== id);
  state.tasks.forEach((task) => {
    if (task.listId === id) task.listId = "inbox";
  });
  if (state.settings.listId === id) state.settings.listId = "all";
  commit({ content: true });
  if (ui.settingsOpen) renderSettingsLists();
}

function renderSettingsLists() {
  const host = document.getElementById("settings-lists");
  host.replaceChildren();
  state.lists.forEach((list) => {
    const row = el("div", { class: "list-edit" });
    const dot = el("button", { type: "button", class: "dot-btn", "aria-label": "Change color for " + list.name });
    dot.style.background = list.color;
    dot.addEventListener("click", () => {
      const index = PALETTE.indexOf(list.color);
      list.color = PALETTE[(index + 1) % PALETTE.length];
      dot.style.background = list.color;
      commit({ content: true, render: false });
      renderChips();
    });
    const input = el("input", { type: "text", maxlength: "40", "aria-label": "List name" });
    input.value = list.name;
    input.addEventListener("input", () => {
      list.name = input.value.slice(0, 40);
      commit({ content: true, render: false });
    });
    input.addEventListener("blur", () => {
      if (!list.name.trim()) {
        list.name = "Untitled";
        input.value = list.name;
      }
      commit({ content: true });
    });
    row.append(dot, input);
    if (list.id !== "inbox") {
      const remove = el("button", { type: "button", class: "danger" }, "Delete");
      remove.addEventListener("click", () => removeList(list.id));
      row.append(remove);
    }
    host.append(row);
  });
  if (ui.draftingList && ui.draftWhere === "settings") host.append(draftInput());
}

function renderDeleted() {
  const host = document.getElementById("deleted-list");
  const items = state.tasks.filter((task) => task.deletedAt).sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
  host.replaceChildren();
  if (!items.length) {
    host.append(el("p", { class: "help" }, "Nothing here."));
    return;
  }
  items.forEach((task) => {
    const row = el("div", { class: "deleted-row" });
    const restore = el("button", { type: "button" }, "Restore");
    restore.addEventListener("click", () => {
      task.deletedAt = null;
      commit({ content: true });
      renderDeleted();
    });
    const forever = el("button", { type: "button", class: "danger" }, "Delete");
    forever.addEventListener("click", () => {
      state.tasks = state.tasks.filter((item) => item.id !== task.id);
      commit({ content: true });
      renderDeleted();
    });
    row.append(el("span", {}, task.title), restore, forever);
    host.append(row);
  });
}

const WIDGET_SIZES = {
  slim: [320, 560],
  desk: [380, 680],
  board: [460, 840],
};

function clampWidgetSize(width, height) {
  let maxW = 720;
  let maxH = 980;
  if (!document.body.classList.contains("is-app")) {
    maxW = Math.min(maxW, Math.max(300, window.innerWidth - 48));
    maxH = Math.min(maxH, Math.max(480, window.innerHeight - 48));
  }
  return {
    width: Math.min(maxW, Math.max(300, Math.round(Number(width) || 380))),
    height: Math.min(maxH, Math.max(480, Math.round(Number(height) || 680))),
  };
}

function applyWidgetSize(width, height, save, syncWindow) {
  const size = clampWidgetSize(width, height);
  const app = document.getElementById("app");
  app.style.setProperty("--widget-w", size.width + "px");
  app.style.setProperty("--widget-h", size.height + "px");
  const readout = document.getElementById("size-readout");
  if (readout) readout.textContent = size.width + " × " + size.height;
  document.querySelectorAll("[data-size]").forEach((button) => {
    const preset = WIDGET_SIZES[button.dataset.size];
    button.classList.toggle("is-on", !!(preset && preset[0] === size.width && preset[1] === size.height));
  });
  if (syncWindow !== false && window.daymark && window.daymark.setSize) window.daymark.setSize(size.width, size.height);
  if (save) {
    state.settings.widgetWidth = size.width;
    state.settings.widgetHeight = size.height;
    commit({ content: false, render: false });
  }
  return size;
}

function syncSettingsForm() {
  const path = state.settings.syncPath;
  const status = document.getElementById("sync-status");
  status.textContent = path || "Not sharing yet.";
  status.title = path || "";
  document.getElementById("sync-disconnect").hidden = !path;
  document.getElementById("set-top").checked = !!state.settings.alwaysOnTop;
  document.getElementById("set-spaces").checked = state.settings.allSpaces !== false;
  document.getElementById("set-login").checked = !!state.settings.openAtLogin;
  document.getElementById("set-compact").checked = !!state.settings.compact;
  document.getElementById("set-opacity").value = String(state.settings.opacity || 1);
  document.querySelectorAll("[data-theme-value]").forEach((button) => {
    button.classList.toggle("is-on", button.dataset.themeValue === (state.settings.theme === "ink" ? "ink" : "paper"));
  });
}

function openSettings(open) {
  ui.settingsOpen = !!open;
  document.getElementById("settings").hidden = !ui.settingsOpen;
  document.getElementById("footer").hidden = ui.settingsOpen;
  renderPopover();
  if (!ui.settingsOpen) return;
  syncSettingsForm();
  renderSettingsLists();
  renderDeleted();
}

function closeSearch() {
  ui.searchOpen = false;
  ui.query = "";
  const input = document.getElementById("search");
  input.value = "";
  document.getElementById("search-row").hidden = true;
  renderList();
}

function exportFile() {
  const data = {
    version: 1,
    updatedAt: state.contentUpdatedAt || Date.now(),
    lists: state.lists,
    tasks: state.tasks,
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "daymark-" + todayIso() + ".json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function acceptImport(data) {
  state = DaymarkLogic.normalizeState({
    lists: data.lists,
    tasks: data.tasks,
    settings: state.settings,
    contentUpdatedAt: Number(data.updatedAt) || Date.now(),
  }, { id: uuid });
  commit({ content: true });
  if (ui.settingsOpen) {
    syncSettingsForm();
    renderSettingsLists();
    renderDeleted();
  }
  showToast((node) => node.append(el("span", {}, "Imported.")));
}

function scheduleSync() {
  if (!window.daymark || !state.settings.syncPath) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(writeSyncNow, 400);
}

async function writeSyncNow() {
  if (!window.daymark || !state.settings.syncPath) return;
  const payload = JSON.stringify({
    version: 1,
    updatedAt: state.contentUpdatedAt || 0,
    lists: state.lists,
    tasks: state.tasks,
  }, null, 2);
  if (payload === lastWritten) return;
  lastWritten = payload;
  try {
    await window.daymark.writeSync(state.settings.syncPath, payload);
  } catch (error) {
    lastWritten = "";
    showToast((node) => node.append(el("span", {}, "Could not save the sync file.")));
  }
}

function applyShared(data) {
  state = DaymarkLogic.normalizeState({
    lists: data.lists,
    tasks: data.tasks,
    settings: state.settings,
    contentUpdatedAt: Number(data.updatedAt) || Date.now(),
  }, { id: uuid });
  saveLocal();
  renderApp();
  if (ui.settingsOpen) {
    syncSettingsForm();
    renderSettingsLists();
    renderDeleted();
  }
}

function isTyping() {
  const node = document.activeElement;
  return !!(node && node.matches && node.matches("input, textarea"));
}

function considerRemote(text) {
  if (!text || text === lastWritten) return;
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return;
  }
  if (!data || data.version !== 1 || !Array.isArray(data.tasks) || !Array.isArray(data.lists)) return;
  const remoteAt = Number(data.updatedAt) || 0;
  if (remoteAt > (state.contentUpdatedAt || 0)) {
    if (isTyping()) {
      pendingRemote = text;
      return;
    }
    lastWritten = text;
    applyShared(data);
    return;
  }
  if (remoteAt < (state.contentUpdatedAt || 0)) scheduleSync();
}

async function connectSync(mode) {
  const filePath = await window.daymark.chooseSync(mode);
  if (!filePath) return;
  state.settings.syncPath = filePath;
  saveLocal();
  await window.daymark.watchSync(filePath);
  const text = await window.daymark.readSync(filePath);
  if (text) considerRemote(text);
  else scheduleSync();
  syncSettingsForm();
  showToast((node) => node.append(el("span", {}, "Sharing this file.")));
}

function checkDue() {
  if (!window.daymark || !document.hidden) return;
  const today = todayIso();
  const nowMin = toMinutes(nowHHMM());
  state.tasks.forEach((task) => {
    if (task.deletedAt || task.done || !task.time || task.day !== today) return;
    const delta = nowMin - toMinutes(task.time);
    if (delta < 0 || delta > 1) return;
    const key = task.id + ":" + today;
    if (notified.has(key)) return;
    notified.add(key);
    window.daymark.notify("Still open", task.title);
  });
}

function bindEvents() {
  const appEl = document.getElementById("app");
  const popoverEl = document.getElementById("popover");

  function runTaskAction(action, task, actionEl) {
    if (action === "pin") {
      task.pinned = !task.pinned;
      commit({ content: true });
    } else if (action === "delete") removeTask(task);
    else if (action === "close-pop") {
      ui.expandedId = null;
      renderPopover();
      listEl.querySelectorAll(".task").forEach((node) => node.classList.remove("is-open"));
    } else if (action === "tomorrow") {
      const today = todayIso();
      task.day = DaymarkLogic.addDays(today, 1);
      task.done = false;
      task.doneAt = null;
      ui.showLater = true;
      ui.expandedId = null;
      commit({ content: true });
      showToast((node) => node.append(el("span", {}, "Moved to tomorrow.")));
    } else if (action === "remove-sub") {
      task.subtasks = (task.subtasks || []).filter((sub) => sub.id !== actionEl.dataset.sub);
      commit({ content: true });
    }
  }

  appEl.addEventListener("click", (event) => {
    const inPopover = popoverEl.contains(event.target);
    const actionEl = event.target.closest("[data-action]");
    const action = actionEl ? actionEl.dataset.action : "";
    if (action === "show-later") {
      ui.showLater = !ui.showLater;
      renderList();
      return;
    }
    if (action === "clear-finished") {
      clearFinished();
      return;
    }
    if (action === "pin" || action === "delete" || action === "tomorrow" || action === "remove-sub" || action === "close-pop") {
      const task = action === "close-pop" ? { id: ui.expandedId } : taskFrom(actionEl);
      if (action === "close-pop" || task) runTaskAction(action, task, actionEl);
      return;
    }
    if (inPopover) return;
    const row = event.target.closest(".task-main");
    if (!row || !listEl.contains(row)) return;
    const task = taskFrom(row);
    if (!task) return;
    if (event.detail > 1) {
      clearTimeout(ui.clickTimer);
      return;
    }
    clearTimeout(ui.clickTimer);
    const id = task.id;
    ui.clickTimer = setTimeout(() => {
      const current = state.tasks.find((item) => item.id === id);
      if (current) toggleTask(current);
    }, 280);
  });

  appEl.addEventListener("dblclick", (event) => {
    const row = event.target.closest(".task-main");
    if (!row || !listEl.contains(row) || popoverEl.contains(event.target)) return;
    clearTimeout(ui.clickTimer);
    const task = taskFrom(row);
    if (!task) return;
    ui.expandedId = ui.expandedId === task.id ? null : task.id;
    listEl.querySelectorAll(".task").forEach((node) => {
      node.classList.toggle("is-open", node.dataset.id === ui.expandedId);
    });
    renderPopover();
  });

  appEl.addEventListener("input", (event) => {
    const task = taskFrom(event.target);
    if (!task) return;
    const field = event.target.dataset.field;
    if (field === "title") {
      task.title = event.target.value.slice(0, 500);
      const escapeId = window.CSS && CSS.escape ? CSS.escape(task.id) : task.id;
      const titleBtn = listEl.querySelector('.task[data-id="' + escapeId + '"] .title');
      if (titleBtn) titleBtn.textContent = task.title || "Untitled";
      const kicker = document.querySelector("#popover .popover-kicker");
      if (kicker && ui.expandedId === task.id) kicker.textContent = task.title || "Untitled";
    } else if (field === "notes") task.notes = event.target.value.slice(0, 5000);
    else if (field === "subtask") {
      const sub = (task.subtasks || []).find((item) => item.id === event.target.dataset.sub);
      if (sub) sub.title = event.target.value.slice(0, 300);
    } else return;
    commit({ content: true, render: false });
  });

  appEl.addEventListener("focusout", (event) => {
    const task = taskFrom(event.target);
    if (!task) return;
    if (event.target.dataset.field === "title" && !task.title.trim()) {
      task.title = "Untitled";
      commit({ content: true });
    }
    if (event.target.dataset.field === "subtask") {
      const sub = (task.subtasks || []).find((item) => item.id === event.target.dataset.sub);
      if (sub && !sub.title.trim()) {
        task.subtasks = task.subtasks.filter((item) => item.id !== sub.id);
        commit({ content: true });
      }
    }
  });

  appEl.addEventListener("change", (event) => {
    const task = taskFrom(event.target);
    if (!task) return;
    const field = event.target.dataset.field;
    if (field === "day" && /^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) task.day = event.target.value;
    else if (field === "time") task.time = event.target.value || null;
    else if (field === "repeat") task.recurrence = event.target.value || null;
    else if (field === "list") task.listId = event.target.value;
    else if (field === "sub-toggle") {
      const sub = (task.subtasks || []).find((item) => item.id === event.target.dataset.sub);
      if (sub) sub.done = event.target.checked;
    } else return;
    commit({ content: true });
  });

  appEl.addEventListener("submit", (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.dataset.action !== "add-subtask") return;
    event.preventDefault();
    const task = taskFrom(form);
    if (!task) return;
    const input = form.querySelector("input");
    const title = input.value.trim();
    if (!title) return;
    task.subtasks = task.subtasks || [];
    task.subtasks.push({ id: uuid(), title: title.slice(0, 300), done: false });
    commit({ content: true });
    const again = document.querySelector('#popover [data-action="add-subtask"] input');
    if (again) again.focus();
  });

  document.getElementById("composer").addEventListener("submit", (event) => {
    event.preventDefault();
    addTask(document.getElementById("add-input").value);
  });
  document.getElementById("composer").addEventListener("animationend", (event) => {
    event.currentTarget.classList.remove("is-shake");
  });

  document.getElementById("btn-focus").addEventListener("click", () => {
    state.settings.focus = !state.settings.focus;
    commit({ content: false });
  });
  document.getElementById("btn-search").addEventListener("click", () => {
    ui.searchOpen = !ui.searchOpen;
    document.getElementById("search-row").hidden = !ui.searchOpen;
    if (ui.searchOpen) document.getElementById("search").focus();
    else closeSearch();
  });
  document.getElementById("search").addEventListener("input", (event) => {
    ui.query = event.target.value;
    renderList();
  });
  document.getElementById("count").addEventListener("click", () => {
    if (document.getElementById("count").classList.contains("is-word")) clearFinished();
  });
  document.getElementById("btn-settings").addEventListener("click", () => openSettings(!ui.settingsOpen));
  document.getElementById("settings-close").addEventListener("click", () => openSettings(false));

  document.getElementById("size-switch").addEventListener("click", (event) => {
    const button = event.target.closest("[data-size]");
    if (!button || !WIDGET_SIZES[button.dataset.size]) return;
    const preset = WIDGET_SIZES[button.dataset.size];
    applyWidgetSize(preset[0], preset[1], true);
  });

  const grip = document.getElementById("resize-grip");
  grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (window.daymark && window.daymark.resize) {
      window.daymark.resize();
      return;
    }
    try { grip.setPointerCapture(event.pointerId); } catch (error) {}
    const startX = event.screenX;
    const startY = event.screenY;
    const box = document.getElementById("app").getBoundingClientRect();
    const startW = box.width;
    const startH = box.height;
    function move(ev) {
      applyWidgetSize(startW + (ev.screenX - startX), startH + (ev.screenY - startY), false);
    }
    function up(ev) {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      applyWidgetSize(startW + (ev.screenX - startX), startH + (ev.screenY - startY), true);
    }
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  });

  let sizeSaveTimer = null;
  window.addEventListener("resize", () => {
    if (!document.body.classList.contains("is-app")) return;
    applyWidgetSize(window.innerWidth, window.innerHeight, false, false);
    clearTimeout(sizeSaveTimer);
    sizeSaveTimer = setTimeout(() => {
      applyWidgetSize(window.innerWidth, window.innerHeight, true, false);
    }, 180);
  });

  document.getElementById("theme-switch").addEventListener("click", (event) => {
    const button = event.target.closest("[data-theme-value]");
    if (!button) return;
    state.settings.theme = button.dataset.themeValue === "ink" ? "ink" : "paper";
    applyTheme();
    commit({ content: false, render: false });
    syncSettingsForm();
  });
  document.getElementById("set-compact").addEventListener("change", (event) => {
    state.settings.compact = event.target.checked;
    commit({ content: false });
  });
  document.getElementById("set-top").addEventListener("change", (event) => {
    state.settings.alwaysOnTop = event.target.checked;
    if (window.daymark) window.daymark.setAlwaysOnTop(event.target.checked);
    commit({ content: false, render: false });
  });
  document.getElementById("set-spaces").addEventListener("change", (event) => {
    state.settings.allSpaces = event.target.checked;
    if (window.daymark) window.daymark.setAllSpaces(event.target.checked);
    commit({ content: false, render: false });
  });
  document.getElementById("set-login").addEventListener("change", (event) => {
    state.settings.openAtLogin = event.target.checked;
    if (window.daymark) window.daymark.setOpenAtLogin(event.target.checked);
    commit({ content: false, render: false });
  });
  const opacity = document.getElementById("set-opacity");
  opacity.addEventListener("input", () => {
    state.settings.opacity = Number(opacity.value);
    if (window.daymark) window.daymark.setOpacity(state.settings.opacity);
  });
  opacity.addEventListener("change", () => commit({ content: false, render: false }));

  document.getElementById("new-list").addEventListener("click", () => {
    ui.draftingList = true;
    ui.draftWhere = "settings";
    ui.draftName = "";
    ui.focusDraft = true;
    renderSettingsLists();
  });
  document.getElementById("export-btn").addEventListener("click", exportFile);
  document.getElementById("import-btn").addEventListener("click", () => document.getElementById("import-input").click());
  document.getElementById("import-input").addEventListener("change", async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch (error) {
      showToast((node) => node.append(el("span", {}, "That file is not a Daymark list.")));
      return;
    }
    if (!data || !Array.isArray(data.tasks) || !Array.isArray(data.lists)) {
      showToast((node) => node.append(el("span", {}, "That file is not a Daymark list.")));
      return;
    }
    if (!state.tasks.some((task) => !task.deletedAt)) {
      acceptImport(data);
      return;
    }
    showToast((node) => {
      node.append(el("span", {}, "Replace this list with the file?"));
      const yes = el("button", { type: "button" }, "Replace");
      yes.addEventListener("click", () => {
        toastEl.hidden = true;
        acceptImport(data);
      });
      const no = el("button", { type: "button" }, "Cancel");
      no.addEventListener("click", () => {
        toastEl.hidden = true;
      });
      node.append(yes, no);
    }, true);
  });
  document.getElementById("sync-open").addEventListener("click", () => connectSync("open"));
  document.getElementById("sync-create").addEventListener("click", () => connectSync("save"));
  document.getElementById("sync-disconnect").addEventListener("click", async () => {
    state.settings.syncPath = null;
    if (window.daymark) await window.daymark.clearWatch();
    commit({ content: false, render: false });
    syncSettingsForm();
  });
  document.getElementById("quit-btn").addEventListener("click", () => {
    if (window.daymark) window.daymark.quit();
  });
  if (window.daymark) {
    document.getElementById("btn-min").addEventListener("click", () => window.daymark.minimize());
    document.getElementById("btn-close").addEventListener("click", () => window.daymark.hide());
  }

  document.addEventListener("keydown", (event) => {
    const meta = event.metaKey || event.ctrlKey;
    if (meta && event.key.toLowerCase() === "n") {
      event.preventDefault();
      if (ui.settingsOpen) openSettings(false);
      document.getElementById("add-input").focus();
    } else if (meta && event.key.toLowerCase() === "f") {
      event.preventDefault();
      if (ui.settingsOpen) openSettings(false);
      ui.searchOpen = true;
      document.getElementById("search-row").hidden = false;
      document.getElementById("search").focus();
    } else if (event.key === "Escape") {
      if (ui.draftingList) {
        ui.draftingList = false;
        ui.draftName = "";
        renderChips();
        if (ui.settingsOpen) renderSettingsLists();
      } else if (ui.settingsOpen) openSettings(false);
      else if (ui.searchOpen) closeSearch();
      else if (ui.expandedId) {
        ui.expandedId = null;
        renderList();
        renderPopover();
      }
    }
  });

  document.addEventListener("focusout", () => {
    setTimeout(() => {
      if (!pendingRemote || isTyping()) return;
      const text = pendingRemote;
      pendingRemote = null;
      considerRemote(text);
    }, 0);
  });
}

async function boot() {
  applyTheme();
  bindEvents();
  if (window.daymark) {
    document.body.classList.add("is-app");
    await window.daymark.setAlwaysOnTop(!!state.settings.alwaysOnTop);
    await window.daymark.setAllSpaces(state.settings.allSpaces !== false);
    await window.daymark.setOpacity(state.settings.opacity || 1);
    await window.daymark.setOpenAtLogin(!!state.settings.openAtLogin);
    window.daymark.onFocusAdd(() => {
      if (ui.settingsOpen) openSettings(false);
      document.getElementById("add-input").focus();
    });
    window.daymark.onSync((text) => considerRemote(text));
    if (state.settings.syncPath) {
      const text = await window.daymark.readSync(state.settings.syncPath);
      if (text) considerRemote(text);
      else scheduleSync();
      await window.daymark.watchSync(state.settings.syncPath);
    }
  }
  if (window.daymark && window.daymark.getSize) {
    const current = await window.daymark.getSize();
    if (current) applyWidgetSize(current.width, current.height, false);
  } else if (state.settings.widgetWidth && state.settings.widgetHeight) {
    applyWidgetSize(state.settings.widgetWidth, state.settings.widgetHeight, false);
  } else {
    applyWidgetSize(380, 680, false);
  }
  renderApp();
  checkDue();
  let lastTick = nowHHMM() + todayIso();
  setInterval(() => {
    checkDue();
    const tick = nowHHMM() + todayIso();
    if (tick === lastTick) return;
    lastTick = tick;
    renderHeader();
    const busy = ui.expandedId || ui.settingsOpen || (document.activeElement && listEl.contains(document.activeElement));
    if (!busy) renderList();
  }, 15000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) checkDue();
  });
  if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0 && !window.daymark && !/^(localhost|127\.0\.0\.1|daymark\.local)$/.test(location.hostname)) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

boot();
