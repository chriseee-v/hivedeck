/**
 * Snapshot management — save/restore last-known-good state.
 * Preserves git ref, version, env hash, and a copy of .env.
 */
import { writeFileSync, renameSync, readFileSync, mkdirSync, copyFileSync, chmodSync, existsSync, unlinkSync, realpathSync, } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { checkoutRevision } from './installer.js';
const STATE_DIR = join(homedir(), '.nerve', 'updater');
const LAST_GOOD_PATH = join(STATE_DIR, 'last-good.json');
function pendingPath(cwd) {
    const key = createHash('sha256').update(realpathSync(cwd)).digest('hex');
    return join(STATE_DIR, `pending-${key}.json`);
}
/**
 * Create a snapshot of the current state before updating.
 * Saves git ref + version + env hash, and copies .env to a timestamped dir.
 */
export function createSnapshot(cwd, tag) {
    const ref = checkoutRevision(cwd);
    const destination = execFileSync('git', ['rev-parse', '--verify', `refs/tags/${tag}^{commit}`], { cwd, encoding: 'utf8', timeout: 30_000 }).trim();
    const pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf-8'));
    const version = pkg.version;
    const timestamp = Date.now();
    const snapshotDir = join(STATE_DIR, 'snapshots', String(timestamp));
    mkdirSync(snapshotDir, { recursive: true, mode: 0o700 });
    // Hash .env if it exists (never overwrite it — just back it up)
    let envHash = '';
    const envPath = join(cwd, '.env');
    if (existsSync(envPath)) {
        const envContent = readFileSync(envPath, 'utf-8');
        envHash = createHash('sha256').update(envContent).digest('hex');
        const backupPath = join(snapshotDir, '.env');
        copyFileSync(envPath, backupPath);
        chmodSync(backupPath, 0o600);
    }
    const snapshot = { ref, version, timestamp, envHash };
    // Finish writing before checkout, but leave the prior recovery point in place
    // until git has actually switched the working tree.
    const temp = join(snapshotDir, 'pending.json');
    writeFileSync(temp, JSON.stringify({ ...snapshot, destination }), { mode: 0o600, flush: true });
    renameSync(temp, pendingPath(cwd));
    return snapshot;
}
export function publishSnapshot(cwd) {
    renameSync(pendingPath(cwd), LAST_GOOD_PATH);
}
/** Under the updater lock, recover a checkout interrupted before publication. */
export function reconcileCheckout(cwd) {
    const pending = pendingPath(cwd);
    if (!existsSync(pending))
        return false;
    const { ref, destination } = JSON.parse(readFileSync(pending, 'utf8'));
    const head = checkoutRevision(cwd);
    if (head === ref) {
        unlinkSync(pending);
        return false;
    }
    if (head !== destination || !/^[0-9a-f]{40,64}$/.test(ref)) {
        throw new Error('The checkout changed outside the interrupted update. Review the pending recovery point in ' + pending);
    }
    publishSnapshot(cwd);
    return true;
}
/**
 * Load the last-good snapshot, or null if none exists.
 */
export function loadSnapshot() {
    if (!existsSync(LAST_GOOD_PATH))
        return null;
    try {
        return JSON.parse(readFileSync(LAST_GOOD_PATH, 'utf-8'));
    }
    catch {
        return null;
    }
}
