// @ts-nocheck
import { lazyPanel } from "@/vendor/t3code-app/apps/web/src/lib/lazyPanel";
import { FileSurfaceLoading } from "./fileSurfaceChrome";

export const LargeTextPreview = lazyPanel(
  () => import("./LargeTextViewer"),
  <FileSurfaceLoading />,
);
