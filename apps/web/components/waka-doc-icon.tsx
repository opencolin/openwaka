import type { SVGProps } from "react";

/**
 * Waka Doc icons: a page with the Waka mark's open and winking eyes (see waka-mark.tsx) in place of text lines.
 * Both draw in currentColor.
 */

const PAGE = "M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z";
const FOLD = "M14 2v4a2 2 0 0 0 2 2h4";

/** The outline Doc icon, drawn like the lucide icons beside it in navigation and lists. */
export function WakaDocLineIcon({ strokeWidth = 2, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={strokeWidth}
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path d={PAGE} />
      <path d={FOLD} />
      <circle cx="9" cy="13.2" r="1.4" fill="currentColor" stroke="none" />
      <path d="M12.5 13.8Q14.5 11.4 16.5 13.8" />
    </svg>
  );
}

/** The solid Doc icon for chat: the page in the current colour with white eyes, like the Waka mark. */
export function WakaDocIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" {...props}>
      <path d="M6 1.5h8.5l6 6V20a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 20V4A2.5 2.5 0 0 1 6 1.5z" fill="currentColor" />
      <path d="M14.5 1.5l6 6h-3.8a2.2 2.2 0 0 1-2.2-2.2z" fill="#fff" fillOpacity="0.45" />
      <circle cx="8.9" cy="14.6" r="1.9" fill="#fff" />
      <path d="M12.4 15.2Q14.5 12.6 16.6 15.2" fill="none" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}
