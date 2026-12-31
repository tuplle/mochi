import { component$ } from "@qwik.dev/core";
import { renderSVG } from "uqr";
import { m } from "~/lib/i18n/m";

/** A button that shows the link as a QR code, for a phone across the table. A native popover: no script needed. */
export const QrCode = component$<{ id: string; url: string }>(({ id, url }) => (
  <>
    <dialog id={id} popover="auto" class="modal modal-bottom sm:modal-middle" aria-label={m.qr_dialog()}>
      <div class="modal-box max-w-sm text-center">
        {/* black on white whatever the theme: that is what cameras read */}
        <img
          class="rounded-box block h-auto w-full"
          alt={m.qr_code()}
          width={330}
          height={330}
          // base64, not percent-encoding: the owner's page must hold nothing that reads as a percentage
          src={`data:image/svg+xml;base64,${btoa(renderSVG(url, { border: 4 }))}`}
        />
        <p class="text-neutral pt-3 text-sm">{m.qr_note()}</p>
        <div class="modal-action justify-center">
          <button type="button" class="btn btn-ghost" popovertarget={id} popovertargetaction="hide" autofocus>
            {m.common_close()}
          </button>
        </div>
      </div>
    </dialog>
    <button type="button" class="btn btn-soft btn-primary" popovertarget={id} aria-label={m.qr_show()}>
      {m.qr_code()}
    </button>
  </>
));
