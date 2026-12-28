import { component$, sync$ } from "@qwik.dev/core";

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
        aria-label="Share link"
        onFocus$={(_, el) => el.select()}
      />
      <button
        type="button"
        class="btn btn-soft btn-primary join-item"
        aria-label="Copy link"
        data-url={url}
        // synchronous: Safari lets only the click itself write to the clipboard
        onClick$={sync$((_: Event, el: HTMLElement) => {
          void navigator.clipboard?.writeText(el.dataset.url!).then(() => {
            const label = el.firstElementChild!;
            const status = el.parentElement!.nextElementSibling!;
            label.textContent = "Copied";
            status.textContent = "Link copied";
            setTimeout(() => {
              label.textContent = "Copy";
              status.textContent = "";
            }, 2000);
          });
        })}
      >
        <span>Copy</span>
      </button>
    </div>
    {/* outside the button: its name stays "Copy link", so a change inside it would go unannounced */}
    <span role="status" class="sr-only" />
  </>
));
