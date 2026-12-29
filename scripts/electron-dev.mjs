import { spawn } from "node:child_process";
import http from "node:http";

const DEV_URL = process.env.HIVEDCK_DEV_URL || "http://localhost:8080";
const isWin = process.platform === "win32";
const npm = isWin ? "npm.cmd" : "npm";

const vite = spawn(npm, ["run", "dev"], { stdio: "inherit", shell: isWin });
let electron = null;

function probe() {
  return new Promise((resolve) => {
    const req = http.get(DEV_URL, (res) => {
      res.resume();
      resolve(true);
    });
    req.on("error", () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    if (await probe()) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

const stop = () => {
  try {
    electron?.kill();
  } catch {}
  try {
    vite.kill();
  } catch {}
};
process.on("SIGINT", () => {
  stop();
  process.exit(0);
});
process.on("SIGTERM", () => {
  stop();
  process.exit(0);
});

const up = await waitForServer();
if (!up) {
  console.error(`Dev server did not answer at ${DEV_URL} — is Vite running?`);
  stop();
  process.exit(1);
}
console.log(`Dev server up at ${DEV_URL} — starting Electron…`);
// Spawn the Electron binary directly (npx.cmd/electron.cmd shims can end up
// running main.cjs under plain Node, where `require("electron")` is a path
// string and ipcMain is undefined).
import path from "node:path";
const electronExe = isWin
  ? path.join(process.cwd(), "node_modules", "electron", "dist", "electron.exe")
  : path.join(process.cwd(), "node_modules", "electron", "dist", "electron");
const env = { ...process.env, HIVEDCK_DEV_URL: DEV_URL };
delete env.ELECTRON_RUN_AS_NODE;
electron = spawn(electronExe, ["."], {
  stdio: "inherit",
  shell: false,
  env,
});
electron.on("exit", (code) => {
  stop();
  process.exit(code ?? 0);
});
