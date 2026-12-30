import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const isWin = process.platform === "win32";
const entry = path.join(process.cwd(), ".output", "server", "index.mjs");

if (!fs.existsSync(entry)) {
  console.log("No production build found — running npm run build…");
  const r = spawnSync(isWin ? "npm.cmd" : "npm", ["run", "build"], {
    stdio: "inherit",
    shell: isWin,
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

// Spawn the Electron binary directly (npx electron.cmd shims can run
// main.cjs under plain Node). HIVEDCK_BUILT=1 makes main serve .output via
// its built-in production server instead of the Vite dev server — this is
// the fast path: prebuilt chunks, no dev transforms on tab switches.
const electronExe = path.join(
  process.cwd(),
  "node_modules",
  "electron",
  "dist",
  isWin ? "electron.exe" : "electron",
);
const env = { ...process.env, HIVEDCK_BUILT: "1" };
delete env.ELECTRON_RUN_AS_NODE;
delete env.HIVEDCK_DEV_URL;
const child = spawn(electronExe, ["."], { stdio: "inherit", env });
child.on("exit", (code) => process.exit(code ?? 0));
