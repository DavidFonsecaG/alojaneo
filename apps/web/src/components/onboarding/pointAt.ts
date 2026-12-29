import type { Driver } from "driver.js";
import { prefersReducedMotion } from "../../lib/prefs";

const WAIT_MS = 5000;

let run = 0;
let active: Driver | null = null;

/** Removes the highlight, and cancels one that is still waiting. */
export function stopPointing() {
  run++;
  active?.destroy();
  active = null;
}

function findVisible(target: string): HTMLElement | undefined {
  return [
    ...document.querySelectorAll<HTMLElement>(`[data-onboarding="${target}"]`),
  ].find((el) => el.getClientRects().length > 0);
}

// Highlights the control a step is about, once its screen has loaded. If it
// never shows up (say, "Add room" without room types), nothing happens: the
// screen itself explains what is missing.
export async function pointAt(
  target: string,
  text: { title: string; hint: string; close: string; lang: string },
) {
  stopPointing();
  const mine = run;
  try {
    const deadline = Date.now() + WAIT_MS;
    let el = findVisible(target);
    while (!el && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 100));
      if (mine !== run) return;
      el = findVisible(target);
    }
    if (!el) return;

    const [{ driver }] = await Promise.all([
      import("driver.js"),
      import("driver.js/dist/driver.css"),
    ]);
    if (mine !== run || !el.isConnected) return;

    active = driver({
      animate: !prefersReducedMotion(),
      overlayColor: "#15233F",
      overlayOpacity: 0.45,
      stagePadding: 6,
      stageRadius: 14,
      popoverClass: "setup-popover",
      onPopoverRender: (popover) => {
        popover.wrapper.lang = text.lang;
        popover.closeButton.setAttribute("aria-label", text.close);
      },
    });
    active.highlight({
      element: el,
      popover: {
        title: text.title,
        description: text.hint,
        showButtons: ["close"],
      },
    });
    // The person did what it points at: get out of the way of what opens.
    el.addEventListener("click", stopPointing, { once: true, capture: true });
  } catch {
    // A pointer is a nicety; the screen works without it.
    stopPointing();
  }
}
