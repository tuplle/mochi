// plain functions, not components; "nice to have" is the default and stored as `null`
const LEVELS = [
  { value: 0, label: "Nice to have" },
  { value: 1, label: "Really want it" },
  { value: 2, label: "Dream wish" },
];

/** Shown only where the owner wants the wish more than usual. */
export function PriorityBadge({ priority }: { priority: number | null }) {
  if (!priority) return null;
  return <span class="badge badge-soft badge-primary badge-sm">{LEVELS[priority].label}</span>;
}

/** The three choices of the wish form. */
export function PriorityField({ saved }: { saved?: number | null }) {
  const chosen = saved ?? 0;
  return (
    <fieldset class="min-w-0 sm:col-span-2">
      <legend class="pb-1 text-sm opacity-70">How much do you want it?</legend>
      <div class="join w-full">
        {LEVELS.map((level) => (
          <input
            key={level.value}
            type="radio"
            name="priority"
            value={level.value}
            class="join-item btn btn-sm h-auto min-h-8 min-w-0 flex-1 px-1 py-1 leading-tight forced-colors:checked:border-4"
            aria-label={level.label}
            checked={level.value === chosen}
            // see EditDialog for `data-saved`; `saved` is undefined when adding
            data-saved={saved !== undefined && level.value === chosen ? level.value : undefined}
            data-default={saved === undefined && level.value === chosen ? "" : undefined}
          />
        ))}
      </div>
    </fieldset>
  );
}
