# Install this app

The product in this folder is a desktop to-do widget. When someone asks to install it, download it, or move it to Applications, do only the steps below. Do not redesign it, rename it, or start a preview server as part of the install.

1. Work from the repository root. That is the folder that contains `package.json` and this file.
2. The install has to run on the computer that will keep the app. A Linux cloud machine cannot write into Applications on a Mac or into Programs on a Windows PC. If this session is not on that Mac or PC, stop and say so. Do not tell the person to run the commands themselves as a substitute for installing.
3. If Node.js is missing, or `node -v` is older than 20, stop and tell the person to install Node.js 20 or newer. Do not pick a substitute installer.
4. Run `npm install`.
5. Run `npm run install-app`.
6. Tell the person where it landed and that the app is open.

Windows installs to `%LOCALAPPDATA%\Programs\Daymark\Daymark.exe` and adds a Start menu shortcut named Daymark. After that, searching for Daymark finds it.

Mac installs to `/Applications/Daymark.app`. If that folder is not writable, the script uses `~/Applications/Daymark.app`. The Mac build has to be made on a Mac. `npm run install-app` on a Mac does that and copies the app into Applications.

A Mac can also download a built app from the repository Releases page: `Daymark-mac-arm64.zip` for Apple silicon, or `Daymark-mac-x64.zip` for an Intel Mac. Unzip it and move `Daymark.app` into Applications. If macOS blocks the first open, the person opens it with right-click, then Open.

The window is the widget. It does not need a port, a browser, or a chosen folder. Do not claim a port. Do not run `npm start` instead of `npm run install-app`. Windows uses the Edge WebView2 Runtime already on the PC. A Mac build uses the system web view and has to be made on a Mac.

If `npm install` or `npm run install-app` fails, show the error and stop. Do not copy files into Applications by hand and do not invent another install path.

A browser preview is separate from installing. Only start one when the person asks to see it in a browser, and only after claiming a port from Porthold on that computer.
