import { m } from "~/lib/i18n/m";
// plain functions, not components; "nice to have" is the default and stored as `null`
const levels = () => [
  { value: 0, label: m.priority_nice() },
  { value: 1, label: m.priority_really() },
  { value: 2, label: m.priority_dream() },
];

/** Shown only where the owner wants the wish more than usual. */
export function PriorityBadge({ priority }: { priority: number | null }) {
  if (!priority) return null;
  return <span class="badge badge-soft badge-primary my-1 h-auto">{levels()[priority].label}</span>;
}

/** The three choices of the wish form. */
export function PriorityField({ saved }: { saved?: number | null }) {
  const chosen = saved ?? 0;
  return (
    <fieldset class="min-w-0 sm:col-span-2">
      <legend class="text-neutral pb-1 text-sm">{m.priority_question()}</legend>
      <div class="join w-full">
        {/* `value` taken apart: with `level.value` in the props Qwik takes `level` for a signal and draws them again */}
        {levels().map(({ value, label }) => {
          // see EditDialog for `data-saved` and `data-default`; `saved` is undefined when adding.
          // No `checked` then: Qwik would set it again on the first redraw and undo the choice
          const checked = saved === undefined ? undefined : value === chosen;
          return (
            <input
              key={value}
              type="radio"
              name="priority"
              value={value}
              class="join-item btn not-checked:border-base-content/50 not-checked:bg-base-100 h-auto min-h-11 min-w-0 flex-1 px-1 py-1 leading-tight forced-colors:checked:border-4"
              aria-label={label}
              checked={checked}
              data-saved={checked ? value : undefined}
              data-default={saved === undefined && value === chosen ? "" : undefined}
            />
          );
        })}
      </div>
    </fieldset>
  );
}
