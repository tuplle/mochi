import { component$ } from "@qwik.dev/core";
import { renderSVG } from "uqr";

/** A button that shows the link as a QR code, for a phone across the table. A native popover: no script needed. */
export const QrCode = component$<{ id: string; url: string }>(({ id, url }) => (
  <>
    <dialog id={id} popover="auto" class="modal modal-bottom sm:modal-middle" aria-label="QR code of the share link">
      <div class="modal-box max-w-sm text-center">
        {/* black on white whatever the theme: that is what cameras read */}
        <img
          class="rounded-box block h-auto w-full"
          alt="QR code"
          width={330}
          height={330}
          // base64, not percent-encoding: the owner's page must hold nothing that reads as a percentage
          src={`data:image/svg+xml;base64,${btoa(renderSVG(url, { border: 4 }))}`}
        />
        <p class="text-neutral pt-3 text-sm">Whoever scans it can look at the list, the same as with the link.</p>
        <div class="modal-action justify-center">
          <button type="button" class="btn btn-ghost" popovertarget={id} popovertargetaction="hide" autofocus>
            Close
          </button>
        </div>
      </div>
    </dialog>
    <button type="button" class="btn btn-soft btn-primary" popovertarget={id} aria-label="Show the link as a QR code">
      QR code
    </button>
  </>
));
