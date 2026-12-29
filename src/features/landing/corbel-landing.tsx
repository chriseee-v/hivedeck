import { useEffect, useState } from "react";
import CorbelDashboard, { type CorbelPalette } from "@/components/ui/corbel-sales-dashboard";

const settings = {
  storeName: "Hivedeck",
  ownerName: "You",
  palette: "mono",
};

/** Opens light (Corbel's default look), then follows the page's `dark` class only when it changes. */
function usePageDark() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const html = document.documentElement;
    let last = html.classList.contains("dark");
    const mo = new MutationObserver(() => {
      const now = html.classList.contains("dark");
      if (now !== last) {
        last = now;
        setDark(now);
      }
    });
    mo.observe(html, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  return dark;
}

const PALETTES: CorbelPalette[] = ["mono", "pastel", "ocean", "sage"];

export default function CorbelLanding(
  props: Partial<typeof settings> & { onNavigate?: (view: string) => void } = {},
) {
  const { onNavigate, ...rest } = props;
  const s = { ...settings, ...rest };
  const dark = usePageDark();
  const palette = PALETTES.find((p) => p === s.palette) ?? "mono";
  return (
    <div className="min-h-screen w-full [content-visibility:auto]">
      <CorbelDashboard
        storeName={s.storeName}
        ownerName={s.ownerName}
        palette={palette}
        theme={dark ? "dark" : "light"}
        onNavigate={onNavigate}
      />
    </div>
  );
}
