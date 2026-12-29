import { useEffect } from "react";

const inFrame = () => typeof window !== "undefined" && window.parent !== window;

// Embedded on a hotel's site, report our height so embed.js can size the frame
// and there's no inner scrollbar. Measures the content, not the document: the
// document is never shorter than the frame, so the frame could only ever grow.
export function useReportHeight(embed: boolean) {
  useEffect(() => {
    const root = document.getElementById("root");
    if (!embed || !root || !inFrame()) return;
    const post = () =>
      window.parent.postMessage(
        { type: "alojaneo:resize", height: Math.ceil(root.offsetHeight) },
        "*",
      );
    post();
    const observer = new ResizeObserver(post);
    observer.observe(root);
    return () => observer.disconnect();
  }, [embed]);
}

// Show the start of a new step. In a frame as tall as its content only the
// hotel's page can scroll, so embed.js is asked to do it.
export function scrollToStart(embed: boolean) {
  window.scrollTo(0, 0);
  if (embed && inFrame()) {
    window.parent.postMessage({ type: "alojaneo:scroll-to-start" }, "*");
  }
}
