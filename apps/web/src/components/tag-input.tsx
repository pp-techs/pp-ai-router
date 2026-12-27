import { XIcon } from "lucide-react";
import { useId, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { Field, FieldDescription } from "@pp-techs/bb-ui/components/field";
import { Label } from "@pp-techs/bb-ui/components/label";
import { addTags, isSuggestionPick, pasteInto, splitTags } from "@/lib/tags";

/**
 * A list of short strings edited as chips: type and press Enter or comma to add one, paste a
 * list to add several, Backspace on an empty box to take the last one back, or click a chip's × to
 * drop it. Free text always works; `suggestions` only feed the browser's native `<datalist>`.
 *
 * It renders its own label (instead of using `FormField`) because a `<label>` around several
 * controls would forward clicks to the first chip's remove button.
 */
export function TagInput({
  label,
  hint,
  value,
  onChange,
  placeholder,
  suggestions,
}: {
  label: string;
  hint?: string;
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  suggestions?: readonly string[];
}) {
  const id = useId();
  const listId = `${id}-suggestions`;
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState("");

  function commit(tags: string[]) {
    const next = addTags(value, tags);
    if (next !== value) onChange(next);
    setDraft("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      // Enter must not submit the surrounding form while a tag is being typed.
      if (draft.trim() !== "" || event.key === ",") event.preventDefault();
      commit(splitTags(draft));
    } else if (event.key === "Backspace" && draft === "" && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  }

  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData("text");
    if (!/[\s,]/.test(text.trim())) return;
    event.preventDefault();
    const { selectionStart, selectionEnd } = event.currentTarget;
    const start = selectionStart ?? draft.length;
    commit(splitTags(pasteInto(draft, text, start, selectionEnd ?? start)));
  }

  return (
    <Field>
      <Label htmlFor={id}>{label}</Label>
      <div
        className="flex min-h-8 w-full cursor-text flex-wrap items-center gap-1 rounded-2xl border border-transparent bg-input/50 px-1.5 py-1 text-sm transition-[color,box-shadow] duration-200 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30"
        onClick={() => input.current?.focus()}
      >
        {[...new Set(value)].map((tag) => (
          <span
            key={tag}
            className="flex h-5.25 max-w-full items-center gap-1 rounded-2xl bg-input pr-0.5 pl-2 font-mono text-xs font-medium text-foreground dark:bg-input/60"
          >
            <span className="truncate">{tag}</span>
            <button
              type="button"
              aria-label={`Remove ${tag}`}
              className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              onClick={(event) => {
                event.stopPropagation();
                onChange(value.filter((t) => t !== tag));
                input.current?.focus();
              }}
            >
              <XIcon className="size-3" />
            </button>
          </span>
        ))}
        <input
          ref={input}
          id={id}
          list={suggestions && suggestions.length > 0 ? listId : undefined}
          autoComplete="off"
          className="h-5.5 min-w-24 flex-1 bg-transparent px-1 font-mono text-sm outline-none placeholder:font-sans placeholder:text-muted-foreground"
          placeholder={value.length === 0 ? placeholder : undefined}
          value={draft}
          onChange={(e) => {
            const text = e.target.value;
            const { inputType } = e.nativeEvent as InputEvent;
            if (isSuggestionPick(text, inputType, suggestions)) commit([text]);
            else setDraft(text);
          }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onBlur={() => draft.trim() !== "" && commit(splitTags(draft))}
        />
      </div>
      {suggestions && suggestions.length > 0 && (
        <datalist id={listId}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  );
}
