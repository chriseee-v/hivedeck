// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: pure thread-shell derivations vendored from upstream
// @/vendor/t3code/client-runtime/state/models (provider stack, working timers,
// connection status). Store atoms from that module are shimmed in
// vendor/t3code/state instead; these functions are byte-identical logic.

import { msg, mSource } from "gt-react";

const THREAD_PROVIDER_STACK_LIMIT = 3;

export function resolveThreadProviderStack(thread) {
  const current = thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId;
  const previous = thread.providerInstanceHistory.filter((instanceId) => instanceId !== current);
  return [...previous.slice(-(THREAD_PROVIDER_STACK_LIMIT - 1)), current];
}

export function threadRunStatusIsActive(status) {
  return (
    status === "preparing" ||
    status === "queued" ||
    status === "starting" ||
    status === "running" ||
    status === "waiting"
  );
}

export function threadRuntimeIsActive(runtime) {
  return runtime !== null && runtime !== undefined && threadRunStatusIsActive(runtime.status);
}

export function backgroundWorkHoldsCompletion(tasks) {
  return Array.isArray(tasks) && tasks.length > 0;
}

export function threadFollowsConnection(thread) {
  return (
    threadRuntimeIsActive(thread.runtime) ||
    (thread.runtime?.status === "idle" &&
      backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks ?? []))
  );
}

export function resolveThreadConnectionStatus(thread) {
  if (!threadFollowsConnection(thread)) return null;
  switch (thread.connectionPhase) {
    case "connecting":
      return "connecting";
    case "reconnecting":
      return "reconnecting";
    case "available":
    case "offline":
    case "error":
    case "unsupported":
      return "offline";
    default:
      return null;
  }
}

export function resolveThreadWorkingStartedAt(input) {
  const valid = (value) =>
    value != null && Number.isFinite(Date.parse(value)) ? value : null;
  if (input.runtime?.activityStartedAt !== undefined) return valid(input.runtime.activityStartedAt);
  const run = input.latestRun;
  if (run?.completedAt === null && run.runId === input.runtime?.activeRunId) {
    return valid(run.startedAt) ?? valid(run.requestedAt);
  }
  return null;
}

export function workingDurationShownMs(elapsedMs) {
  const seconds = Number.isFinite(elapsedMs) ? Math.max(0, Math.floor(elapsedMs / 1000)) : 0;
  return (seconds < 60 ? seconds : seconds - (seconds % 60)) * 1000;
}

export function formatWorkingDurationLabel(elapsedMs, resolve = mSource) {
  const seconds = Number.isFinite(elapsedMs) ? Math.max(0, Math.floor(elapsedMs / 1000)) : 0;
  if (seconds < 60) return resolve(msg`${{ count: seconds }}s`);
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return resolve(msg`${{ count: minutes }}m`);
  return resolve(msg`${{ hours: Math.floor(minutes / 60) }}h ${{ minutes: minutes % 60 }}m`);
}

export function threadRuntimeCanArchive(runtime) {
  if (runtime?.status === "queued") return runtime.activeRunId === null;
  return (
    runtime?.status !== "preparing" &&
    runtime?.status !== "starting" &&
    runtime?.status !== "running"
  );
}
