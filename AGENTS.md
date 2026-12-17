# Install this app

The product in this folder is a desktop to-do widget. When someone asks to install it, download it, or move it to Applications, do only the steps below. Do not redesign it, rename it, or start a preview server as part of the install.

1. Work from the repository root. That is the folder that contains `package.json` and this file.
2. If Node.js is missing, or `node -v` is older than 20, stop and tell the person to install Node.js 20 or newer. Do not pick a substitute installer.
3. Run `npm install`.
4. Run `npm run install-app`.
5. Tell the person where it landed and that the app is open.

Windows installs to `%LOCALAPPDATA%\Programs\Daymark\Daymark.exe` and adds a Start menu shortcut named Daymark.

Mac installs to `/Applications/Daymark.app`. If that folder is not writable, the script uses `~/Applications/Daymark.app`.

The window is the widget. It does not need a port, a browser, or a chosen folder. Do not claim a port. Do not run `npm start` instead of `npm run install-app`.

If `npm install` or `npm run install-app` fails, show the error and stop. Do not copy files into Applications by hand and do not invent another install path.

A browser preview is separate from installing. Only start one when the person asks to see it in a browser, and only after claiming a port from Porthold on that computer.
