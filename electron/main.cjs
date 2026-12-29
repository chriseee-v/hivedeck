const { app, BrowserWindow, WebContentsView, ipcMain, shell } = require("electron");
const { spawn, execFile } = require("child_process");
const path = require("path");
const fs = require("fs");

const isWin = process.platform === "win32";
const DEV_URL = process.env.HIVEDCK_DEV_URL || "http://localhost:8080";

// ---------- OpenCode CLI (the only model provider) ----------
function opencodeCmd() {
  return isWin ? "opencode.cmd" : "opencode";
}
function spawnOpencode(args, opts = {}) {
  // stdin must be ignored: with an open pipe stdin, `opencode run` waits
  // for EOF before emitting anything (the prompt travels via argv instead).
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const stdio = ["ignore", "pipe", "pipe"];
  // .cmd shims on Windows need a shell; args are quoted for cmd.exe.
  if (isWin) {
    const quoted = args.map((a) => (/[\s"]/.test(String(a)) ? `"${String(a).replace(/"/g, '\\"')}"` : a));
    return spawn([opencodeCmd(), ...quoted].join(" "), {
      cwd: opts.cwd || process.cwd(),
      shell: true,
      windowsHide: true,
      stdio,
      env,
    });
  }
  return spawn(opencodeCmd(), args, { cwd: opts.cwd || process.cwd(), windowsHide: true, stdio, env });
}
function execOpencode(args, timeout = 20000) {
  return new Promise((resolve) => {
    if (isWin) {
      const quoted = args.map((a) => (/[\s"]/.test(String(a)) ? `"${String(a).replace(/"/g, '\\"')}"` : a));
      execFile("cmd.exe", ["/d", "/s", "/c", [opencodeCmd(), ...quoted].join(" ")], { timeout }, (err, stdout) =>
        resolve(err ? "" : stdout),
      );
    } else {
      execFile(opencodeCmd(), args, { timeout }, (err, stdout) => resolve(err ? "" : stdout));
    }
  });
}

const runs = new Map(); // runId -> child

ipcMain.handle("opencode:status", async () => {
  const out = await execOpencode(["--version"], 8000);
  const version = out.trim().split(/\r?\n/)[0];
  if (!version) return { ok: false, error: "opencode CLI not found on PATH" };
  // Active OpenCode account label (first entry in `auth list` after a switch).
  let account = "";
  try {
    const authOut = await execOpencode(["auth", "list"], 8000);
    for (const line of authOut.split(/\r?\n/)) {
      const m = line.match(/OpenCode\s+(\S+)/);
      if (m) { account = m[1]; break; }
    }
  } catch {}
  return { ok: true, version, ...(account ? { account } : {}) };
});
ipcMain.handle("opencode:models", async () => {
  const out = await execOpencode(["models"], 30000);
  return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
});
ipcMain.handle("opencode:sessions", async () => {
  const out = await execOpencode(["session", "list"], 30000);
  return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 100);
});
ipcMain.handle("opencode:run", (event, req) => {
  const runId = typeof req.runId === "string" && req.runId ? req.runId : `run-${Date.now()}`;
  const win = BrowserWindow.fromWebContents(event.sender);
  const send = (payload) => {
    if (win && !win.isDestroyed()) win.webContents.send("opencode:event", { runId, ...payload });
  };
  const args = ["run", "--format", "json", "--auto"];
  if (req.sessionId) args.push("--session", String(req.sessionId));
  if (req.model) args.push("--model", String(req.model));
  if (req.title) args.push("--title", String(req.title));
  if (Array.isArray(req.files)) {
    for (const f of req.files) if (f) args.push("--file", String(f));
  }
  args.push(String(req.prompt || ""));
  let child;
  try {
    child = spawnOpencode(args, req.cwd ? { cwd: String(req.cwd) } : {});
  } catch (e) {
    send({ type: "error", error: String(e && e.message ? e.message : e) });
    return { runId };
  }
  runs.set(runId, child);
  let buf = "";
  let emittedText = false;
  let errored = false;
  let sessionId = req.sessionId;
  const handleLine = (line) => {
    const t = line.trim();
    if (!t) return;
    let obj;
    try {
      obj = JSON.parse(t);
    } catch {
      return;
    }
    const type = obj.type || "";
    const part = obj.part || {};
    if (obj.sessionID || part.sessionID) sessionId = obj.sessionID || part.sessionID;
    if (type === "text" && (part.text || obj.text)) {
      emittedText = true;
      send({ type: "text", text: part.text || obj.text, sessionId });
    } else if (type === "reasoning" && (part.text || obj.text)) {
      send({ type: "thinking", text: part.text || obj.text, sessionId });
    } else if (type === "error") {
      // Provider/CLI failures arrive as error events; report once and stop
      // the run instead of leaving the thread hanging in "running".
      if (!errored) {
        errored = true;
        const message =
          (obj.error && (obj.error.message || obj.error.type)) || "OpenCode run failed";
        send({ type: "error", error: String(message), sessionId });
        try {
          child.kill();
        } catch {}
      }
    } else if (/tool/.test(type)) {
      send({
        type: "tool",
        tool: part.tool || obj.tool || type,
        text: part.state?.title || obj.tool || "",
        output: part.state?.output || obj.output,
        sessionId,
      });
    } else if (/step/.test(type)) {
      send({ type: "step", text: type, tokens: part.tokens || obj.tokens, sessionId });
    }
  };
  child.stdout.on("data", (d) => {
    buf += d.toString();
    const lines = buf.split("\n");
    buf = lines.pop() || "";
    lines.forEach(handleLine);
  });
  let errBuf = "";
  child.stderr.on("data", (d) => {
    errBuf += d.toString();
  });
  child.on("error", (e) => {
    runs.delete(runId);
    send({ type: "error", error: `Failed to start opencode: ${e.message}` });
  });
  child.on("close", (code) => {
    runs.delete(runId);
    if (buf.trim() && !errored) handleLine(buf);
    if (errored) return;
    if (code !== 0 && !emittedText) {
      send({ type: "error", error: (errBuf.trim().split("\n").slice(-3).join(" ") || `opencode exited ${code}`) });
    } else {
      send({ type: "done", sessionId });
    }
  });
  return { runId };
});
// ---------- Host / git info for the T3 details panel ----------
ipcMain.handle("host:info", () => {
  const os = require("os");
  let username = "";
  try {
    username = os.userInfo().username || "";
  } catch {}
  return { hostname: os.hostname(), username };
});
ipcMain.handle("host:openPath", (_e, p) => {
  const target = String(p || "");
  if (target) shell.openPath(target).catch(() => undefined);
  return true;
});
ipcMain.handle("git:diffstat", (_e, cwd) => {
  const dir = String(cwd || process.cwd());
  return new Promise((resolve) => {
    execFile("git", ["-C", dir, "diff", "--shortstat", "HEAD"], { timeout: 15000, windowsHide: true }, (err, stdout) => {
      if (err) return resolve({ available: false, insertions: 0, deletions: 0 });
      const ins = stdout.match(/(\d+) insertion/);
      const del = stdout.match(/(\d+) deletion/);
      resolve({
        available: true,
        insertions: ins ? Number(ins[1]) : 0,
        deletions: del ? Number(del[1]) : 0,
      });
    });
  });
});
ipcMain.handle("opencode:abort", (_e, runId) => {
  const child = runs.get(runId);
  if (!child) return false;
  try {
    child.kill();
    return true;
  } catch {
    return false;
  }
});

// ---------- Embedded browser (WebContentsView, from hive.ai desktop) ----------
let mainWindow = null;
let browserView = null;
let inspectEnabled = false;

function browserState() {
  if (!browserView) return { url: "", title: "", canGoBack: false, canGoForward: false, inspectEnabled };
  const wc = browserView.webContents;
  return {
    url: wc.getURL(),
    title: wc.getTitle(),
    canGoBack: wc.canGoBack(),
    canGoForward: wc.canGoForward(),
    inspectEnabled,
  };
}
function sendBrowserState() {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("browser:state", browserState());
}
function ensureBrowserView() {
  if (browserView || !mainWindow) return browserView;
  browserView = new WebContentsView({
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  mainWindow.contentView.addChildView(browserView);
  browserView.setVisible(false);
  browserView.webContents.setWindowOpenHandler(({ url }) => {
    browserView.webContents.loadURL(url);
    return { action: "deny" };
  });
  for (const ev of ["did-navigate", "did-navigate-in-page", "page-title-updated", "did-finish-load"]) {
    browserView.webContents.on(ev, sendBrowserState);
  }
  return browserView;
}

ipcMain.handle("browser:show", (_e, bounds) => {
  const view = ensureBrowserView();
  if (!view) return false;
  view.setVisible(true);
  view.setBounds({
    x: Math.round(bounds.x || 0),
    y: Math.round(bounds.y || 0),
    width: Math.max(10, Math.round(bounds.width || 0)),
    height: Math.max(10, Math.round(bounds.height || 0)),
  });
  if (!view.webContents.getURL()) view.webContents.loadURL("https://example.com");
  return true;
});
ipcMain.handle("browser:hide", () => {
  if (browserView) browserView.setVisible(false);
  return true;
});
ipcMain.handle("browser:navigate", async (_e, url) => {
  const view = ensureBrowserView();
  if (!view) return null;
  view.setVisible(true);
  let target = String(url || "").trim();
  if (!/^https?:\/\//i.test(target)) target = "https://" + target;
  try {
    await view.webContents.loadURL(target);
  } catch {
    /* state events report final URL */
  }
  return browserState();
});
ipcMain.handle("browser:back", () => {
  if (browserView?.webContents.canGoBack()) browserView.webContents.goBack();
  return browserState();
});
ipcMain.handle("browser:forward", () => {
  if (browserView?.webContents.canGoForward()) browserView.webContents.goForward();
  return browserState();
});
ipcMain.handle("browser:reload", () => {
  browserView?.webContents.reload();
  return browserState();
});

// Element inspector ported from hive.ai-prev desktop/main.js
async function toggleInspect() {
  const view = ensureBrowserView();
  if (!view) return inspectEnabled;
  inspectEnabled = !inspectEnabled;
  if (inspectEnabled) {
    await view.webContents
      .executeJavaScript(`
      (() => {
        if (window.__hdInspector) return;
        const box = document.createElement('div');
        box.style.cssText='position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #22c55e;background:rgba(34,197,94,.12);display:none';
        document.documentElement.appendChild(box);
        const label = document.createElement('div');
        label.style.cssText='position:fixed;z-index:2147483647;pointer-events:none;font:12px monospace;background:#111;color:#fff;padding:2px 6px;border:1px solid #22c55e;display:none;max-width:60vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
        document.documentElement.appendChild(label);
        const selFor = (el) => { if (!el || el===document.body) return 'body'; if (el.id) return '#'+CSS.escape(el.id); let s=el.tagName.toLowerCase(); if (el.classList.length) s += '.'+[...el.classList].slice(0,2).map(c=>CSS.escape(c)).join('.'); return s; };
        const over = (e) => { const el=e.target; if(!el||el===box||el===label) return; const r=el.getBoundingClientRect(); box.style.display='block'; box.style.left=r.left+'px'; box.style.top=r.top+'px'; box.style.width=r.width+'px'; box.style.height=r.height+'px'; label.style.display='block'; label.style.left=r.left+'px'; label.style.top=Math.max(0,r.top-24)+'px'; label.textContent=selFor(el); };
        const click = (e) => { e.preventDefault(); e.stopPropagation(); const el=e.target; const r=el.getBoundingClientRect(); window.__hdPicked = { selector: selFor(el), tag: el.tagName.toLowerCase(), text: (el.innerText||'').slice(0,300), outerHTML: (el.outerHTML||'').slice(0,1200), box:{x:r.x,y:r.y,width:r.width,height:r.height} }; label.textContent='Picked: '+selFor(el); };
        window.__hdInspector = { box, label, over, click };
        document.addEventListener('mouseover', over, true);
        document.addEventListener('click', click, true);
      })();
    `)
      .catch(() => undefined);
  } else {
    await view.webContents
      .executeJavaScript(`(() => { const i=window.__hdInspector; if(!i) return; document.removeEventListener('mouseover', i.over, true); document.removeEventListener('click', i.click, true); i.box.remove(); i.label.remove(); delete window.__hdInspector; })();`)
      .catch(() => undefined);
  }
  sendBrowserState();
  return inspectEnabled;
}
ipcMain.handle("browser:toggleInspect", async () => {
  await toggleInspect();
  return browserState();
});
ipcMain.handle("browser:getPicked", async () => {
  if (!browserView) return null;
  try {
    return await browserView.webContents.executeJavaScript("window.__hdPicked || null");
  } catch {
    return null;
  }
});

// ---------- Window ----------
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    title: "Hivedeck",
    backgroundColor: "#ffffff",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
  const isDev = !app.isPackaged;
  if (isDev) {
    mainWindow.loadURL(DEV_URL);
    mainWindow.webContents.openDevTools({ mode: "detach" });
  } else {
    const candidates = [
      path.join(__dirname, "..", "dist", "index.html"),
      path.join(__dirname, "..", ".output", "public", "index.html"),
    ];
    const file = candidates.find((f) => fs.existsSync(f));
    if (file) mainWindow.loadFile(file);
    else mainWindow.loadURL(DEV_URL);
  }
  mainWindow.on("closed", () => {
    mainWindow = null;
    browserView = null;
  });
}

app.whenReady().then(createWindow);
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
