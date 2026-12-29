// @ts-nocheck
// @ts-nocheck
// Boundary shim for the vendored Open Design tree.
// Upstream ../i18n resolves through a 19-locale provider with a module
// singleton English fallback. This shim serves the exact upstream English
// dictionary (vendored en.ts) with the same {var} interpolation, minus the
// locale switcher this host does not have.
import { en } from './en';

type Vars = Record<string, string | number>;

function interpolate(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_m, k: string) =>
    k in vars ? String(vars[k]) : `{${k}}`,
  );
}

export function useT(): (key: string, vars?: Vars) => string {
  return (key: string, vars?: Vars) => interpolate(en[key] ?? key, vars);
}

export function useI18n() {
  const t = (key: string, vars?: Vars) => interpolate(en[key] ?? key, vars);
  return { locale: 'en' as const, t, setLocale: () => {} };
}

export const I18nProvider = ({ children }: { children: React.ReactNode }) => children;
