// @ts-nocheck
import { serviceTierSpeed } from "@/vendor/t3code-app/packages/client-runtime/src/model-traits";
import type { ProviderOptionDescriptor } from "@/vendor/t3code-app/packages/contracts/src/model";
import type { ProviderDriverKind } from "@/vendor/t3code-app/packages/contracts/src/providerInstance";
import { getProviderOptionCurrentValue } from "@/vendor/t3code-app/packages/shared/src/model";
import { mSource, msg, T } from "gt-react";
import { ZapIcon } from "lucide-react";
import type { MessageResolver } from "@/vendor/t3code-app/apps/web/src/i18n/messages";
import { UltrafastIcon } from "../Icons";
import { cn } from "@/vendor/t3code-app/apps/web/src/lib/utils";
import { ComposerControlIcon, type ComposerControlSize } from "./ComposerControl";

export function getTraitsSpeedDisplay(
  descriptor: ProviderOptionDescriptor,
  resolve: MessageResolver = mSource,
): { label: string; speedIcon: "fast" | "ultrafast" | null } | null {
  if (descriptor.id === "fastMode" && descriptor.type === "boolean") {
    return {
      label:
        descriptor.currentValue === true
          ? resolve(msg({ context: "model speed" })`Fast`)
          : resolve(msg({ context: "model speed" })`Normal`),
      speedIcon: descriptor.currentValue === true ? "fast" : null,
    };
  }
  if (descriptor.id !== "serviceTier" || descriptor.type !== "select") {
    return null;
  }
  const currentValue = getProviderOptionCurrentValue(descriptor);
  const choice = descriptor.options.find(({ id }) => id === currentValue);
  const speed = serviceTierSpeed(choice);
  if (speed || (currentValue === "default" && descriptor.options.some(serviceTierSpeed))) {
    return {
      label: choice?.label ?? resolve(msg({ context: "model speed" })`Normal`),
      speedIcon: speed,
    };
  }
  return null;
}

export function TraitsSpeedIcon({
  provider,
  speedIcon,
  size = "sm",
}: {
  provider: ProviderDriverKind;
  speedIcon: "fast" | "ultrafast";
  size?: ComposerControlSize;
}) {
  return (
    <>
      <ComposerControlIcon
        icon={speedIcon === "ultrafast" ? UltrafastIcon : ZapIcon}
        size={size}
        className={cn(
          "fill-current opacity-80",
          size === "xs"
            ? "text-current"
            : provider === "claudeAgent"
              ? "text-[#d97757]"
              : "text-foreground",
        )}
      />
      <span className="sr-only">
        {speedIcon === "ultrafast" ? <T>Ultrafast mode on</T> : <T>Fast mode on</T>}
      </span>
    </>
  );
}
