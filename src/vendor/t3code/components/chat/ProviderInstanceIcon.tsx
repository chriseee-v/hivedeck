// @ts-nocheck
// @ts-nocheck
// @ts-nocheck
// Boundary shim: provider instance icon as initials avatar. Upstream's
// real icon pulls the settings/ACP-registry subtree; the host has one
// provider (OpenCode), so initials are the faithful presentation here.

export interface ProviderInstanceIconProps {
  driverKind?: string;
  displayName?: string;
  accentColor?: string;
  acpRegistryAgentId?: string;
  acpRegistryIconUrl?: string;
  showBadge?: boolean;
  size?: "default" | "compact";
  className?: string;
  iconClassName?: string;
  [key: string]: unknown;
}

export function ProviderInstanceIcon(props: ProviderInstanceIconProps) {
  const label = (props.displayName ?? "OC").slice(0, 2).toUpperCase();
  const sizeCls = props.size === "compact" ? "size-3.5 text-[8px]" : "size-5 text-[10px]";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-primary/15 font-semibold text-primary ${sizeCls} ${props.className ?? ""}`}
    >
      <span className={props.iconClassName}>{label}</span>
    </span>
  );
}
