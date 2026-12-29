import { useMemo } from "react";
import { ProviderModelPicker } from "@/vendor/t3code-app/apps/web/src/components/chat/ProviderModelPicker";
import { I18nProvider } from "@/vendor/t3code-app/apps/web/src/i18n/I18nProvider";
import { AppAtomRegistryProvider } from "@/vendor/t3code-app/apps/web/src/rpc/atomRegistry";
import { deriveProviderInstanceEntries } from "@/vendor/t3code-app/apps/web/src/providerInstances";
import { defaultInstanceIdForDriver } from "@/vendor/t3code-app/packages/contracts/src/providerInstance";
import type { ServerProvider } from "@/vendor/t3code-app/packages/contracts/src/server";

// The picker's atom graph otherwise initializes T3's platform connection
// source, which polls `/.well-known/t3/environment` for a primary server
// that does not exist in this scoped mount. A disabled-local-environment
// bridge makes that layer return no registrations (its intended off state).
if (typeof window !== "undefined") {
  const w = window as unknown as Record<string, unknown>;
  if (!w["desktopBridge"]) {
    w["desktopBridge"] = {
      getLocalEnvironmentEnabled: () => false,
      getLocalEnvironmentBootstraps: () => [],
      getLocalEnvironmentBearerToken: async () => "",
      getAppBranding: () => null,
      getClientPlatform: () => "win32",
      getSystemLocale: () => window.navigator.language || "en-US",
      getPreferredSystemLanguages: () =>
        window.navigator.languages?.length ? [...window.navigator.languages] : ["en-US"],
      getWindowZoomFactor: () => 1,
      getWindowFullscreenState: () => false,
    };
  }
}

/**
 * Exact upstream T3 `ProviderModelPicker`, fed with the local OpenCode
 * CLI's models as its single provider instance. Props-only surface: the
 * picker itself is byte-identical upstream code; only the instance data
 * (from `opencode models`) is ours.
 */
export default function T3ModelPicker({
  models,
  model,
  onChange,
  disabled,
}: {
  models: string[];
  model: string;
  onChange: (model: string) => void;
  disabled?: boolean;
}) {
  const instanceId = defaultInstanceIdForDriver("opencode" as never);
  const { entries, optionsByInstance } = useMemo(() => {
    const providerModels = models.map((id, i) => {
      const slash = id.indexOf("/");
      return {
        slug: id,
        name: slash >= 0 ? id.slice(slash + 1) : id,
        subProvider: slash >= 0 ? id.slice(0, slash) : undefined,
        isCustom: false,
        isDefault: i === 0,
        capabilities: null,
      };
    });
    const snapshot = {
      instanceId,
      driver: "opencode",
      displayName: "OpenCode",
      enabled: true,
      installed: true,
      version: null,
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: new Date().toISOString(),
      models: providerModels,
      slashCommands: [],
      skills: [],
    } as unknown as ServerProvider;
    return {
      entries: deriveProviderInstanceEntries([snapshot]),
      optionsByInstance: new Map([[instanceId, providerModels]]),
    };
  }, [instanceId, models]);

  return (
    <I18nProvider>
      <AppAtomRegistryProvider>
        <ProviderModelPicker
          environmentId={null}
          activeInstanceId={instanceId}
          model={model}
          lockedProvider={null}
          instanceEntries={entries}
          modelOptionsByInstance={optionsByInstance}
          onInstanceModelChange={(_instanceId, next) => onChange(next)}
          disabled={disabled ?? false}
        />
      </AppAtomRegistryProvider>
    </I18nProvider>
  );
}
