// Highgrow desktop shell.
//
// Starts the app's built Node server (.output/server) inside this process on a
// free port bound to 127.0.0.1 only, then opens a window on it. Data lives in
// Electron's userData folder (macOS ~/Library/Application Support/Highgrow,
// Windows %APPDATA%\Highgrow).
import { app, BrowserWindow, Menu, shell, dialog, session } from "electron";
import net from "node:net";
import path from "node:path";
import fs from "node:fs";
import { pathToFileURL, fileURLToPath } from "node:url";
import { checkForUpdates, startUpdateChecks } from "./updater.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
app.setName("Highgrow");

/** The built server: bundled into Resources when packaged, .output in dev. */
function serverEntry() {
  const packaged = path.join(process.resourcesPath ?? "", "app-server", "server", "index.mjs");
  if (app.isPackaged && fs.existsSync(packaged)) return packaged;
  return path.join(here, "..", ".output", "server", "index.mjs");
}

// The same port every launch keeps the page's address the same, so things the
// window remembers (theme, last location) survive a restart. If another
// program has it, any free port works.
const PREFERRED_PORT = 47820;

function listenOn(port) {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(port, "127.0.0.1", () => {
      const { port: got } = srv.address();
      srv.close(() => resolve(got));
    });
  });
}

async function freePort() {
  try {
    return await listenOn(PREFERRED_PORT);
  } catch {
    return listenOn(0);
  }
}

async function waitForServer(url, timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status < 500) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("The Highgrow server did not start in time.");
}

let mainWindow = null;
let baseUrl = "";

async function startServer() {
  const port = await freePort();
  process.env.PORT = String(port);
  process.env.HOST = "127.0.0.1";
  process.env.NITRO_HOST = "127.0.0.1";
  process.env.HIGHGROW_DATA_DIR ??= app.getPath("userData");
  process.env.HIGHGROW_DESKTOP = "1";
  process.env.PUBLIC_APP_URL ??= `http://127.0.0.1:${port}`;
  await import(pathToFileURL(serverEntry()).href);
  baseUrl = `http://127.0.0.1:${port}`;
  // Opening the database (and first-run setup) happens on the first request.
  await waitForServer(`${baseUrl}/dashboard`);
}

function isAppUrl(url) {
  return url.startsWith(baseUrl + "/") || url === baseUrl;
}

// The app's own pages may ask for location (Near me, day routes); nothing
// else is granted. The OS still asks the user the first time.
function allowLocation() {
  const allowed = new Set(["geolocation"]);
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(allowed.has(permission) && isAppUrl(details.requestingUrl ?? wc.getURL()));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => {
    return allowed.has(permission) && isAppUrl(origin ?? "");
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    title: "Highgrow",
    backgroundColor: "#0b1210",
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  mainWindow.once("ready-to-show", () => mainWindow?.show());

  // Links to other sites (store websites, Google sign-in, maps) open in the
  // user's normal browser, never inside the app window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url)) return { action: "allow" };
    if (/^https?:|^mailto:|^tel:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isAppUrl(url)) {
      event.preventDefault();
      if (/^https?:|^mailto:|^tel:/.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.loadURL(`${baseUrl}/dashboard`);
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function buildMenu() {
  const template = [
    ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
    { role: "fileMenu" },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools" }]),
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        {
          label: "Open Data Folder",
          click: () => shell.openPath(process.env.HIGHGROW_DATA_DIR ?? app.getPath("userData")),
        },
        {
          label: "Check for Updates…",
          click: () => void checkForUpdates({ manual: true }),
        },
        {
          label: "Highgrow on GitHub",
          click: () => shell.openExternal("https://github.com/colinrobertson536-oss/highgrow"),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// One running copy only: the embedded database can't be opened twice.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    buildMenu();
    try {
      await startServer();
    } catch (e) {
      dialog.showErrorBox("Highgrow couldn't start", String(e instanceof Error ? e.stack : e));
      app.quit();
      return;
    }
    allowLocation();
    createWindow();
    startUpdateChecks();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  // Close the database cleanly before exiting so nothing is half-written.
  let closing = false;
  app.on("before-quit", (event) => {
    const closeDb = globalThis.__highgrowCloseDb;
    if (closing || typeof closeDb !== "function") return;
    event.preventDefault();
    closing = true;
    Promise.race([closeDb(), new Promise((r) => setTimeout(r, 5_000))])
      .catch(() => {})
      .finally(() => app.exit(0));
  });

  // The embedded web server traps SIGINT/SIGTERM to stop itself but never exits
  // the process; turn those signals into a normal app quit.
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => app.quit());
}
