/** The inputs of a wish, the same for adding and editing. A plain function, not a component. */
export function WishFields({
  item,
}: {
  item?: { name: string; url: string | null; price: string | null; description: string | null };
}) {
  // see EditDialog for `data-saved`
  const saved = (value: string | null | undefined) => (item ? { value: value ?? "", "data-saved": value ?? "" } : {});
  return (
    <>
      <label class="input w-full sm:col-span-2">
        <span class="label">Name</span>
        <input
          type="text"
          name="name"
          required
          maxLength={160}
          pattern=".*\S.*"
          title="Give the wish a name"
          placeholder="Trail running shoes"
          {...saved(item?.name)}
        />
      </label>
      <label class="input w-full">
        <span class="label">Link</span>
        <input
          type="url"
          name="url"
          placeholder="https://"
          // checked before sending: a refusal from the server would close the dialog with everything typed
          pattern="[Hh][Tt][Tt][Pp][Ss]?://.*"
          title="A full address, starting with https://"
          {...saved(item?.url)}
        />
      </label>
      <label class="input w-full">
        <span class="label">Price</span>
        <input
          type="text"
          name="price"
          inputMode="decimal"
          placeholder="89.90"
          pattern="\s*\d{1,8}([.,]\d{1,2})?\s*"
          title="A number, for example 89.90"
          {...saved(item?.price)}
        />
      </label>
      <textarea
        class="textarea w-full sm:col-span-2"
        name="description"
        maxLength={1000}
        aria-label="Note"
        placeholder="Note: size, colour, alternatives"
        {...saved(item?.description)}
      />
    </>
  );
}
