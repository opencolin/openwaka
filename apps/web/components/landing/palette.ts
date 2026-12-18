/** Public pages keep their own light paper and ink palette in both color schemes. */
export const LANDING_FRAME = "page-width";

export const MUTED = "text-[#5E5E5E]";
export const SUBTLE = "text-[#68645b]";

export const ACCENT = { text: "text-[#1029D6]" } as const;

/** Solid blue primary button with rounded corners (radius-md) and a color-only transition. */
export const PRIMARY_BUTTON =
  "ink-button inline-flex items-center justify-center gap-2 rounded-md bg-[#1029D6] font-medium text-white transition-colors hover:bg-[#0C20B0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1029D6]";

/** Outlined secondary button for alternate landing CTAs. */
export const SECONDARY_BUTTON =
  "inline-flex items-center justify-center gap-2 rounded-[10px] border border-[#171911]/25 bg-white font-semibold text-[#171911] transition-colors hover:border-[#171911] hover:bg-[#fdf8ee] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1029D6]";
