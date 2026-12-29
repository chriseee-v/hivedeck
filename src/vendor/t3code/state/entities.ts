// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: entity store hooks. The host constructs thread/project
// shells itself and passes them as props, so store reads are inert.

export function useProject(): null {
  return null;
}

export function useQuietThreadShell(): null {
  return null;
}

export function useQuietThreadShellSelector<T>(_selector: (shell: unknown) => T): T | null {
  return null;
}
