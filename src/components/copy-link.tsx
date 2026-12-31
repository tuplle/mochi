import { component$, sync$ } from "@qwik.dev/core";
import { m } from "~/lib/i18n/m";

/**
 * A share link with a button that puts it on the clipboard. Where that is not
 * possible, the field can still be selected.
 */
export const CopyLink = component$<{ url: string }>(({ url }) => (
  <>
    <div class="join w-full">
      <input
        class="input join-item w-full"
        readOnly
        value={url}
        aria-label={m.share_link_label()}
        onFocus$={(_, el) => el.select()}
      />
      <button
        type="button"
        class="btn btn-soft btn-primary join-item"
        aria-label={m.copy_label()}
        data-url={url}
        // `sync$` cannot import: what it writes comes along on the element
        data-copy={m.copy_button()}
        data-done={m.copy_done()}
        data-announce={m.copy_announce()}
        // synchronous: Safari lets only the click itself write to the clipboard
        onClick$={sync$((_: Event, el: HTMLElement) => {
          void navigator.clipboard?.writeText(el.dataset.url!).then(() => {
            const label = el.firstElementChild!;
            const status = el.parentElement!.nextElementSibling!;
            label.textContent = el.dataset.done!;
            status.textContent = el.dataset.announce!;
            setTimeout(() => {
              label.textContent = el.dataset.copy!;
              status.textContent = "";
            }, 2000);
          });
        })}
      >
        <span>{m.copy_button()}</span>
      </button>
    </div>
    {/* outside the button: its name stays as it is, so a change inside it would go unannounced */}
    <output class="sr-only" />
  </>
));
