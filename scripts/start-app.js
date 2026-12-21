const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { migrate } = require("./migrate-storage");

const root = path.join(__dirname, "..");
process.chdir(root);

const built = spawnSync(process.execPath, [path.join(root, "scripts", "build-app.js")], {
  cwd: root,
  stdio: "inherit",
});
if (built.status !== 0) process.exit(built.status || 1);

try { migrate(); } catch (error) { console.error(error); }

if (process.platform === "win32") {
  spawnSync("taskkill", ["/IM", "Daymark.exe", "/F", "/T"], { stdio: "ignore" });
  const exe = path.join(root, "release", "win-unpacked", "Daymark.exe");
  if (!fs.existsSync(exe)) {
    console.error("Daymark.exe was not produced.");
    process.exit(1);
  }
  const child = spawn(exe, [], { detached: true, stdio: "ignore" });
  child.unref();
} else if (process.platform === "darwin") {
  const appPath = path.join(root, "release", "Daymark.app");
  spawn("open", [appPath], { detached: true, stdio: "ignore" }).unref();
} else {
  console.error("Daymark runs on Windows and Mac.");
  process.exit(1);
}
