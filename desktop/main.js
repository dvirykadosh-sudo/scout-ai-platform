"use strict";
const { app, BrowserWindow, Menu, shell, session, dialog } = require("electron");
const path = require("path");
const fs = require("fs");

const SITE = "https://shevet-maoz-app.onrender.com";
const SITE_HOST = new URL(SITE).host;
const ICON = path.join(__dirname, "icon.ico");

app.setAppUserModelId("il.shevet.maoz.generator");

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win = null;
  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  const stateFile = () => path.join(app.getPath("userData"), "window-state.json");
  const loadState = () => {
    try { return JSON.parse(fs.readFileSync(stateFile(), "utf8")); } catch { return {}; }
  };
  const saveState = () => {
    if (!win || win.isDestroyed()) return;
    try {
      const b = win.getNormalBounds();
      fs.writeFileSync(stateFile(), JSON.stringify({ ...b, max: win.isMaximized() }));
    } catch { /* לא קריטי */ }
  };

  const isSite = (u) => { try { return new URL(u).host === SITE_HOST; } catch { return false; } };
  const openExternal = (u) => { try { const p = new URL(u); if (p.protocol === "https:" || p.protocol === "http:" || p.protocol === "mailto:" || p.protocol === "tel:") shell.openExternal(u); } catch { /* מתעלמים */ } };

  const showOffline = () => {
    if (!win || win.isDestroyed()) return;
    win.loadFile(path.join(__dirname, "offline.html"), { query: { url: SITE } });
  };

  const buildMenu = () => {
    const wc = () => (win && !win.isDestroyed() ? win.webContents : null);
    const tpl = [
      { label: "קובץ", submenu: [
        { label: "הדפסה", accelerator: "CmdOrCtrl+P", click: () => wc()?.print() },
        { label: "פתיחה בדפדפן", click: () => openExternal(wc()?.getURL()?.startsWith("http") ? wc().getURL() : SITE) },
        { type: "separator" },
        { label: "יציאה", accelerator: "Alt+F4", role: "quit" },
      ] },
      { label: "תצוגה", submenu: [
        { label: "רענון", accelerator: "CmdOrCtrl+R", click: () => (wc()?.getURL()?.startsWith("http") ? wc().reload() : win.loadURL(SITE)) },
        { label: "רענון מלא", accelerator: "CmdOrCtrl+Shift+R", click: () => wc()?.reloadIgnoringCache() },
        { label: "מסך מלא", accelerator: "F11", role: "togglefullscreen" },
        { type: "separator" },
        { label: "הגדלה", accelerator: "CmdOrCtrl+Plus", role: "zoomIn" },
        { label: "הקטנה", accelerator: "CmdOrCtrl+-", role: "zoomOut" },
        { label: "איפוס גודל", accelerator: "CmdOrCtrl+0", role: "resetZoom" },
      ] },
      { label: "ניווט", submenu: [
        { label: "אחורה", accelerator: "Alt+Left", click: () => wc()?.navigationHistory?.canGoBack() && wc().navigationHistory.goBack() },
        { label: "קדימה", accelerator: "Alt+Right", click: () => wc()?.navigationHistory?.canGoForward() && wc().navigationHistory.goForward() },
        { label: "דף הבית", accelerator: "Alt+Home", click: () => win?.loadURL(SITE) },
      ] },
      { label: "עזרה", submenu: [
        { label: "אודות", click: () => dialog.showMessageBox(win, { type: "info", title: "אודות", message: "מחולל פעולות - שבט מעוז", detail: `גרסת אפליקציה ${app.getVersion()}\nהאפליקציה מציגה את האתר ${SITE} ומתעדכנת אוטומטית יחד איתו.`, buttons: ["סגירה"] }) },
      ] },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
  };

  const createWindow = () => {
    const st = loadState();
    win = new BrowserWindow({
      width: st.width || 1280,
      height: st.height || 860,
      x: st.x,
      y: st.y,
      minWidth: 380,
      minHeight: 560,
      show: false,
      title: "מחולל פעולות - שבט מעוז",
      icon: ICON,
      backgroundColor: "#0b0d12",
      autoHideMenuBar: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
    });
    if (st.max) win.maximize();
    win.once("ready-to-show", () => win.show());
    win.on("close", saveState);
    win.on("page-title-updated", (e) => e.preventDefault());

    win.webContents.setWindowOpenHandler(({ url }) => {
      if (isSite(url)) return { action: "allow" };
      openExternal(url);
      return { action: "deny" };
    });
    win.webContents.on("will-navigate", (e, url) => {
      if (url.startsWith("file:") || isSite(url)) return;
      e.preventDefault();
      openExternal(url);
    });
    win.webContents.on("did-fail-load", (_e, code, _desc, url, isMain) => {
      if (!isMain || code === -3 || url.startsWith("file:")) return;
      showOffline();
    });
    win.webContents.on("render-process-gone", () => win && !win.isDestroyed() && win.loadURL(SITE));

    win.loadFile(path.join(__dirname, "splash.html")).then(() => win.loadURL(SITE)).catch(showOffline);
  };

  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
      const ok = ["media", "notifications", "clipboard-sanitized-write", "fullscreen"].includes(permission) && isSite(details.requestingUrl || wc.getURL());
      cb(ok);
    });
    buildMenu();
    createWindow();
    app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });

  app.on("web-contents-created", (_e, contents) => {
    contents.on("will-attach-webview", (ev) => ev.preventDefault());
  });
  app.on("window-all-closed", () => app.quit());
}
