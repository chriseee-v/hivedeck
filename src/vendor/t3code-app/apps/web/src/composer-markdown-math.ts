// @ts-nocheck
import { installMarkdownMathRanges } from "@/vendor/t3code-app/packages/client-runtime/src/composer-editor/markdown-math";

import { markdownMathRanges } from "@/vendor/t3code-app/apps/web/src/markdown/wordsHast";

installMarkdownMathRanges(markdownMathRanges);
