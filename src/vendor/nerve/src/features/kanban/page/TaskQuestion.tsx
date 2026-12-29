// @ts-nocheck
import { useRef } from 'react';
import { QuestionForm, QuestionPlace, QuestionTimeLeft, WaitingArrows } from '@/vendor/nerve/src/features/questions/QuestionControls';
import type { QuestionPrompt } from '@/vendor/nerve/src/features/questions/questionModel';
import { useQuestionsContext } from '@/vendor/nerve/src/features/questions/QuestionsContext';
import { useQuestionControl } from '@/vendor/nerve/src/features/questions/useQuestionControl';
import { useChanges } from '@/vendor/nerve/src/features/workspace/panel';
import { useLeave } from '@/vendor/nerve/src/hooks/useLeave';

interface TaskQuestionProps {
  prompts: QuestionPrompt[];
  /** Its button is the blue one. */
  main: boolean;
  /** It was answered while the focus was in it. */
  onLeave: () => void;
}

/** The question a task's agent waits with, on the task's page. Everything about answering is in features/questions. */
export function TaskQuestion({ prompts, main, onLeave }: TaskQuestionProps) {
  const root = useRef<HTMLDivElement>(null);
  useLeave(root, onLeave);
  const questions = useQuestionsContext();
  const held = Boolean(useChanges()['aria-disabled']);
  const control = useQuestionControl(prompts, { disabled: held || questions?.canResolve === false });
  if (!control) return null;
  const { question, prompt, requests } = control;
  return (
    <div ref={root}>
      <QuestionForm control={control} stacked main={main}>
        <div className="task-question">
          <p className="task-asked"><QuestionPlace control={control} />{question.question}</p>
          <QuestionTimeLeft control={control} />
          <WaitingArrows {...requests} what="question" />
          {prompt.message && <p className="type-small">{prompt.message}</p>}
        </div>
      </QuestionForm>
    </div>
  );
}
