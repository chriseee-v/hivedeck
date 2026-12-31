const { app, BrowserWindow, WebContentsView, ipcMain, session, shell } = require("electron");
const { spawn, execFile, execFileSync } = require("child_process");
const path = require("path");
const fs = require("fs");

const isWin = process.platform === "win32";

// Single instance: a second launch (e.g. via npm script while the app is
// already open) must not spawn a duplicate window/daemon competing with
// the first — focus the existing window instead.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}
const DEV_URL = process.env.HIVEDCK_DEV_URL || "http://localhost:8080";
// Origin the renderer actually runs on. Dev: the Vite URL. Built mode
// (HIVEDCK_BUILT=1 or packaged): the local production server below, which
// deliberately reuses http://localhost:8080 so localStorage (threads,
// projects) carries over from dev. Daemon allowlists read this.
let effectiveOrigin = DEV_URL;
try {
  effectiveOrigin = new URL(DEV_URL).origin;
} catch {}
const BUILT_MODE = process.env.HIVEDCK_BUILT === "1" || app.isPackaged;

// ---------- OpenCode CLI (the only model provider) ----------
function opencodeCmd() {
  return isWin ? "opencode.cmd" : "opencode";
}
// Kill a child AND its whole tree. On Windows, child.kill() only ends the
// direct child — when opencode is spawned via shell through opencode.cmd,
// that child is a cmd.exe wrapper and the real opencode.exe (its child)
// survives as an orphan (~145 MB each; this leaked 23 serves on this
// machine). taskkill /T walks the tree.
function killTree(child) {
  if (!child) return;
  if (isWin && child.pid != null) {
    try {
      execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { timeout: 8000, windowsHide: true });
      return;
    } catch {}
  }
  try {
    child.kill();
  } catch {}
}

// Resolve the real opencode.exe (npm global install) so we can spawn it
// directly without a shell/cmd wrapper. Direct spawn + killTree makes the
// serve process reliably reapable. Falls back to the .cmd shim + shell.
let cachedOpencodeExe;
function resolveOpencodeExe() {
  if (cachedOpencodeExe !== undefined) return cachedOpencodeExe;
  cachedOpencodeExe = null;
  if (isWin && process.env.APPDATA) {
    const candidate = path.join(process.env.APPDATA, "npm", "node_modules", "@opencode", "cli", "bin", "opencode.exe");
    try {
      if (fs.existsSync(candidate)) cachedOpencodeExe = candidate;
    } catch {}
  }
  return cachedOpencodeExe;
}

