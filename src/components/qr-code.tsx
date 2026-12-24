import { component$ } from "@qwik.dev/core";
import { renderSVG } from "uqr";

/** A button that shows the link as a QR code, for a phone across the table. A native popover: no script needed. */
export const QrCode = component$<{ id: string; url: string }>(({ id, url }) => (
  <>
    <div id={id} popover="auto" class="modal" role="dialog" aria-label="QR code of the share link">
      <div class="modal-box max-w-sm text-center">
        {/* black on white whatever the theme: that is what cameras read */}
        <div
          class="rounded-box overflow-hidden [&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
          role="img"
          aria-label="QR code"
          dangerouslySetInnerHTML={renderSVG(url, { border: 4 })}
        />
        <p class="pt-3 text-sm opacity-70">Whoever scans it can look at the list, the same as with the link.</p>
        <div class="modal-action justify-center">
          <button type="button" class="btn" popovertarget={id} popovertargetaction="hide" autofocus>
            Close
          </button>
        </div>
      </div>
    </div>
    <button type="button" class="btn join-item" popovertarget={id} aria-label="Show the link as a QR code">
      QR
    </button>
  </>
));
