import { formatDay } from "~/lib/format-day";
import { m } from "~/lib/i18n/m";

/** The day a list is for. A plain function, not a component. */
export function EventDate({ date }: { date: string | null }) {
  if (!date) return null;
  return (
    <p class="text-sm font-medium">
      <time dateTime={date}>{formatDay(date)}</time>
    </p>
  );
}

/** The date input shared by creating and editing a list. */
export function EventDateField({ saved }: { saved?: string | null }) {
  return (
    <label class="input w-full sm:col-span-2">
      <span class="label">{m.field_date()}</span>
      <input
        type="date"
        name="eventDate"
        min="1900-01-01"
        max="2199-12-31"
        // see EditDialog for `data-saved`
        {...(saved === undefined ? {} : { value: saved ?? "", "data-saved": saved ?? "" })}
      />
    </label>
  );
}
