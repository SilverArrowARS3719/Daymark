const assert = require("assert");
const logic = require("../logic");

let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log("ok  " + name);
  } catch (error) {
    failed += 1;
    console.error("FAIL " + name);
    console.error(error);
  }
}

const today = "2026-12-16";

test("16 Dec 2026 is Wednesday", function () {
  assert.strictEqual(new Date(2026, 11, 16).getDay(), 3);
});

test("plain title stays today", function () {
  const parsed = logic.parseQuickAdd("Buy 2 apples", today, []);
  assert.strictEqual(parsed.title, "Buy 2 apples");
  assert.strictEqual(parsed.day, today);
  assert.strictEqual(parsed.time, null);
  assert.strictEqual(parsed.recurrence, null);
});

test("tomorrow, clock time, tag, and list", function () {
  const lists = [
    { id: "inbox", name: "Inbox" },
    { id: "work", name: "Work" },
    { id: "workout", name: "Workout" },
  ];
  const friday = logic.parseQuickAdd("Gym on friday at 7am #Health", today, lists);
  assert.strictEqual(friday.title, "Gym");
  assert.strictEqual(friday.day, "2026-12-18");
  assert.strictEqual(friday.time, "07:00");
  assert.deepStrictEqual(friday.tags, ["health"]);

  const mail = logic.parseQuickAdd("email @work tomorrow", today, lists);
  assert.strictEqual(mail.title, "email");
  assert.strictEqual(mail.listId, "work");
  assert.strictEqual(mail.day, "2026-12-17");

  const long = logic.parseQuickAdd("@workout plan", today, lists);
  assert.strictEqual(long.listId, "workout");
  assert.strictEqual(long.title, "plan");

  const short = logic.parseQuickAdd("@work plan", today, lists);
  assert.strictEqual(short.listId, "work");
});

test("weekdays, next monday, and coming monday", function () {
  const stand = logic.parseQuickAdd("Standup 9:30 weekdays", today, []);
  assert.strictEqual(stand.title, "Standup");
  assert.strictEqual(stand.time, "09:30");
  assert.strictEqual(stand.recurrence, "weekdays");
  assert.strictEqual(stand.day, today);

  const next = logic.parseQuickAdd("Pay rent next monday", today, []);
  assert.strictEqual(next.title, "Pay rent");
  assert.strictEqual(next.day, "2026-12-28");

  const coming = logic.parseQuickAdd("Call monday", today, []);
  assert.strictEqual(coming.day, "2026-12-21");
  assert.strictEqual(coming.title, "Call");
});

test("a date with no words is refused", function () {
  assert.strictEqual(logic.parseQuickAdd("tomorrow", today, []), null);
  assert.strictEqual(logic.parseQuickAdd("   ", today, []), null);
});

test("today view carries unfinished work and hides other days", function () {
  const tasks = [
    { id: "1", listId: "inbox", title: "Old", day: "2026-12-14", done: false, deletedAt: null, pinned: false, createdAt: "a", tags: [], subtasks: [] },
    { id: "2", listId: "inbox", title: "Now", day: today, done: false, deletedAt: null, pinned: true, time: "15:00", createdAt: "b", tags: [], subtasks: [] },
    { id: "3", listId: "inbox", title: "Later", day: "2026-12-20", done: false, deletedAt: null, pinned: false, createdAt: "c", tags: [], subtasks: [] },
    { id: "4", listId: "inbox", title: "Finished", day: today, done: true, doneAt: new Date(2026, 11, 16, 9).toISOString(), deletedAt: null, pinned: false, createdAt: "d", tags: [], subtasks: [] },
    { id: "5", listId: "inbox", title: "Yesterday done", day: "2026-12-15", done: true, doneAt: new Date(2026, 11, 15, 9).toISOString(), deletedAt: null, pinned: false, createdAt: "e", tags: [], subtasks: [] },
    { id: "6", listId: "work", title: "Other list", day: today, done: false, deletedAt: null, pinned: false, createdAt: "f", tags: ["home"], subtasks: [] },
  ];
  const view = logic.selectTasks(tasks, today, { listId: "all" });
  assert.deepStrictEqual(view.open.map(function (task) { return task.id; }), ["2", "1", "6"]);
  assert.strictEqual(view.todayOpenCount, 3);
  assert.deepStrictEqual(view.later.map(function (task) { return task.id; }), ["3"]);
  assert.deepStrictEqual(view.done.map(function (task) { return task.id; }), ["4"]);

  const focus = logic.selectTasks(tasks, today, { focus: true });
  assert.strictEqual(focus.open.length, 1);
  assert.strictEqual(focus.open[0].id, "2");
  assert.strictEqual(focus.todayOpenCount, 3);
  assert.strictEqual(focus.later.length, 0);

  const found = logic.selectTasks(tasks, today, { query: "home" });
  assert.deepStrictEqual(found.open.map(function (task) { return task.id; }), ["6"]);
});

