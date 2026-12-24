# Daymark

A to-do widget for Mac, Windows, and iPhone. You see what is left today, tick it done, and type the next thing there.

## Install it as an app

An agent installing this should follow `AGENTS.md` in this folder.

Publish this folder on GitHub, then give Cursor the link and say:

> Install Daymark as an app and move it to my applications.

From the project folder, that runs:

```bash
npm install
npm run install-app
```

- **Windows:** `%LOCALAPPDATA%\Programs\Daymark\Daymark.exe`, plus a Start menu shortcut named Daymark. It opens when the install finishes.
- **Mac:** `/Applications/Daymark.app`. It opens when the install finishes. The install has to run on the Mac. A Mac can also download `Daymark-mac-arm64.zip` or `Daymark-mac-x64.zip` from the repository Releases page, unzip it, and move `Daymark.app` into Applications. If macOS blocks the first open, right-click the app and choose Open.

The window is the widget. It uses the web view already on the computer, Edge WebView2 on Windows and WebKit on a Mac. Drag the widget from the date, the count, or any empty space. Drag the bottom-right corner to change its size, the same way you resize a shape, or choose Slim, Desk, or Board in Settings. It stays on top of the desktop, on every Space. Hide puts it in the menu bar or system tray. Quit is in the tray menu, and in Settings.

On a phone, turn on GitHub Pages for the repository root, open that site, then Share → Add to Home Screen. It opens as Daymark, with the same ticks and the same Add more field.

## Use it

The big number is how many tasks are still open today.

- Click a task once to mark it done. A line draws across the row and it stays in the list. Double-click it for the note, steps, and date.
- **Add more** is always at the bottom. Type and press Enter.
- A task with no day word is for today. `tomorrow`, `friday`, and `next monday` schedule it. `9am` or `at 5pm` sets a time. `#home` adds a tag. `@Work` files it on that list when the list name is one word. `every day` and `weekdays` repeat it. Finishing a repeat adds the next one.
- Open a task to write a note, add steps, pin it, move it to tomorrow, or change its list.
- Unfinished tasks from earlier days sit in today, marked with the day they came from.
- Tasks for a later day sit under **Later**. Finished ones stay on the list with a line through them, so you can still see them.
- **Next up** keeps a single task on screen. The count still includes the rest.
- Search, lists, Paper and Ink, and a compact layout are in the widget.

Ctrl or ⌘ N focuses Add more. Ctrl or ⌘ F searches. Ctrl Alt D, or ⌘ Option D, brings the window back.

## Mac and PC together

In Settings → Mac and PC, create or choose `daymark.json` inside a folder OneDrive or iCloud Drive already syncs. Point the other computer at that same file. The latest save wins.

A phone copy can Export and Import that file.

## What it carries from Notes, and what is extra

From Notes: lists, pins, search, a note on each item, steps you can tick, and a recently deleted pile you can restore for 30 days.

Extra, so it is a widget rather than a notebook:

- Tick and type without leaving the widget.
- A today count, with unfinished work carried into today.
- Plain-language add.
- A single next task when you want a quieter window.
- Daily and weekday repeats.
- A shared file between Mac and Windows.
- A quiet nudge at a task's time when the window is hidden.

Worth adding later, if you want to go further:

- A passcode on the list.
- One list two people can tick.
- A reminder that still fires after a restart, through the system calendar.
- Scan a page into a task.
- An iPhone Lock Screen button for the top task. Typing stays in Daymark, because Apple's widget gallery has no text field. That is why the Mac and Windows version is a window you keep on the desktop, and the iPhone version is the Home Screen app.

## Develop

```bash
npm install
npm test
npm start
```

`npm start` builds the desktop app with the tools already on the computer and opens it. Windows needs the Edge WebView2 Runtime. A Mac build has to be made on a Mac.
