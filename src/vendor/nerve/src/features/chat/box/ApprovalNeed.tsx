// @ts-nocheck
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AgentKey } from '@/vendor/nerve/src/components/ui/AgentKey';
import { Button } from '@/vendor/nerve/src/components/ui/button';
import { Lamp } from '@/vendor/nerve/src/components/ui/Lamp';
import { TimeLeft } from '@/vendor/nerve/src/components/ui/TimeLeft';
import { CommandOk, PluginOk } from '@/vendor/nerve/src/features/approvals/ApprovalControls';
import { endWords, type WaitingApproval } from '@/vendor/nerve/src/features/approvals/chatApprovals';
import type { CommandControl } from '@/vendor/nerve/src/features/approvals/useCommandOk';
import { pluginStands, usePluginReview, usePluginReviewKey } from '@/vendor/nerve/src/features/approvals/usePluginReview';
import type { ApprovalDecision, EndedApproval } from '@/vendor/nerve/src/features/attention/execApprovals';
import type { NativeApproval } from '@/vendor/nerve/src/features/attention/nativeApproval';
import { WaitingArrows } from '@/vendor/nerve/src/features/questions/QuestionControls';
import { UNDO_MS } from '@/vendor/nerve/src/lib/motion';
import { BoxRow } from './BoxRow';
import { NeedFrame, type BoxAgent } from './NeedFrame';
import { useLeave } from '@/vendor/nerve/src/hooks/useLeave';

interface Place {
  at: number;
  count: number;
  show: (at: number) => void;
}

/** One request and its buttons. The focus goes on to the field when it is answered from here. */
function Request({ onLeave, children }: { onLeave: () => void; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useLeave(root, onLeave);
  return <div ref={root}>{children}</div>;
}

interface ApprovalNeedProps {
  agent: BoxAgent;
  waiting: WaitingApproval;
  /** Decides on the command, when it is one. */
  command: CommandControl | null;
  onDecide: (decision: ApprovalDecision) => void;
  disabled: boolean;
  place: Place;
  reloadPlugins: () => void;
  onLeave: () => void;
}

/** A command or a plugin that waits for an OK, at the top of the box. */
export function ApprovalNeed({ agent, waiting, command, onDecide, disabled, place, reloadPlugins, onLeave }: ApprovalNeedProps) {
  if (waiting.kind === 'plugin') return <PluginNeed plugin={waiting.plugin} place={place} reload={reloadPlugins} onLeave={onLeave} />;
  const title = `${agent.name} wants to run a command`;
  return (
    <NeedFrame
      state="operator"
      title={title}
      aria-label={title}
      data-stands={`command ${waiting.id}`}
      // Escape from here stops nothing: the agent waits for an answer
      data-owns-escape=""
      aside={<><TimeLeft until={waiting.command.expiresAt} /><WaitingArrows {...place} what="command" /></>}
    >
      <Request key={waiting.id} onLeave={onLeave}>
        <CommandOk approval={waiting.command} busy={command?.busy} disabled={disabled} error={command?.error} onDecide={onDecide} />
      </Request>
    </NeedFrame>
  );
}

interface PluginNeedProps {
  plugin: NativeApproval;
  place: Place;
  reload: () => void;
  onLeave: () => void;
}

function PluginNeed({ plugin, ...props }: PluginNeedProps) {
  return <PluginFrame key={usePluginReviewKey(plugin)} plugin={plugin} {...props} />;
}

function PluginFrame({ plugin, place, reload, onLeave }: PluginNeedProps) {
  const control = usePluginReview(plugin, reload);
  if (!control.visible) return null;
  return (
    <NeedFrame
      state="operator"
      title={plugin.title}
      aria-label={plugin.title}
      data-stands={pluginStands(plugin, control)}
      data-owns-escape=""
      aside={<><TimeLeft until={plugin.expires} /><WaitingArrows {...place} what="request" /></>}
    >
      <Request onLeave={onLeave}><PluginOk plugin={plugin} control={control} /></Request>
    </NeedFrame>
  );
}

/** The OK as one line, while the question behind it was brought to the front. */
export function FoldedApproval({ agent, waiting, onOpen }: { agent: BoxAgent; waiting: WaitingApproval; onOpen: () => void }) {
  return (
    <BoxRow
      size={44}
      label="Waits for your OK"
      mark={<AgentKey name={agent.name} letters={agent.letters} agentId={agent.id} state="operator" size={22} decorative />}
      actions={<Button size="small" onClick={onOpen}>Decide</Button>}
    >
      <span className="truncate text-heading">{waiting.kind === 'command' ? `${agent.name} wants to run a command` : waiting.plugin.title}</span>
    </BoxRow>
  );
}

/** Says for a few seconds what became of a command that somebody else answered, or that ran out. */
export function EndedCommand({ ended }: { ended: EndedApproval }) {
  const [shown, setShown] = useState(() => Date.now() - ended.at < UNDO_MS);
  useEffect(() => {
    const timer = setTimeout(() => setShown(false), Math.max(0, ended.at + UNDO_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [ended.at]);
  if (!shown) return null;
  return <BoxRow size={44} role="status" mark={<Lamp state="off" />}>{endWords(ended)}</BoxRow>;
}
