// @ts-nocheck
// @ts-nocheck
// Boundary shim for the vendored Nerve tree.
// Upstream QuestionsContext surfaces OpenClaw ask_user prompts over the
// gateway. OpenCode has no equivalent channel yet, so questions are absent
// (the upstream hooks are null-safe when no provider supplies prompts).

export function useQuestionsContext() {
  return null;
}

export function useAskedQuestions() {
  return null;
}

export function QuestionsProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