test("completing a repeating task does not rewrite its steps", function () {
  const step = { id: "s", title: "Warm up", done: true };
  const task = {
    id: "t",
    title: "Gym",
    day: today,
    done: false,
    recurrence: "daily",
    subtasks: [step],
    pinned: true,
  };
  const result = logic.completeTask(task, today, new Date(2026, 11, 16, 18));
  assert.strictEqual(result.task.done, true);
  assert.strictEqual(logic.dayOfStamp(result.task.doneAt), today);
  assert.strictEqual(step.done, true);
  assert.strictEqual(result.spawn.day, "2026-12-17");
  assert.strictEqual(result.spawn.subtasks[0].done, false);
  assert.notStrictEqual(result.spawn.subtasks[0], step);
  assert.strictEqual(result.spawn.pinned, false);

  const friday = logic.completeTask(
    { id: "w", title: "Standup", recurrence: "weekdays", done: false, subtasks: [] },
    "2026-12-18",
    new Date(2026, 11, 18, 9)
  );
  assert.strictEqual(friday.spawn.day, "2026-12-21");
});

test("deleted tasks leave after 30 days and blank titles are dropped", function () {
  const now = new Date(2026, 11, 16).getTime();
  const old = new Date(now - 31 * 24 * 60 * 60 * 1000).toISOString();
  const fresh = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
  const kept = logic.purgeDeleted([
    { title: "keep", deletedAt: null },
    { title: "recent", deletedAt: fresh },
    { title: "gone", deletedAt: old },
  ], now);
  assert.deepStrictEqual(kept.map(function (task) { return task.title; }), ["keep", "recent"]);

  const state = logic.normalizeState({
    lists: [{ id: "work", name: "Work", color: "#336699" }],
    tasks: [{ title: "  " }, { id: "a", title: "Ship", listId: "missing", tags: ["Home", "home"] }],
    settings: { theme: "ink", opacity: 0.2, listId: "nope" },
    updatedAt: 12,
  }, { id: function () { return "made"; } });
  assert.strictEqual(state.lists[0].id, "inbox");
  assert.strictEqual(state.tasks.length, 1);
  assert.strictEqual(state.tasks[0].listId, "inbox");
  assert.deepStrictEqual(state.tasks[0].tags, ["home"]);
  assert.strictEqual(state.settings.theme, "ink");
  assert.strictEqual(state.settings.opacity, 0.8);
  assert.strictEqual(state.settings.listId, "all");
  assert.strictEqual(state.contentUpdatedAt, 12);
  assert.strictEqual(logic.listId("Home", state.lists), "home");
  assert.strictEqual(logic.listId("Work", state.lists), "work-2");
  assert.strictEqual(logic.listId("Inbox", state.lists), "inbox-2");
});

if (failed) {
  console.error(failed + " failed");
  process.exit(1);
}
console.log("all passed");
