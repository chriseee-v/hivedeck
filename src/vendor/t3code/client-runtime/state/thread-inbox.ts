// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: launching-thread marker is identity in the host, where
// every thread is a real OpenCode session from creation.

export function asLaunchingThread<T>(thread: T): T {
  return thread;
}
