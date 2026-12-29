// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: branded id types for the vendored T3 Code components.
// Upstream these are Effect Schema brands; the host treats ids as strings.

const mk = (s: string) => s;

export const EnvironmentId = { make: mk };
export const ProjectId = { make: mk };
export const ThreadId = { make: mk };
export const MessageId = { make: mk };
export const RunId = { make: mk };
export const PlanId = { make: mk };
export const ScheduledTaskId = { make: mk };

export type EnvironmentId = string;
export type ProjectId = string;
export type ThreadId = string;
export type MessageId = string;
export type RunId = string;
export type PlanId = string;
export type ScheduledTaskId = string;

export function trimAsciiWhitespace(value: string): string {
  return value.replace(/^[ \t\n\r\f\v]+/, "").replace(/[ \t\n\r\f\v]+$/, "");
}
