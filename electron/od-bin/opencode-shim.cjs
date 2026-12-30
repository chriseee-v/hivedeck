// Shim for the Open Design daemon's opencode invocations.
// The daemon (exact upstream) spawns `opencode run --format json --auto
// --dir <projectDir> ...`, but opencode v2.7.0's `run` has no --dir flag
// (it uses the process cwd as the project directory). This shim translates:
//   --dir <path>     -> spawn cwd
//   --variant <name> -> dropped (unsupported by run in v2.7.0)
// Everything else passes through untouched.
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const shimDir = __dirname;
const args = process.argv.slice(2);
let cwd = process.cwd();

if (args[0] === "run") {
  for (let i = args.length - 1; i > 0; i--) {
    if (args[i] === "--dir" && i + 1 < args.length) {
      cwd = args[i + 1];
      args.splice(i, 2);
    } else if (args[i] === "--variant" && i + 1 < args.length) {
      args.splice(i, 2);
    }
  }
}

function findRealOpencode() {
  const dirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    if (path.resolve(dir).toLowerCase() === path.resolve(shimDir).toLowerCase()) continue;
    for (const name of ["opencode.cmd", "opencode.exe", "opencode"]) {
      const p = path.join(dir, name);
      try {
        if (fs.existsSync(p)) return p;
      } catch {}
    }
  }
  return "opencode.cmd";
}

const realBin = findRealOpencode();
const quote = (a) => (/[\s"]/.test(String(a)) ? `"${String(a).replace(/"/g, '\\"')}"` : String(a));
const commandLine = [quote(realBin), ...args.map(quote)].join(" ");
const child = spawn(commandLine, {
  cwd,
  shell: true,
  windowsHide: true,
  stdio: "inherit",
  env: process.env,
});
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(sig, () => {
    try {
      child.kill(sig);
    } catch {}
  });
}
child.on("error", (e) => {
  console.error(`opencode-shim: failed to start real opencode: ${e.message}`);
  process.exit(127);
});
child.on("close", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 1);
  }
});
