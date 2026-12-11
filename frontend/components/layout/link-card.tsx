import { ArrowRight, type LucideIcon } from "lucide-react";
import Link from "next/link";

/**
 * A card that is one big link (home page areas, admin sections). Hover
 * darkens the edge and nudges the arrow, a press moves it down 1px like a
 * button, and keyboard focus shows the same ring as buttons. Plain CSS
 * transitions, switched off for reduced motion in globals.css.
 */
export function LinkCard({
  href,
  title,
  text,
  icon: Icon,
}: {
  href: string;
  title: string;
  text: string;
  icon: LucideIcon;
}) {
  return (
    <Link
      href={href}
      className="group flex h-full gap-3 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10 outline-none transition-[box-shadow,background-color,translate] duration-150 hover:bg-muted/40 hover:ring-foreground/20 focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-px"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="grid flex-1 gap-1">
        <span className="flex items-center gap-1 font-medium">
          {title}
          <ArrowRight
            className="size-3.5 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5"
            aria-hidden
          />
        </span>
        <span className="text-muted-foreground">{text}</span>
      </span>
    </Link>
  );
}