function spawnOpencode(args, opts = {}) {
  // stdin must be ignored: with an open pipe stdin, `opencode run` waits
  // for EOF before emitting anything (the prompt travels via argv instead).
  const env = opts.env ? { ...opts.env } : { ...process.env };
  if (!opts.env) delete env.ELECTRON_RUN_AS_NODE;
  const stdio = ["ignore", "pipe", "pipe"];
  // .cmd shims on Windows need a shell; args are quoted for cmd.exe.
  if (isWin) {
    const exe = resolveOpencodeExe();
    if (exe) {
      return spawn(exe, args, { cwd: opts.cwd || process.cwd(), windowsHide: true, stdio, env });
    }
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

// Reap leaked `opencode serve` processes from previous crashed/hard-killed
// instances: each serve is ~145 MB and orphans accumulate across restarts
// when Electron main is force-killed (before-quit never runs). A serve
// whose parent process no longer exists is unreachable by any live app
// (T3's own serves have a live parent), so killing it is safe.
function sweepOrphanOpencodeServes() {
  if (!isWin) return;
  execFile(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      "Get-CimInstance Win32_Process -Filter \"Name='opencode.exe'\" | Select-Object ProcessId,ParentProcessId | ConvertTo-Json -Compress",
    ],
    { timeout: 15000 },
    (err, stdout) => {
      if (err || !stdout) return;
      let rows;
      try {
        rows = JSON.parse(stdout);
      } catch {
        return;
      }
      if (!Array.isArray(rows)) rows = [rows];
      for (const row of rows) {
        const pid = Number(row.ProcessId);
        const ppid = Number(row.ParentProcessId);
        if (!pid || pid === ocServe?.child?.pid) continue;
        let parentAlive = true;
        try {
          process.kill(ppid, 0);
        } catch (e) {
          parentAlive = e?.code !== "ESRCH";
        }
        if (!parentAlive) {
          try {
            process.kill(pid, "SIGKILL");
            console.log(`[hd] reaped orphan opencode serve pid=${pid}`);
          } catch {}
        }
      }
    },
  );
}

// ---------- OpenCode serve (preferred run path) ----------
// Long-lived `opencode serve` gives us the HTTP/SSE API the CLI run mode
// lacks: interactive question (form) prompts, permission replies, and
// structured streaming. Falls back to CLI spawn when unavailable.
const crypto = require("crypto");
const net = require("net");
let ocServe = null; // { base, password, child, ready: Promise<boolean> }
const serveRuns = new Map(); // runId -> { sessionId, win }
const sessionRuns = new Map(); // sessionID -> runId (includes subagent children)
const serveToolNames = new Map(); // tool call id -> tool name
const reasoningSeen = new Set(); // `${sessionID}:${assistantMessageID}:${ordinal}` streamed via delta

function serveAuth(password) {
  return "Basic " + Buffer.from(`opencode:${password}`).toString("base64");
}

async function serveRequest(method, pathStr, body, directory) {
  if (!ocServe) throw new Error("opencode serve unavailable");
  const headers = { Authorization: serveAuth(ocServe.password) };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (directory) headers["x-opencode-directory"] = directory;
  const res = await fetch(ocServe.base + pathStr, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { ok: res.ok, status: res.status, json, text };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

let serveStarting = null;
async function ensureServe() {
  if (ocServe) {
    if (await ocServe.ready) return ocServe;
    ocServe = null;
  }
  // Assign the in-flight promise synchronously: concurrent callers (a run
  // plus a model-catalog fetch) previously both passed the ocServe check,
  // spawned two serves, and leaked the first (unreachable) one.
  if (!serveStarting) {
    serveStarting = ensureServeInner().finally(() => {
      serveStarting = null;
    });
  }
  return serveStarting;
}

async function ensureServeInner() {
  const password = crypto.randomBytes(24).toString("base64url");
  let port;
  try {
    port = await freePort();
  } catch {
    return null;
  }
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.OPENCODE_SERVER_PASSWORD; // 1.x var; v2 reads OPENCODE_PASSWORD
  env.OPENCODE_PASSWORD = password;
  let child;
  try {
    child = spawnOpencode(["serve", "--port", String(port), "--hostname", "127.0.0.1"], { env });
  } catch {
    return null;
  }
  // Drain serve stdout/stderr: an undrained pipe stalls the serve once its
  // buffer fills with logs. Clear the singleton if the serve dies
  // mid-session so the next run respawns it instead of silently falling
  // back to spawning a fresh CLI process per message.
  child.stdout?.on("data", () => {});
  child.stderr?.on("data", () => {});
  child.on("exit", () => {
    if (ocServe?.child === child) ocServe = null;
  });
  const base = `http://127.0.0.1:${port}`;
  const ready = (async () => {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(base + "/api/global/health", {
          headers: { Authorization: serveAuth(password) },
        });
        if (res.ok) {
          connectServeEvents(base, password);
          return true;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 400));
    }
    killTree(child);
    return false;
  })();
  ocServe = { base, password, child, ready };
  return (await ready) ? ocServe : null;
}

function connectServeEvents(base, password) {
  let delay = 1000;
  const attempt = async () => {
    try {
      const res = await fetch(base + "/api/event", {
        headers: { Authorization: serveAuth(password), Accept: "text/event-stream" },
      });
      if (!res.ok || !res.body) throw new Error(`event stream ${res.status}`);
      delay = 1000;
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        if (buf.length > 1_000_000) buf = ""; // frame never terminated; resync
        let idx;
        while ((idx = buf.indexOf("\n\n")) >= 0) {
          const frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const data = frame
            .split("\n")
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).trimStart())
            .join("\n");
          if (!data) continue;
          try {
            routeServeEvent(JSON.parse(data));
          } catch {}
        }
      }
    } catch {}
    // Stream ended or errored: reconnect with backoff while this serve is
    // still the live one (a dropped SSE otherwise loses terminal events
    // and leaves runs hanging forever).
    if (ocServe && ocServe.base === base) {
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(delay * 2, 15000);
      if (ocServe && ocServe.base === base) void attempt();
    }
  };
  void attempt();
}

