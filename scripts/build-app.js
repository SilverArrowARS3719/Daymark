const { spawnSync } = require("child_process");
const fs = require("fs");
const https = require("https");
const os = require("os");
const path = require("path");

const root = path.join(__dirname, "..");
const WEBVIEW_VERSION = "1.0.2903.40";
const APP_FILES = [
  "index.html",
  "app.js",
  "logic.js",
  "styles.css",
  "desktop.js",
  "manifest.webmanifest",
  "sw.js",
  "favicon.svg",
  "icon-512.png",
  "apple-touch-icon.png",
];

function fail(message) {
  console.error(message);
  process.exit(1);
}

function run(command, args, options) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    shell: false,
    ...options,
  });
  if (result.status !== 0) fail(command + " failed.");
}

function copyApp(dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const file of APP_FILES) {
    fs.copyFileSync(path.join(root, file), path.join(dest, file));
  }
  fs.cpSync(path.join(root, "fonts"), path.join(dest, "fonts"), { recursive: true });
}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    https.get(url, (response) => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        file.close();
        fs.unlinkSync(dest);
        download(response.headers.location, dest).then(resolve, reject);
        return;
      }
      if (response.statusCode !== 200) {
        reject(new Error("Download failed: " + response.statusCode + " " + url));
        return;
      }
      response.pipe(file);
      file.on("finish", () => file.close(resolve));
    }).on("error", reject);
  });
}

function findFile(dir, name) {
  if (!fs.existsSync(dir)) return null;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.name === name) return full;
    if (entry.isDirectory()) {
      const nested = findFile(full, name);
      if (nested) return nested;
    }
  }
  return null;
}

async function ensureWebView2() {
  const vendor = path.join(root, "vendor", "webview2");
  const picked = pickWebView2(vendor);
  if (picked) return picked;

  fs.mkdirSync(vendor, { recursive: true });
  const nupkg = path.join(vendor, "webview2.nupkg");
  const zip = path.join(vendor, "webview2.zip");
  console.log("Downloading the Windows web view.");
  await download("https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/" + WEBVIEW_VERSION, nupkg);
  fs.copyFileSync(nupkg, zip);
  const extract = spawnSync("powershell", [
    "-NoProfile",
    "-Command",
    "Expand-Archive -LiteralPath '" + zip.replace(/'/g, "''") + "' -DestinationPath '" + vendor.replace(/'/g, "''") + "' -Force",
  ], { stdio: "inherit" });
  if (extract.status !== 0) fail("Could not unpack the Windows web view.");

  const unpacked = pickWebView2(vendor);
  if (!unpacked) fail("The Windows web view package is incomplete.");
  return unpacked;
}

function pickWebView2(vendor) {
  const core = path.join(vendor, "lib", "net462", "Microsoft.Web.WebView2.Core.dll");
  const forms = path.join(vendor, "lib", "net462", "Microsoft.Web.WebView2.WinForms.dll");
  const loader = path.join(vendor, "runtimes", "win-x64", "native", "WebView2Loader.dll");
  if (fs.existsSync(core) && fs.existsSync(forms) && fs.existsSync(loader)) {
    return { core, forms, loader, dir: vendor };
  }
  return null;
}

function findCsc() {
  const windir = process.env.WINDIR || "C:\\Windows";
  const candidates = [
    path.join(windir, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe"),
    path.join(windir, "Microsoft.NET", "Framework", "v4.0.30319", "csc.exe"),
  ];
  const found = candidates.find((file) => fs.existsSync(file));
  if (found) return found;
  const roots = [
    path.join(process.env["ProgramFiles"] || "C:\\Program Files", "Microsoft Visual Studio"),
    path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Microsoft Visual Studio"),
  ];
  function walk(dir, depth) {
    if (depth > 6 || !fs.existsSync(dir)) return null;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (error) { return null; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isFile() && entry.name.toLowerCase() === "csc.exe") return full;
      if (entry.isDirectory()) {
        const nested = walk(full, depth + 1);
        if (nested) return nested;
      }
    }
    return null;
  }
  for (const rootDir of roots) {
    const hit = walk(rootDir, 0);
    if (hit) return hit;
  }
  return null;
}

