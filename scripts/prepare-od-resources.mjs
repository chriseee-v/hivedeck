// Stages the packaged-app runtime resources under packaging/:
//   packaging/open-design/  — OD daemon (pruned pnpm deploy, hoisted layout),
//                             bundled data dirs, and a bundled node.exe.
//                             Layout mirrors the upstream workspace root so
//                             the daemon's PROJECT_ROOT-relative fallbacks
//                             (../../ from apps/daemon/dist) resolve.
//   packaging/nerve/        — Nerve server-dist + production node_modules.
// electron-builder copies these to resources/ via extraResources.
// Re-running always redeploys from the vendored trees (idempotent).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const vendorOd = path.join(repoRoot, "src", "vendor", "open-design");
const vendorNerve = path.join(repoRoot, "src", "vendor", "nerve");
const stagingOd = path.join(repoRoot, "packaging", "open-design");
const stagingDaemon = path.join(stagingOd, "apps", "daemon");
const stagingNerve = path.join(repoRoot, "packaging", "nerve");
const isWin = process.platform === "win32";

function removeTree(p) {
  if (!fs.existsSync(p)) return;
  if (isWin) {
    // rmdir removes junctions as links without touching their targets.
    const r = spawnSync("cmd.exe", ["/d", "/s", "/c", `rmdir /s /q "${p}"`], { stdio: "inherit" });
    if (r.status === 0 && !fs.existsSync(p)) return;
  }
  fs.rmSync(p, { recursive: true, force: true });
}

function runShell(command, opts = {}) {
  const r = spawnSync(command, { stdio: "inherit", shell: true, ...opts });
  if (r.status !== 0) {
    console.error(`[prep] command failed (${r.status}): ${command}`);
    process.exit(r.status ?? 1);
  }
}

function copyTree(src, dest) {
  removeTree(dest);
  fs.cpSync(src, dest, { recursive: true });
}

function copyInto(srcRelative, destRelative) {
  const src = path.join(vendorOd, srcRelative);
  const dest = path.join(stagingOd, destRelative);
  if (!fs.existsSync(src)) {
    console.warn(`[prep] missing optional OD dir, skipping: ${srcRelative}`);
    return;
  }
  copyTree(src, dest);
}

// ---------- Open Design daemon (pruned deploy, hoisted = no junctions) ----------
removeTree(stagingDaemon);
fs.mkdirSync(path.dirname(stagingDaemon), { recursive: true });
runShell(
  `corepack pnpm --config.inject-workspace-packages=true --config.node-linker=hoisted --filter @open-design/daemon deploy --prod "${stagingDaemon}"`,
  { cwd: vendorOd },
);
if (!fs.existsSync(path.join(stagingDaemon, "dist", "cli.js"))) {
  console.error("[prep] daemon deploy did not produce dist/cli.js");
  process.exit(1);
}

// Bundled data dirs the daemon resolves from PROJECT_ROOT (workspace root).
for (const d of ["skills", "design-systems", "design-templates", "craft", "prompt-templates", "plugins", "templates"]) {
  copyInto(d, d);
}
copyInto(path.join("assets", "frames"), path.join("assets", "frames"));
copyInto(path.join("assets", "community-pets"), path.join("assets", "community-pets"));
copyInto(path.join("data", "plugin-previews"), path.join("data", "plugin-previews"));

// Bundled Node: the daemon needs a real Node 24 (Electron-as-node cannot
// load some deps). Copy the Node running this script; when the script
// itself runs under Electron-as-node, skip and packaged runs fall back to
// a PATH node.
const nodeSrc = process.env.HD_NODE_EXE || process.execPath;
if (/electron/i.test(path.basename(nodeSrc))) {
  console.warn(`[prep] running under ${nodeSrc}; skipping bundled node.exe copy`);
} else {
  const binDir = path.join(stagingOd, "bin");
  fs.mkdirSync(binDir, { recursive: true });
  fs.copyFileSync(nodeSrc, path.join(binDir, isWin ? "node.exe" : "node"));
  console.log(`[prep] bundled node ← ${nodeSrc}`);
}

// ---------- Nerve server (dist + production deps only) ----------
const nerveDist = path.join(vendorNerve, "server-dist");
if (!fs.existsSync(path.join(nerveDist, "index.js"))) {
  console.log("[prep] Nerve server-dist missing — building it (npm run build:server)");
  runShell("npm run build:server", { cwd: vendorNerve });
}
copyTree(nerveDist, path.join(stagingNerve, "server-dist"));
for (const f of ["package.json", "package-lock.json"]) {
  const src = path.join(vendorNerve, f);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(stagingNerve, f));
}
copyTree(path.join(vendorNerve, "node_modules"), path.join(stagingNerve, "node_modules"));
runShell("npm prune --omit=dev --ignore-scripts", { cwd: stagingNerve });

console.log("[prep] staged packaging/open-design and packaging/nerve");