function routeServeEvent(evt) {
  const type = evt.type || "";
  const props = evt.properties || evt.data || {};
  const sessionId = props.sessionID || props.sessionId || props.form?.sessionID || undefined;
  // Subagent sessions: learn parentage from session.created so their events
  // route to the parent run (renderer then files them under the child thread).
  if (type === "session.created") {
    const sess = props.session || props;
    const childId = sess && sess.id;
    const parentId = sess && sess.parentID;
    if (childId && parentId && sessionRuns.has(parentId)) {
      sessionRuns.set(childId, sessionRuns.get(parentId));
    }
    return;
  }
  let runId = sessionId ? sessionRuns.get(sessionId) : undefined;
  if (!runId && sessionRuns.size === 1) runId = [...sessionRuns.values()][0];
  if (!runId) return;
  const entry = serveRuns.get(runId);
  const win = entry && entry.win;
  const send = (payload) => {
    if (win && !win.isDestroyed()) win.webContents.send("opencode:event", { runId, ...payload });
  };
  const finishRun = () => {
    serveRuns.delete(runId);
    for (const [sid, rid] of [...sessionRuns.entries()]) {
      if (rid === runId) sessionRuns.delete(sid);
    }
  };

  if (type === "session.text.delta" && typeof props.delta === "string") {
    send({ type: "text", text: props.delta, sessionId });
  } else if (type === "session.reasoning.delta" && typeof props.delta === "string") {
    reasoningSeen.add(`${sessionId}:${props.assistantMessageID}:${props.ordinal ?? 0}`);
    send({ type: "thinking", text: props.delta, sessionId });
  } else if (type === "session.reasoning.ended" && typeof props.text === "string" && props.text) {
    const key = `${sessionId}:${props.assistantMessageID}:${props.ordinal ?? 0}`;
    if (!reasoningSeen.has(key)) send({ type: "thinking", text: props.text, sessionId });
    reasoningSeen.delete(key);
  } else if (type === "session.tool.input.started" && props.id) {
    if (props.name) serveToolNames.set(props.id, props.name);
    send({ type: "tool", tool: props.name || "tool", toolCallId: props.id, sessionId });
  } else if (type === "session.tool.called" && props.id) {
    const name = serveToolNames.get(props.id) || props.name || "tool";
    send({ type: "tool", tool: name, toolCallId: props.id, sessionId });
  } else if (type === "session.tool.success" || type === "session.tool.failed") {
    const name = serveToolNames.get(props.id) || props.name || "tool";
    const output = Array.isArray(props.content)
      ? props.content.map((c) => (typeof c?.text === "string" ? c.text : "")).join("")
      : typeof props.error === "string"
        ? props.error
        : undefined;
    send({
      type: "tool",
      tool: name,
      toolCallId: props.id,
      ...(output ? { output } : {}),
      sessionId,
    });
    if (props.id) serveToolNames.delete(props.id);
  } else if (type === "session.step.ended") {
    send({
      type: "step",
      text: "step_finish",
      tokens: props.tokens
        ? { input: props.tokens.input, output: props.tokens.output, reasoning: props.tokens.reasoning }
        : undefined,
      sessionId,
    });
  } else if (type === "form.created" && props.form) {
    const form = props.form;
    send({
      type: "question",
      question: {
        id: form.id,
        sessionId: form.sessionID || sessionId,
        title: form.title || "",
        fields: (form.fields || []).map((f) => ({
          key: f.key,
          header: f.title || "",
          question: f.description || f.title || "",
          type: f.type || "string",
          options: (f.options || []).map((o) => ({
            label: o.label || o.value,
            description: o.description || undefined,
            value: o.value,
          })),
          custom: f.custom === true,
          required: f.required === true,
        })),
      },
      sessionId,
    });
  } else if (type === "form.replied" || type === "form.cancelled") {
    send({ type: "questionDone", questionId: props.id, sessionId });
  } else if (type === "permission.asked") {
    // Parity with `opencode run --auto`: approve once, never block the run.
    const requestId = props.id || props.requestID;
    if (sessionId && requestId) {
      serveRequest("POST", `/api/session/${sessionId}/permission/${requestId}/reply`, {
        decision: "once",
      }).catch(() => undefined);
    }
  } else if (type === "session.execution.succeeded") {
    send({ type: "done", sessionId });
    finishRun();
  } else if (type === "session.execution.failed" || type === "session.error") {
    const message =
      (props.error && (props.error.message || props.error.data?.message)) || "OpenCode run failed";
    send({ type: "error", error: String(message), sessionId });
    finishRun();
  }
}

async function startServeRun(req, send, runId, win) {
  if (!(await ensureServe())) return false;
  const directory = req.cwd ? String(req.cwd) : process.cwd();
  let sessionId = req.sessionId ? String(req.sessionId) : undefined;
  if (!sessionId) {
    const created = await serveRequest(
      "POST",
      "/api/session",
      { title: req.title ? String(req.title) : "Hivedeck thread" },
      directory,
    );
    sessionId = created.json?.data?.id || created.json?.id;
    if (!sessionId) return false;
  }
  sessionRuns.set(sessionId, runId);
  serveRuns.set(runId, { sessionId, win });
  const body = { text: String(req.prompt || "") };
  if (req.model) {
    const modelStr = String(req.model);
    const slash = modelStr.indexOf("/");
    if (slash > 0) {
      body.model = { providerID: modelStr.slice(0, slash), modelID: modelStr.slice(slash + 1) };
    }
  }
  if (Array.isArray(req.files) && req.files.length) {
    body.files = req.files.filter(Boolean).map((f) => ({ uri: String(f) }));
  }
  try {
    const resp = await serveRequest("POST", `/api/session/${sessionId}/prompt`, body, directory);
    if (!resp.ok) {
      send({
        type: "error",
        error: `OpenCode serve prompt failed (${resp.status}): ${resp.json?.message || resp.text.slice(0, 200)}`,
        sessionId,
      });
      serveRuns.delete(runId);
      sessionRuns.delete(sessionId);
    }
  } catch (e) {
    send({ type: "error", error: String(e && e.message ? e.message : e), sessionId });
    serveRuns.delete(runId);
    sessionRuns.delete(sessionId);
  }
  return true;
}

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

