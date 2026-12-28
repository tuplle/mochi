import { component$, Slot } from "@qwik.dev/core";
import { Mascot, type MascotPose } from "./mascot";

/**
 * The mascot, what is empty or wrong, and (as the child) what to do about it.
 * With `page` it is all there is on the page, so the title is the page's heading.
 */
export const EmptyState = component$<{ pose: MascotPose; title: string; text?: string; page?: boolean }>(
  ({ pose, title, text, page }) => {
    const Heading = page ? "h1" : "h2";
    return (
      <div class="card bg-base-100 shadow-bloom">
        <div class="card-body items-center gap-3 text-center">
          <Mascot pose={pose} />
          <Heading class="card-title">{title}</Heading>
          {text && <p class="text-neutral">{text}</p>}
          <Slot />
        </div>
      </div>
    );
  },
);
