/**
 * The look of the shared `Input` (components/ui/input.tsx), for the few plain
 * <select>s left in the itinerary pages (category, mode, day, cabin, stay), so
 * they match the inputs and pickers beside them (docs/DESIGN.md).
 */
export const SELECT_CLASS =
  "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2 py-1 text-base transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30";
