const fs = require("fs");
const os = require("os");
const path = require("path");

function dataDir() {
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "Daymark");
  }
  return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "Daymark");
}

function levelDirs() {
  const roots = [];
  if (process.platform === "darwin") {
    roots.push(path.join(os.homedir(), "Library", "Application Support", "Daymark"));
    roots.push(path.join(os.homedir(), "Library", "Application Support", "daymark"));
  } else {
    const roam = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    roots.push(path.join(roam, "Daymark"));
    roots.push(path.join(roam, "daymark"));
  }
  return roots.map((root) => path.join(root, "Local Storage", "leveldb")).filter((dir) => fs.existsSync(dir));
}

function filesIn(dir) {
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith(".log") || name.endsWith(".ldb"))
    .map((name) => path.join(dir, name));
}

function extractJson(buffer, keyIndex) {
  const key = Buffer.from("daymark.v1");
  let i = keyIndex + key.length;
  while (i < buffer.length && buffer[i] !== 0x7b) i += 1;
  if (i >= buffer.length) return null;
  let depth = 0;
  let end = i;
  let inStr = false;
  let esc = false;
  for (; end < buffer.length; end += 1) {
    const c = buffer[end];
    if (inStr) {
      if (esc) esc = false;
      else if (c === 0x5c) esc = true;
      else if (c === 0x22) inStr = false;
      continue;
    }
    if (c === 0x22) inStr = true;
    else if (c === 0x7b) depth += 1;
    else if (c === 0x7d) {
      depth -= 1;
      if (depth === 0) {
        end += 1;
        break;
      }
    }
  }
  if (depth !== 0) return null;
  try {
    const text = buffer.slice(i, end).toString("utf8");
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object") return null;
    return text;
  } catch (error) {
    return null;
  }
}

function latestFromDir(dir) {
  const key = Buffer.from("daymark.v1");
  let latest = null;
  for (const file of filesIn(dir)) {
    const buffer = fs.readFileSync(file);
    let idx = 0;
    while ((idx = buffer.indexOf(key, idx)) !== -1) {
      const json = extractJson(buffer, idx);
      if (json) latest = json;
      idx += key.length;
    }
  }
  return latest;
}

function migrate() {
  const destDir = dataDir();
  const dest = path.join(destDir, "migrate.json");
  if (fs.existsSync(dest)) return dest;
  let latest = null;
  for (const dir of levelDirs()) {
    const found = latestFromDir(dir);
    if (found) latest = found;
  }
  if (!latest) return null;
  fs.mkdirSync(destDir, { recursive: true });
  fs.writeFileSync(dest, latest, "utf8");
  return dest;
}

if (require.main === module) {
  const result = migrate();
  if (result) console.log("Saved the existing Daymark list for the new app.");
}

module.exports = { migrate, dataDir };
