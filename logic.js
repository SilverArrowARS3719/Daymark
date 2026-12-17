(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof root !== "undefined") root.DaymarkLogic = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const WEEKDAY = "sunday|monday|tuesday|thursday|wednesday|saturday|friday|tues|thurs|thur|wed|tue|thu|sun|mon|sat|fri";
  const DOW = {
    sun: 0, sunday: 0,
    mon: 1, monday: 1,
    tue: 2, tues: 2, tuesday: 2,
    wed: 3, wednesday: 3,
    thu: 4, thur: 4, thurs: 4, thursday: 4,
    fri: 5, friday: 5,
    sat: 6, saturday: 6,
  };

  function pad(number) {
    return String(number).padStart(2, "0");
  }

  function clamp(number, min, max) {
    return Math.min(max, Math.max(min, number));
  }

  function isoDay(date) {
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
  }

  function parseIsoDay(iso) {
    const parts = String(iso).split("-").map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function addDays(iso, count) {
    const date = parseIsoDay(iso);
    date.setDate(date.getDate() + count);
    return isoDay(date);
  }

  function dayOfStamp(stamp) {
    if (!stamp) return "";
    const date = new Date(stamp);
    if (Number.isNaN(date.getTime())) return "";
    return isoDay(date);
  }

  function nextWeekdayOnOrAfter(today, target) {
    const current = parseIsoDay(today).getDay();
    const delta = (target - current + 7) % 7;
    return addDays(today, delta);
  }

  function weekdayInNextWeek(today, target) {
    const coming = nextWeekdayOnOrAfter(today, target);
    if (coming === today) return addDays(today, 7);
    return addDays(coming, 7);
  }

  function nextWeekday(today) {
    let day = addDays(today, 1);
    for (let i = 0; i < 7; i += 1) {
      const dow = parseIsoDay(day).getDay();
      if (dow !== 0 && dow !== 6) return day;
      day = addDays(day, 1);
    }
    return day;
  }

  function escapeReg(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function to24(hour, minute, marker) {
    let h = Number(hour);
    const m = Number(minute == null ? 0 : minute);
    if (!Number.isInteger(h) || !Number.isInteger(m) || m < 0 || m > 59) return null;
    if (marker) {
      const ap = String(marker).toLowerCase();
      if (h < 1 || h > 12) return null;
      if (ap === "pm" && h !== 12) h += 12;
      if (ap === "am" && h === 12) h = 0;
    } else if (h < 0 || h > 23) {
      return null;
    }
    return pad(h) + ":" + pad(m);
  }

  function takeTime(text) {
    const patterns = [
      /\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i,
      /\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/i,
      /\b(\d{1,2})\s*(am|pm)\b/i,
    ];
    for (let i = 0; i < patterns.length; i += 1) {
      const match = text.match(patterns[i]);
      if (!match) continue;
      const minute = i === 2 ? "0" : match[2];
      const marker = i === 2 ? match[2] : match[3];
      const time = to24(match[1], i === 2 ? "0" : minute, marker);
      if (!time) continue;
      return { text: text.replace(match[0], " "), time: time };
    }
    return { text: text, time: null };
  }

  function parseQuickAdd(input, today, lists) {
    let text = String(input || "").trim();
    if (!text) return null;

    const tags = [];
    text = text.replace(/#([a-z0-9][\w-]*)/gi, function (_full, tag) {
      const clean = String(tag).toLowerCase();
      if (tags.indexOf(clean) === -1) tags.push(clean);
      return " ";
    });

    let listId = null;
    const ordered = (lists || []).slice().sort(function (a, b) {
      return String(b.name || "").length - String(a.name || "").length;
    });
    for (let i = 0; i < ordered.length; i += 1) {
      const list = ordered[i];
      const name = String(list.name || "").trim();
      if (!name || /\s/.test(name)) continue;
      const re = new RegExp("(^|\\s)@" + escapeReg(name) + "\\b", "i");
      if (!re.test(text)) continue;
      listId = list.id;
      text = text.replace(re, "$1 ");
      break;
    }

    let recurrence = null;
    text = text.replace(/\bevery\s+day\b|\bdaily\b/ig, function () {
      recurrence = "daily";
      return " ";
    });
    text = text.replace(/\bevery\s+weekday\b|\bweekdays\b/ig, function () {
      if (!recurrence) recurrence = "weekdays";
      return " ";
    });

    const timed = takeTime(text);
    text = timed.text;

    let day = today;
    let sawDate = false;
    const nextRe = new RegExp("\\bnext\\s+(" + WEEKDAY + ")\\b", "ig");
    text = text.replace(nextRe, function (_full, word) {
      const target = DOW[String(word).toLowerCase()];
      if (target == null) return _full;
      day = weekdayInNextWeek(today, target);
      sawDate = true;
      return " ";
    });
    if (!sawDate && /\btomorrow\b/i.test(text)) {
      day = addDays(today, 1);
      text = text.replace(/\btomorrow\b/ig, " ");
      sawDate = true;
    }
    if (!sawDate && /\b(?:today|tonight)\b/i.test(text)) {
      day = today;
      text = text.replace(/\b(?:today|tonight)\b/ig, " ");
      sawDate = true;
    }
    if (!sawDate) {
      const bare = text.match(new RegExp("\\b(?:on\\s+)?(" + WEEKDAY + ")\\b", "i"));
      if (bare) {
        const target = DOW[String(bare[1]).toLowerCase()];
        if (target != null) {
          day = nextWeekdayOnOrAfter(today, target);
          text = text.replace(bare[0], " ");
        }
      }
    }

    const title = text.replace(/\s+/g, " ").replace(/^[,.;:\-–—]+|[,.;:\-–—]+$/g, "").trim();
    if (!title) return null;
    return {
      title: title.slice(0, 500),
      day: day,
      time: timed.time,
      tags: tags.slice(0, 12),
      recurrence: recurrence,
      listId: listId,
    };
  }

  function haystack(task) {
    const steps = (task.subtasks || []).map(function (sub) { return sub.title; });
    return [task.title, task.notes ].concat(task.tags || [], steps).join(" ").toLowerCase();
  }

  function compareOpen(a, b) {
    if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
    if (a.time && b.time && a.time !== b.time) return a.time < b.time ? -1 : 1;
    if (!!a.time !== !!b.time) return a.time ? -1 : 1;
    if (a.day !== b.day) return a.day < b.day ? -1 : 1;
    return String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
  }

  function doneToday(task, today) {
    if (!task.done) return false;
    if (task.doneAt) return dayOfStamp(task.doneAt) === today;
    return task.day === today;
  }

  function selectTasks(tasks, today, opts) {
    const options = opts || {};
    const listId = options.listId || "all";
    const query = String(options.query || "").trim().toLowerCase();
    const focus = !!options.focus;
    const source = Array.isArray(tasks) ? tasks : [];
    const inList = source.filter(function (task) {
      return task && !task.deletedAt && (listId === "all" || task.listId === listId);
    });
    const todayOpen = inList.filter(function (task) {
      return !task.done && task.day <= today;
    }).sort(compareOpen);
    const todayDone = inList.filter(function (task) {
      return doneToday(task, today);
    }).sort(function (a, b) {
      return String(b.doneAt || "").localeCompare(String(a.doneAt || ""));
    });
    const later = inList.filter(function (task) {
      return !task.done && task.day > today;
    }).sort(function (a, b) {
      if (a.day !== b.day) return a.day < b.day ? -1 : 1;
      return compareOpen(a, b);
    });

    if (query) {
      const matched = inList.filter(function (task) {
        return haystack(task).indexOf(query) !== -1;
      }).sort(function (a, b) {
        function rank(task) {
          if (task.done) return 2;
          if (task.day > today) return 1;
          return 0;
        }
        const diff = rank(a) - rank(b);
        if (diff) return diff;
        return compareOpen(a, b);
      });
      return {
        mode: "search",
        todayOpenCount: todayOpen.length,
        todayDoneCount: todayDone.length,
        open: matched,
        later: [],
        done: [],
      };
    }

    return {
      mode: "today",
      todayOpenCount: todayOpen.length,
      todayDoneCount: todayDone.length,
      open: focus ? todayOpen.slice(0, 1) : todayOpen,
      later: focus ? [] : later,
      done: focus ? [] : todayDone,
    };
  }

  function completeTask(task, today, now) {
    const moment = now || new Date();
    if (task.done) {
      return { task: Object.assign({}, task, { done: false, doneAt: null }), spawn: null };
    }
    const finished = Object.assign({}, task, { done: true, doneAt: moment.toISOString() });
    if (task.recurrence !== "daily" && task.recurrence !== "weekdays") {
      return { task: finished, spawn: null };
    }
    const day = task.recurrence === "weekdays" ? nextWeekday(today) : addDays(today, 1);
    const spawn = Object.assign({}, task, {
      id: null,
      done: false,
      doneAt: null,
      day: day,
      pinned: false,
      createdAt: moment.toISOString(),
      deletedAt: null,
      subtasks: (task.subtasks || []).map(function (sub) {
        return Object.assign({}, sub, { id: null, done: false });
      }),
    });
    return { task: finished, spawn: spawn };
  }

  function purgeDeleted(tasks, nowMs) {
    const cutoff = nowMs - 30 * 24 * 60 * 60 * 1000;
    return (tasks || []).filter(function (task) {
      if (!task.deletedAt) return true;
      const time = new Date(task.deletedAt).getTime();
      return Number.isFinite(time) && time > cutoff;
    });
  }

  function listId(name, lists) {
    const base = String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "list";
    const taken = new Set((lists || []).map(function (list) { return list.id; }));
    let id = base;
    let n = 2;
    while (taken.has(id) || id === "all") {
      id = base + "-" + n;
      n += 1;
    }
    return id;
  }

  function defaultSettings() {
    return {
      theme: "paper",
      compact: false,
      focus: false,
      listId: "all",
      alwaysOnTop: true,
      allSpaces: true,
      opacity: 1,
      openAtLogin: false,
      syncPath: null,
      widgetWidth: null,
      widgetHeight: null,
    };
  }

  function emptyState() {
    return {
      version: 1,
      contentUpdatedAt: 0,
      lists: [{ id: "inbox", name: "Inbox", color: "#d4532b" }],
      tasks: [],
      settings: defaultSettings(),
    };
  }

  function normalizeTask(item, makeId, seen, listIds) {
    if (!item || typeof item !== "object") return null;
    const title = String(item.title || "").trim().slice(0, 500);
    if (!title) return null;
    let id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : "";
    if (!id || seen.has(id)) id = makeId();
    seen.add(id);

    const subtasks = [];
    if (Array.isArray(item.subtasks)) {
      for (let i = 0; i < item.subtasks.length; i += 1) {
        const sub = item.subtasks[i];
        if (!sub || typeof sub !== "object") continue;
        const subTitle = String(sub.title || "").trim().slice(0, 300);
        if (!subTitle) continue;
        let subId = typeof sub.id === "string" && sub.id.trim() ? sub.id.trim() : "";
        if (!subId || seen.has(subId)) subId = makeId();
        seen.add(subId);
        subtasks.push({ id: subId, title: subTitle, done: !!sub.done });
      }
    }

    const tags = [];
    if (Array.isArray(item.tags)) {
      for (let i = 0; i < item.tags.length && tags.length < 12; i += 1) {
        const clean = String(item.tags[i] || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24);
        if (clean && tags.indexOf(clean) === -1) tags.push(clean);
      }
    }

    const day = /^\d{4}-\d{2}-\d{2}$/.test(item.day || "") ? item.day : isoDay(new Date());
    const time = /^\d{2}:\d{2}$/.test(item.time || "") ? item.time : null;
    const recurrence = item.recurrence === "daily" || item.recurrence === "weekdays" ? item.recurrence : null;
    return {
      id: id,
      listId: listIds.has(item.listId) ? item.listId : "inbox",
      title: title,
      notes: String(item.notes || "").slice(0, 5000),
      subtasks: subtasks,
      done: !!item.done,
      doneAt: typeof item.doneAt === "string" ? item.doneAt : null,
      createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
      day: day,
      pinned: !!item.pinned,
      tags: tags,
      time: time,
      recurrence: recurrence,
      deletedAt: typeof item.deletedAt === "string" ? item.deletedAt : null,
    };
  }

  function normalizeState(raw, opts) {
    const makeId = (opts && opts.id) || function () { return "id-" + Math.random().toString(16).slice(2); };
    if (!raw || typeof raw !== "object") return emptyState();

    const lists = [];
    const seenLists = new Set();
    const sourceLists = Array.isArray(raw.lists) ? raw.lists : [];
    for (let i = 0; i < sourceLists.length; i += 1) {
      const item = sourceLists[i];
      if (!item || typeof item !== "object") continue;
      let id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : "";
      if (!id || seenLists.has(id) || id === "all") id = makeId();
      seenLists.add(id);
      const name = String(item.name || "Untitled").trim().slice(0, 40) || "Untitled";
      const color = /^#[0-9a-fA-F]{6}$/.test(item.color || "") ? String(item.color).toLowerCase() : "#d4532b";
      lists.push({ id: id, name: name, color: color });
    }
    if (!lists.some(function (list) { return list.id === "inbox"; })) {
      lists.unshift({ id: "inbox", name: "Inbox", color: "#d4532b" });
    }

    const listIds = new Set(lists.map(function (list) { return list.id; }));
    const seen = new Set();
    const tasks = [];
    const sourceTasks = Array.isArray(raw.tasks) ? raw.tasks : [];
    for (let i = 0; i < sourceTasks.length; i += 1) {
      const task = normalizeTask(sourceTasks[i], makeId, seen, listIds);
      if (task) tasks.push(task);
    }

    const settings = defaultSettings();
    const incoming = raw.settings && typeof raw.settings === "object" ? raw.settings : {};
    ["compact", "focus", "alwaysOnTop", "allSpaces", "openAtLogin"].forEach(function (key) {
      if (key in incoming) settings[key] = !!incoming[key];
    });
    if (incoming.theme === "ink") settings.theme = "ink";
    if (typeof incoming.listId === "string") settings.listId = incoming.listId;
    if ("opacity" in incoming) settings.opacity = clamp(Number(incoming.opacity) || 1, 0.8, 1);
    if ("widgetWidth" in incoming && incoming.widgetWidth != null) {
      settings.widgetWidth = clamp(Math.round(Number(incoming.widgetWidth)) || 380, 300, 720);
    }
    if ("widgetHeight" in incoming && incoming.widgetHeight != null) {
      settings.widgetHeight = clamp(Math.round(Number(incoming.widgetHeight)) || 680, 480, 980);
    }
    if (typeof incoming.syncPath === "string" && incoming.syncPath.trim()) settings.syncPath = incoming.syncPath.trim();
    if (settings.listId !== "all" && !listIds.has(settings.listId)) settings.listId = "all";

    return {
      version: 1,
      contentUpdatedAt: Number(raw.contentUpdatedAt) || Number(raw.updatedAt) || 0,
      lists: lists,
      tasks: tasks,
      settings: settings,
    };
  }

  return {
    isoDay: isoDay,
    parseIsoDay: parseIsoDay,
    addDays: addDays,
    dayOfStamp: dayOfStamp,
    nextWeekday: nextWeekday,
    parseQuickAdd: parseQuickAdd,
    selectTasks: selectTasks,
    completeTask: completeTask,
    purgeDeleted: purgeDeleted,
    listId: listId,
    emptyState: emptyState,
    normalizeState: normalizeState,
  };
});