function makeIcon(dest) {
  const png = fs.readFileSync(path.join(root, "icon-512.png"));
  if (png.length < 24 || png.toString("ascii", 1, 4) !== "PNG") fail("icon-512.png is not a PNG.");
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  const entry = Buffer.alloc(16);
  entry[0] = width >= 256 ? 0 : width;
  entry[1] = height >= 256 ? 0 : height;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(png.length, 8);
  entry.writeUInt32LE(22, 12);
  fs.writeFileSync(dest, Buffer.concat([header, entry, png]));
}

async function buildWindows() {
  const csc = findCsc();
  if (!csc) fail("The Windows C# compiler is missing.");
  const webview = await ensureWebView2();
  const out = path.join(root, "release", "win-unpacked");
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  copyApp(path.join(out, "app"));
  const ico = path.join(out, "Daymark.ico");
  makeIcon(ico);
  fs.copyFileSync(webview.core, path.join(out, "Microsoft.Web.WebView2.Core.dll"));
  fs.copyFileSync(webview.forms, path.join(out, "Microsoft.Web.WebView2.WinForms.dll"));
  fs.copyFileSync(webview.loader, path.join(out, "WebView2Loader.dll"));
  run(csc, [
    "/nologo",
    "/target:winexe",
    "/platform:x64",
    "/optimize+",
    "/win32icon:" + ico,
    "/win32manifest:" + path.join(root, "desktop", "windows", "app.manifest"),
    "/r:System.Windows.Forms.dll",
    "/r:System.Drawing.dll",
    "/r:System.Web.Extensions.dll",
    "/r:" + path.join(out, "Microsoft.Web.WebView2.Core.dll"),
    "/r:" + path.join(out, "Microsoft.Web.WebView2.WinForms.dll"),
    "/out:" + path.join(out, "Daymark.exe"),
    path.join(root, "desktop", "windows", "Daymark.cs"),
  ]);
  if (!fs.existsSync(path.join(out, "Daymark.exe"))) fail("Daymark.exe was not produced.");
  console.log(path.join(out, "Daymark.exe"));
  return out;
}

function macArch() {
  const requested = String(process.env.DAYMARK_ARCH || "").toLowerCase();
  if (requested === "arm64") return "arm64";
  if (requested === "x64" || requested === "x86_64") return "x86_64";
  return process.arch === "arm64" ? "arm64" : "x86_64";
}

function buildMac() {
  const arch = macArch();
  const outApp = path.join(root, "release", "Daymark.app");
  const macOS = path.join(outApp, "Contents", "MacOS");
  const resources = path.join(outApp, "Contents", "Resources");
  fs.rmSync(outApp, { recursive: true, force: true });
  fs.mkdirSync(macOS, { recursive: true });
  fs.mkdirSync(resources, { recursive: true });
  fs.copyFileSync(path.join(root, "desktop", "mac", "Info.plist"), path.join(outApp, "Contents", "Info.plist"));
  copyApp(path.join(resources, "app"));
  run("swiftc", [
    "-O",
    "-target", arch + "-apple-macos11",
    "-framework", "Cocoa",
    "-framework", "WebKit",
    "-framework", "ServiceManagement",
    "-framework", "Carbon",
    "-o", path.join(macOS, "Daymark"),
    path.join(root, "desktop", "mac", "main.swift"),
  ]);
  const iconset = path.join(root, "release", "Daymark.iconset");
  fs.rmSync(iconset, { recursive: true, force: true });
  fs.mkdirSync(iconset, { recursive: true });
  const png = path.join(root, "icon-512.png");
  const sizes = [16, 32, 64, 128, 256, 512];
  for (const size of sizes) {
    run("sips", ["-z", String(size), String(size), png, "--out", path.join(iconset, "icon_" + size + "x" + size + ".png")]);
    if (size <= 256) {
      run("sips", ["-z", String(size * 2), String(size * 2), png, "--out", path.join(iconset, "icon_" + size + "x" + size + "@2x.png")]);
    }
  }
  run("iconutil", ["-c", "icns", iconset, "-o", path.join(resources, "AppIcon.icns")]);
  fs.rmSync(iconset, { recursive: true, force: true });
  console.log(outApp);
  return outApp;
}

async function main() {
  if (process.platform === "win32") await buildWindows();
  else if (process.platform === "darwin") buildMac();
  else fail("Daymark builds on Windows and Mac.");
}

main().catch((error) => fail(error.message || String(error)));