// Rich model catalog for Nerve's gateway models API shape: ids from the
// CLI list (authoritative availability), enriched with display name,
// provider name, and reasoning effort levels from the serve /api/config
// providers document.
let modelCatalogCache = null; // { at, entries }
function prettifyModelId(id) {
  return id
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}
ipcMain.handle("opencode:modelCatalog", async () => {
  const now = Date.now();
  if (modelCatalogCache && now - modelCatalogCache.at < 60000) return modelCatalogCache.entries;
  const ids = (await execOpencode(["models"], 30000))
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const byRef = new Map();
  const byBare = new Map();
  try {
    if (await ensureServe()) {
      const resp = await serveRequest("GET", "/api/config");
      const docs = Array.isArray(resp.json) ? resp.json : [resp.json];
      for (const doc of docs) {
        const providers = (doc && doc.info && doc.info.providers) || {};
        for (const [pid, p] of Object.entries(providers)) {
          for (const [mid, m] of Object.entries((p && p.models) || {})) {
            const reasoning = m && m.capabilities && m.capabilities.reasoning;
            const efforts =
              reasoning && reasoning.supported && Array.isArray(reasoning.effort)
                ? reasoning.effort.map(String)
                : [];
            const entry = {
              name: m && typeof m.name === "string" ? m.name : undefined,
              providerName: p && typeof p.name === "string" ? p.name : undefined,
              efforts,
            };
            byRef.set(`${pid}/${mid}`, entry);
            if (!byBare.has(mid)) byBare.set(mid, entry);
          }
        }
      }
    }
  } catch {}
  const entries = ids.map((id) => {
    const slash = id.indexOf("/");
    const provider = slash > 0 ? id.slice(0, slash) : "";
    const bare = slash > 0 ? id.slice(slash + 1) : id;
    const info = byRef.get(id) || byBare.get(bare);
    const efforts = (info && info.efforts) || [];
    const levels = efforts.length ? ["off", ...efforts] : [];
    return {
      id,
      label: prettifyModelId(bare),
      ...(info && info.name ? { name: info.name } : {}),
      provider,
      ...(info && info.providerName ? { providerName: info.providerName } : {}),
      runtime: { id: "opencode", label: "OpenCode" },
      ...(levels.length
        ? {
            thinkingLevels: levels.map((l) => ({ id: l, label: l })),
            thinkingOptions: levels,
            thinkingDefault: efforts.includes("medium")
              ? "medium"
              : efforts[Math.floor(efforts.length / 2)],
          }
        : {}),
      reasoning: efforts.length > 0,
    };
  });
  modelCatalogCache = { at: now, entries };
  return entries;
});
ipcMain.handle("opencode:sessions", async () => {
  const out = await execOpencode(["session", "list"], 30000);
  return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 100);
});
ipcMain.handle("opencode:run", async (event, req) => {
  const runId = typeof req.runId === "string" && req.runId ? req.runId : `run-${Date.now()}`;
  const win = BrowserWindow.fromWebContents(event.sender);
  const send = (payload) => {
    if (win && !win.isDestroyed()) win.webContents.send("opencode:event", { runId, ...payload });
  };
  // Preferred path: long-lived serve API (interactive questions work).
  // Falls back to CLI spawn below when serve cannot start.
  try {
    if (await startServeRun(req, send, runId, win)) return { runId };
  } catch {}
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
        killTree(child);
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
ipcMain.handle("opencode:abort", async (_e, runId) => {
  const sr = serveRuns.get(runId);
  if (sr) {
    try {
      await serveRequest("POST", `/api/session/${sr.sessionId}/abort`, {});
    } catch {}
    serveRuns.delete(runId);
    sessionRuns.delete(sr.sessionId);
    return true;
  }
  const child = runs.get(runId);
  if (!child) return false;
  killTree(child);
  return true;
});
ipcMain.handle("opencode:questionReply", async (_e, req) => {
  try {
    const resp = await serveRequest(
      "POST",
      `/api/session/${req.sessionId}/form/${req.formId}/reply`,
      { answer: req.answer || {} },
    );
    return { ok: resp.ok, status: resp.status };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
});
ipcMain.handle("opencode:questionReject", async (_e, req) => {
  try {
    const resp = await serveRequest(
      "DELETE",
      `/api/session/${req.sessionId}/form/${req.formId}`,
    );
    return { ok: resp.ok, status: resp.status };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
});
// ---------- Open Design daemon (exact upstream backend) ----------
// Spawned from the vendored Open Design workspace (apps/daemon dist, built
// via `pnpm --filter @open-design/daemon... run build` in
// src/vendor/open-design). Reuses an already-running daemon on 7456.
let odDaemonChild = null;
let odDaemonEnsuring = null;
let odWatchdogStarted = false;
function startOdDaemonWatchdog() {
  if (odWatchdogStarted) return;
  odWatchdogStarted = true;
  // The daemon can die mid-session (crash/OOM while indexing); respawn it
  // instead of leaving the Design tab permanently offline.
  setInterval(async () => {
    try {
      const r = await fetch("http://127.0.0.1:7456/api/health");
      if (!r.ok) throw new Error("unhealthy");
    } catch {
      console.warn("[od] daemon unhealthy or unreachable - respawning (see logs/od-daemon.log)");
      if (odDaemonChild) {
        killTree(odDaemonChild);
        odDaemonChild = null;
      }
      void ensureOdDaemon();
    }
  }, 30000);
}
function ensureOdDaemon() {
  if (!odDaemonEnsuring) {
    odDaemonEnsuring = ensureOdDaemonInner().finally(() => {
      odDaemonEnsuring = null;
    });
  }
  return odDaemonEnsuring;
}
async function ensureOdDaemonInner() {
  const base = "http://127.0.0.1:7456";
  try {
    const r = await fetch(base + "/api/health");
    if (r.ok) {
      startOdDaemonWatchdog();
      return true;
    }
  } catch {}
  // Packaged: daemon ships in extraResources (resources/open-design) in
  // workspace-root layout, which is what its PROJECT_ROOT-relative data
  // dir fallbacks expect (../../ from apps/daemon/dist).
  const packagedOdRoot = app.isPackaged ? path.join(process.resourcesPath, "open-design") : null;
  const daemonDir = packagedOdRoot
    ? path.join(packagedOdRoot, "apps", "daemon")
    : path.join(__dirname, "..", "src", "vendor", "open-design", "apps", "daemon");
  const cliPath = path.join(daemonDir, "dist", "cli.js");
  if (!fs.existsSync(cliPath)) {
    console.warn(
      "[od] daemon dist missing — build it once: corepack pnpm install --filter @open-design/daemon... && corepack pnpm --filter @open-design/daemon... run build (in src/vendor/open-design)",
    );
    return false;
  }
  const env = { ...process.env };
  // System Node, not Electron-as-node: Electron's bundled Node 20 cannot
  // load some ESM deps of the daemon (pptxgenjs), system Node can.
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.OPENCODE_SERVER_PASSWORD;
  env.OD_PORT = "7456";
  // Prepend the opencode shim (translates the daemon's --dir/--variant
  // run flags that opencode v2.7.0 rejects) so daemon agent runs work
  // against the installed CLI without modifying upstream daemon code.
  try {
    let shimDir = path.join(__dirname, "od-bin");
    if (app.isPackaged) {
      // cmd.exe cannot execute .cmd shims from inside app.asar — copy the
      // shim to userData first (reading from asar works fine).
      const dest = path.join(app.getPath("userData"), "od-bin");
      fs.mkdirSync(dest, { recursive: true });
      for (const f of fs.readdirSync(shimDir)) {
        fs.copyFileSync(path.join(shimDir, f), path.join(dest, f));
      }
      shimDir = dest;
    }
    env.PATH = shimDir + path.delimiter + (env.PATH || "");
  } catch {}
  // The daemon rejects browser POSTs from non-allowlisted origins; the
  // app origin is the dev URL or the built-mode server (upstream sets its
  // web port similarly).
  try {
    const originUrl = new URL(effectiveOrigin);
    env.OD_ALLOWED_ORIGINS = originUrl.origin;
    // Some daemon routes validate the Host header against allowed ports
    // (daemon port + this); without it, proxied browser writes (delete!)
    // 403 as cross-origin. Upstream sets this to its web dev port.
    env.OD_WEB_PORT = originUrl.port || "8080";
  } catch {}
  try {
    env.OD_DATA_DIR = path.join(app.getPath("userData"), "open-design");
    fs.mkdirSync(env.OD_DATA_DIR, { recursive: true });
  } catch {}
  try {
    // Capture daemon output to userData/logs/od-daemon.log (rotated at
    // 5 MB). This used to be stdio:"ignore", so a daemon crash/boot
    // failure left no trace whatsoever — undebuggable empty Design tabs.
    let logStream = null;
    const logChunk = (tag, chunk) => {
      if (!logStream) return;
      const ts = new Date().toISOString();
      const text = String(chunk).replace(/\r?\n$/, "");
      for (const line of text.split(/\r?\n/)) {
        logStream.write(`[${ts}] ${tag} ${line}\n`);
      }
    };
    try {
      const logDir = path.join(app.getPath("userData"), "logs");
      fs.mkdirSync(logDir, { recursive: true });
      const logPath = path.join(logDir, "od-daemon.log");
      try {
        if (fs.existsSync(logPath) && fs.statSync(logPath).size > 5 * 1024 * 1024) {
          fs.renameSync(logPath, logPath + ".1");
        }
      } catch {}
      logStream = fs.createWriteStream(logPath, { flags: "a" });
      logStream.write(`\n===== od daemon spawn ${new Date().toISOString()} =====\n`);
    } catch {}
    // Packaged builds bundle a real Node (resources/open-design/bin) so the
    // daemon does not depend on a system Node being installed.
    const bundledNode = packagedOdRoot ? path.join(packagedOdRoot, "bin", isWin ? "node.exe" : "node") : null;
    const nodeBin = bundledNode && fs.existsSync(bundledNode) ? bundledNode : "node";
    odDaemonChild = spawn(nodeBin, [cliPath, "--no-open"], {
      env,
      cwd: daemonDir,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const child = odDaemonChild;
    logChunk("od", `spawned pid=${child.pid}`);
    child.stdout?.on("data", (d) => logChunk("od-out", d));
    child.stderr?.on("data", (d) => logChunk("od-err", d));
    child.on("error", (err) =>
      logChunk("od-err", `spawn error: ${err && err.message ? err.message : err}`),
    );
    child.on("exit", (code, signal) => {
      logChunk("od", `daemon exited code=${code} signal=${signal}`);
      try {
        logStream?.end();
      } catch {}
      if (odDaemonChild === child) odDaemonChild = null;
    });
  } catch {
    return false;
  }
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(base + "/api/health");
      if (r.ok) {
      startOdDaemonWatchdog();
      return true;
    }
    } catch {}
    await new Promise((r) => setTimeout(r, 600));
  }
  return false;
}
// ---------- Nerve server (exact upstream backend) ----------
// Spawned from the vendored server build (src/vendor/nerve/server-dist,
// built via `npm run build:server` there). Its HTTP routes (files, notes,
// kanban, crons, attention, memories, skills, …) are served for real;
// the gateway RPC layer stays our OpenCode shim (no OpenClaw gateway).
let nerveServerChild = null;
async function ensureNerveServer() {
  const base = "http://127.0.0.1:39217";
  const healthy = async () => {
    for (const p of ["/api/version", "/health", "/api/health"]) {
      try {
        const r = await fetch(base + p);
        if (r.ok) return true;
      } catch {}
    }
    return false;
  };
  if (await healthy()) return true;
  const nerveDir = app.isPackaged
    ? path.join(process.resourcesPath, "nerve")
    : path.join(__dirname, "..", "src", "vendor", "nerve");
  const entry = path.join(nerveDir, "server-dist", "index.js");
  if (!fs.existsSync(entry)) {
    console.warn(
      "[nerve] server-dist missing — build it once: npm install && npm run build:server (in src/vendor/nerve)",
    );
    return false;
  }
  const env = { ...process.env };
  env.ELECTRON_RUN_AS_NODE = "1";
  delete env.OPENCODE_SERVER_PASSWORD;
  env.PORT = "39217";
  env.HOST = "127.0.0.1";
  env.NERVE_AUTH = "false";
  try {
    const baseDir = path.join(app.getPath("userData"), "nerve");
    fs.mkdirSync(path.join(baseDir, "memory"), { recursive: true });
    fs.mkdirSync(path.join(baseDir, "sessions"), { recursive: true });
    env.MEMORY_PATH = path.join(baseDir, "MEMORY.md");
    env.MEMORY_DIR = path.join(baseDir, "memory");
    env.SESSIONS_DIR = path.join(baseDir, "sessions");
    env.FILE_BROWSER_ROOT = app.isPackaged ? process.resourcesPath : path.join(__dirname, "..");
  } catch {}
  try {
    nerveServerChild = spawn(process.execPath, [entry], {
      env,
      cwd: nerveDir,
      windowsHide: true,
      stdio: "ignore",
    });
    nerveServerChild.on("error", () => {});
  } catch {
    return false;
  }
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (await healthy()) return true;
    await new Promise((r) => setTimeout(r, 600));
  }
  return false;
}
// Nerve server starts lazily on first Agents/Activity visit instead of at
// launch (saves its ~74 MB baseline for Chat/Today-only sessions).
ipcMain.handle("nerve:ensure", () => ensureNerveServer());
app.on("before-quit", () => {
  killTree(ocServe?.child);
  killTree(odDaemonChild);
  killTree(nerveServerChild);
});

// ---------- Embedded browser (WebContentsView, from hive.ai desktop) ----------
let mainWindow = null;
let browserView = null;
let browserHideTimer = null;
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
  if (browserHideTimer) {
    clearTimeout(browserHideTimer);
    browserHideTimer = null;
  }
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
  if (browserView) {
    browserView.setVisible(false);
    // Belt and braces: a native view that ignores visibility (or is
    // re-shown by a stale bounds sync) must not paint over other tabs.
    browserView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    // A hidden view still holds a full renderer (~250 MB). Destroy it
    // after a grace period so quick tab flips stay cheap but a long-unused
    // browser costs nothing; re-showing recreates it (page state is lost).
    if (browserHideTimer) clearTimeout(browserHideTimer);
    browserHideTimer = setTimeout(() => {
      browserHideTimer = null;
      if (browserView && !browserView.webContents.isDestroyed()) {
        try {
          browserView.webContents.close();
        } catch {}
        try {
          mainWindow?.contentView.removeChildView(browserView);
        } catch {}
        browserView = null;
        inspectEnabled = false;
        sendBrowserState();
      }
    }, 45000);
    browserHideTimer?.unref?.();
  }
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

// Prime Movie Agent: scrape title cards from the rendered Prime Video
// search page in the embedded browser. Prime is a client-rendered SPA
// that lazy-loads cards on scroll, so nudge the scroll, then read every
// anchor that links to a title detail page.
ipcMain.handle("browser:extractPrime", async () => {
  const view = ensureBrowserView();
  if (!view) return null;
  const wc = view.webContents;
  try {
    await wc.executeJavaScript(
      "window.scrollBy(0, Math.floor(window.innerHeight * 0.9))",
    ).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 700));
    await wc.executeJavaScript(
      "window.scrollBy(0, Math.floor(window.innerHeight * 0.9))",
    ).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 500));
    return await wc.executeJavaScript(`
      (() => {
        const clean = (s) => (s || '').replace(/\\s+/g, ' ').trim();
        const seen = new Set();
        const items = [];
        const anchors = Array.from(document.querySelectorAll('a[href]'));
        for (const a of anchors) {
          const href = a.href || '';
          if (!href) continue;
          if (!/\\/(detail|title|movie|dp)\\/|\\/gp\\/video\\/detail\\//i.test(href)) continue;
          if (/\\/(search|store|browse|club|signin|register|help)\\b/i.test(href)) continue;
          const img = a.querySelector('img');
          const card = a.closest('li') || a.closest('[data-testid]');
          const cardText = clean(
            (card && card.innerText) || a.innerText || a.getAttribute('aria-label') || '',
          );
          let title = clean((img && img.alt) || '');
          if (!title) title = clean(a.getAttribute('aria-label') || '');
          if (!title) {
            const alt = card ? card.querySelector('img[alt]') : null;
            title = clean((alt && alt.alt) || '') || cardText.split(/\\s{2,}|\\n/)[0] || '';
          }
          if (!title || title.length < 2) continue;
          const key = href.split('?')[0];
          if (seen.has(key)) continue;
          seen.add(key);
          items.push({
            title: title.slice(0, 160),
            url: href,
            image: (img && (img.currentSrc || img.src)) || '',
            snippet: cardText.slice(0, 300),
          });
          if (items.length >= 60) break;
        }
        return {
          url: location.href,
          title: document.title || '',
          items,
          text: clean((document.body && document.body.innerText) || '').slice(0, 4000),
        };
      })()
    `);
  } catch {
    return null;
  }
});

