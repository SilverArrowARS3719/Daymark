const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = path.join(__dirname, "..");
process.chdir(root);
process.env.CSC_IDENTITY_AUTO_DISCOVERY = "false";

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: process.env,
  });
  if (result.status !== 0) {
    console.error("\n" + command + " " + args.join(" ") + " failed.");
    process.exit(result.status || 1);
  }
}

function psQuote(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function findNamed(dir, name) {
  if (!fs.existsSync(dir)) return null;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.name === name) return full;
    if (entry.isDirectory()) {
      const nested = findNamed(full, name);
      if (nested) return nested;
    }
  }
  return null;
}

function installWindows(exe) {
  const destDir = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Programs", "Daymark");
  spawnSync("taskkill", ["/IM", "Daymark.exe", "/F", "/T"], { stdio: "ignore" });
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      fs.rmSync(destDir, { recursive: true, force: true });
      break;
    } catch (error) {
      if (attempt === 7) throw error;
      spawnSync("powershell", ["-NoProfile", "-Command", "Start-Sleep -Milliseconds 250"], { stdio: "ignore" });
    }
  }
  fs.mkdirSync(path.dirname(destDir), { recursive: true });
  fs.cpSync(path.dirname(exe), destDir, { recursive: true });
  const target = path.join(destDir, "Daymark.exe");
  const link = path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "Microsoft", "Windows", "Start Menu", "Programs", "Daymark.lnk");
  const script = [
    "$W = New-Object -ComObject WScript.Shell",
    "$S = $W.CreateShortcut(" + psQuote(link) + ")",
    "$S.TargetPath = " + psQuote(target),
    "$S.WorkingDirectory = " + psQuote(destDir),
    "$S.Description = 'Daymark to-do widget'",
    "$S.Save()",
  ].join("\n");
  const scriptFile = path.join(os.tmpdir(), "daymark-shortcut.ps1");
  fs.writeFileSync(scriptFile, script, "utf8");
  const shortcut = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptFile], { stdio: "inherit" });
  if (shortcut.status !== 0) process.exit(shortcut.status || 1);
  const child = spawn(target, [], { detached: true, stdio: "ignore" });
  child.unref();
  console.log("\nDaymark is in your applications.");
  console.log(target);
  console.log("Start menu: Daymark");
}

function installMac(appPath) {
  const destinations = ["/Applications/Daymark.app", path.join(os.homedir(), "Applications", "Daymark.app")];
  let installed = null;
  let lastError = null;
  for (const dest of destinations) {
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.rmSync(dest, { recursive: true, force: true });
      fs.cpSync(appPath, dest, { recursive: true });
      installed = dest;
      break;
    } catch (error) {
      lastError = error;
    }
  }
  if (!installed) {
    console.error("Could not move Daymark into Applications.");
    console.error(lastError);
    console.error("The built app is here: " + appPath);
    process.exit(1);
  }
  const child = spawn("open", [installed], { detached: true, stdio: "ignore" });
  child.unref();
  console.log("\nDaymark is in your applications.");
  console.log(installed);
}

if (!fs.existsSync(path.join(root, "node_modules", "electron"))) {
  run("npm", ["install"]);
}

const arch = process.arch === "arm64" ? "arm64" : "x64";
if (process.platform === "win32") {
  run("npx", ["electron-builder", "--win", "dir", "--" + arch]);
  const exe = findNamed(path.join(root, "release"), "Daymark.exe");
  if (!exe) {
    console.error("The Windows app was not produced in release/.");
    process.exit(1);
  }
  installWindows(exe);
} else if (process.platform === "darwin") {
  run("npx", ["electron-builder", "--mac", "dir", "--" + arch]);
  const appPath = findNamed(path.join(root, "release"), "Daymark.app");
  if (!appPath) {
    console.error("The Mac app was not produced in release/.");
    process.exit(1);
  }
  installMac(appPath);
} else {
  console.log("This installer supports Windows and Mac. Run npm start to open Daymark here.");
  process.exit(1);
}
