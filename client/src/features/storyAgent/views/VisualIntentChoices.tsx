import { questionAtEnd, skipVisualIntent } from "@shared/visualIntentQuestions";
import { useUiText } from "@/features/uiLanguage/UiLanguage";

export function VisualIntentChoices({ reply, disabled, onAnswer }: {
  reply: string; disabled: boolean; onAnswer: (answer: string) => void;
}) {
  const ui = useUiText();
  const question = questionAtEnd(reply);
  if (!question) return null;
  return <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={question.text}>
    {[...question.choices.map(choice => choice.label), skipVisualIntent].map(label =>
      <button key={label} type="button" disabled={disabled} onClick={() => onAnswer(label)}
        className="rounded-md border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50">
        {ui(label)}
      </button>)}
  </div>;
}