// ---------- Built (production) server ----------
// The production build is a Nitro cloudflare-module worker (.output/server)
// with static public assets — there is no index.html for loadFile, and
// `vite preview` cannot serve it (expects dist/server). This tiny loopback
// server is the wrangler-dev equivalent: /api|/artifacts|/frames proxy to
// the OD daemon (dev does the same via Vite), everything else goes to the
// worker with an ASSETS binding backed by .output/public. Prebuilt chunks
// mean zero dev-transform cost on tab switches.
const http = require("http");
const { pathToFileURL } = require("url");
let builtServer = null;
const BUILT_MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

function proxyToDaemon(req, res) {
  const headers = { ...req.headers, host: `127.0.0.1:${builtServer?.address()?.port || 8080}` };
  const proxyReq = http.request(
    { host: "127.0.0.1", port: 7456, path: req.url, method: req.method, headers },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
    },
  );
  proxyReq.on("error", () => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
    res.end("open-design daemon unavailable");
  });
  req.pipe(proxyReq);
}

async function startBuiltServer() {
  if (builtServer) return effectiveOrigin;
  const outDir = path.join(__dirname, "..", ".output");
  const entryPath = path.join(outDir, "server", "index.mjs");
  const publicDir = path.join(outDir, "public");
  if (!fs.existsSync(entryPath) || !fs.existsSync(publicDir)) return null;
  const mod = await import(pathToFileURL(entryPath).href);
  const worker = mod.default;
  if (!worker || typeof worker.fetch !== "function") return null;
  const publicRoot = path.resolve(publicDir);
  const env = {
    ASSETS: {
      fetch: async (request) => {
        const url = new URL(request.url);
        const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
        const filePath = path.resolve(publicRoot, rel);
        if (!filePath.startsWith(publicRoot + path.sep) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
          return new Response("not found", { status: 404 });
        }
        const ext = path.extname(filePath).toLowerCase();
        const headers = { "content-type": BUILT_MIME[ext] || "application/octet-stream" };
        if (url.pathname.startsWith("/assets/")) headers["cache-control"] = "public, max-age=31536000, immutable";
        return new Response(fs.readFileSync(filePath), { headers });
      },
    },
  };
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} };
  const server = http.createServer(async (req, res) => {
    try {
      const url = `http://localhost${req.url || "/"}`;
      const pathname = new URL(url).pathname;
      if (pathname === "/api" || pathname.startsWith("/api/") || pathname.startsWith("/artifacts/") || pathname.startsWith("/frames/")) {
        proxyToDaemon(req, res);
        return;
      }
      req.socket.setTimeout(0);
      let body;
      if (req.method && req.method !== "GET" && req.method !== "HEAD") {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        body = Buffer.concat(chunks);
      }
      const headers = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined) headers[k] = Array.isArray(v) ? v.join(", ") : v;
      }
      const webReq = new Request(url, { method: req.method || "GET", headers, body });
      const webRes = await worker.fetch(webReq, env, ctx);
      const outHeaders = {};
      webRes.headers.forEach((v, k) => {
        outHeaders[k] = v;
      });
      res.writeHead(webRes.status, outHeaders);
      if (webRes.body) {
        const reader = webRes.body.getReader();
        req.on("close", () => reader.cancel().catch(() => {}));
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(Buffer.from(value));
        }
      }
      res.end();
    } catch (e) {
      console.error("[hd] built server error:", e);
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" });
      res.end("built server error");
    }
  });
  builtServer = server;
  const preferredPort = Number(process.env.HIVEDCK_BUILT_PORT || 8080);
  await new Promise((resolve, reject) => {
    server.once("error", (e) => {
      if (e.code === "EADDRINUSE" && preferredPort !== 0) {
        server.listen(0, "127.0.0.1", resolve);
      } else {
        reject(e);
      }
    });
    server.listen(preferredPort, "127.0.0.1", resolve);
  });
  const port = server.address().port;
  effectiveOrigin = `http://localhost:${port}`;
  console.log(`[hd] built server at ${effectiveOrigin}`);
  return effectiveOrigin;
}

