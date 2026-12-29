// @ts-nocheck
import { lazyPanel } from "@/vendor/t3code-app/apps/web/src/lib/lazyPanel";
import { FileSurfaceLoading } from "./fileSurfaceChrome";

const FontViewer = lazyPanel(() => import("./FontViewer"), <FileSurfaceLoading />);

export function FontFilePreview(props: {
  readonly src: string;
  readonly name: string;
  readonly onLoad?: () => void;
}) {
  return <FontViewer key={props.src} {...props} />;
}
