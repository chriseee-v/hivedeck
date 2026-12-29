// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: timestamp format type for vendored T3 components.

export type TimestampFormat = "locale" | "12-hour" | "24-hour";

export type SnoozePresetDay =
  | "today"
  | "tomorrow"
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";

export type SnoozePresetSetting =
  | { kind: "after"; minutes: number }
  | { kind: "at"; day: SnoozePresetDay; time: string };

export const DEFAULT_SNOOZE_PRESETS: ReadonlyArray<SnoozePresetSetting> = [
  { kind: "after", minutes: 60 },
  { kind: "after", minutes: 180 },
  { kind: "at", day: "today", time: "18:00" },
  { kind: "at", day: "tomorrow", time: "09:00" },
  { kind: "at", day: "monday", time: "09:00" },
];

export const INDEFINITE_SNOOZE_UNTIL = "9999-12-31T23:59:59.000Z";