// ---------- Window ----------
function createWindow(builtUrl) {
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
  if (builtUrl) {
    mainWindow.loadURL(builtUrl);
    mainWindow.webContents.on("did-fail-load", (_e, errorCode, _desc, _url, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(builtUrl).catch(() => undefined);
        }
      }, 3000);
    });
  } else if (isDev) {
    // Dev only: never serve stale vendor CSS/JS from the HTTP cache after
    // vendored-tree refreshes (caused permanently unstyled Nerve views).
    void session.defaultSession.clearCache().catch(() => undefined);
    mainWindow.loadURL(DEV_URL);
    // If the dev server is down/restarting at launch, keep retrying instead
    // of leaving a permanent error page.
    mainWindow.webContents.on("did-fail-load", (_e, errorCode, _desc, _url, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(DEV_URL).catch(() => undefined);
        }
      }, 3000);
    });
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

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  sweepOrphanOpencodeServes();
  let builtUrl = null;
  if (BUILT_MODE) {
    try {
      builtUrl = await startBuiltServer();
    } catch (e) {
      console.warn("[hd] built server failed, falling back:", e?.message || e);
    }
  }
  createWindow(builtUrl);
  void ensureOdDaemon();
  // Nerve server is lazy: started by the renderer's "nerve:ensure" bridge
  // call on first Agents/Activity visit (see ipcMain.handle above).
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
