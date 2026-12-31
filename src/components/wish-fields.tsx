import { sync$ } from "@qwik.dev/core";
import { PriorityField } from "./priority";
import { WishIcon } from "./wish-icon";
import { cleanIcon, WISH_ICON_KEYS, WISH_ICONS } from "~/lib/wish-icons";
import { priceForInput } from "~/lib/i18n/format";
import { m } from "~/lib/i18n/m";

/** The inputs of a wish, the same for adding and editing. A plain function, not a component. */
export function WishFields({
  item,
}: {
  item?: {
    name: string;
    icon: string | null;
    priority: number | null;
    url: string | null;
    price: string | null;
    description: string | null;
  };
}) {
  // see EditDialog for `data-saved`
  const saved = (value: string | null | undefined) => (item ? { value: value ?? "", "data-saved": value ?? "" } : {});
  const icon = cleanIcon(item?.icon) ?? "gift";
  return (
    <>
      <label class="input w-full sm:col-span-2">
        <span class="label">{m.field_wish_name()}</span>
        <input
          type="text"
          name="name"
          required
          maxLength={160}
          pattern=".*\S.*"
          title={m.field_wish_name_title()}
          placeholder={m.preview_wish()}
          {...saved(item?.name)}
        />
      </label>
      <label class="input w-full">
        <span class="label">{m.field_link()}</span>
        <input
          type="url"
          name="url"
          placeholder="https://"
          // checked before sending: a refusal from the server would close the dialog with everything typed
          pattern="[Hh][Tt][Tt][Pp][Ss]?://.*"
          title={m.field_link_title()}
          {...saved(item?.url)}
        />
      </label>
      <label class="input w-full">
        <span class="label">{m.field_price()}</span>
        <input
          type="text"
          name="price"
          inputMode="decimal"
          placeholder={m.field_price_example()}
          pattern="\s*\d{1,8}([.,]\d{1,2})?\s*"
          title={m.field_price_title()}
          {...saved(priceForInput(item?.price))}
        />
      </label>
      <textarea
        class="textarea w-full sm:col-span-2"
        name="description"
        maxLength={1000}
        aria-label={m.field_note()}
        placeholder={m.field_note_example()}
        {...saved(item?.description)}
      />
      <PriorityField saved={item ? item.priority : undefined} />
      {/* closed it shows the chosen icon only: CSS follows `checked`, also after a reset */}
      <fieldset class="group min-w-0 sm:col-span-2">
        <legend class="text-neutral pb-1 text-sm">{m.icon_legend()}</legend>
        <div class="flex flex-wrap gap-1">
          {WISH_ICON_KEYS.map((key) => (
            <label
              key={key}
              class="cursor-pointer group-not-has-[.icon-more:checked]:not-has-checked:hidden"
              title={WISH_ICONS[key].label()}
            >
              <input
                type="radio"
                name="icon"
                value={key}
                class="peer sr-only"
                aria-label={WISH_ICONS[key].label()}
                // see PriorityField
                checked={item ? key === icon : undefined}
                // on the saved one only: checking it again unchecks the others
                data-saved={item && key === icon ? key : undefined}
                data-default={!item && key === icon ? "" : undefined}
              />
              <WishIcon
                icon={key}
                class="peer-checked:ring-neutral peer-focus-visible:outline-primary peer-checked:ring-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 forced-colors:peer-checked:border-4"
              />
            </label>
          ))}
          {/* no `name`: it is not part of the form that is sent */}
          <label class="btn btn-ghost has-focus-visible:outline-primary has-focus-visible:outline-2">
            <input
              type="checkbox"
              class="icon-more sr-only"
              data-collapse
              // it looks like a button, but Enter on a checkbox sends the form
              onKeyDown$={sync$((event: KeyboardEvent, box: HTMLInputElement) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                box.click();
              })}
            />
            <span class="group-has-[.icon-more:checked]:hidden">
              {m.icon_change()}
              <span class="sr-only">{m.icon_change_rest()}</span>
            </span>
            <span class="hidden group-has-[.icon-more:checked]:inline">
              {m.icon_done()}
              <span class="sr-only">{m.icon_done_rest()}</span>
            </span>
          </label>
        </div>
      </fieldset>
    </>
  );
}
