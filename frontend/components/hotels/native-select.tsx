import { selectClass } from "@/components/admin/filter-bar";
import { cn } from "@/lib/utils";

/**
 * A plain <select> with the team's shared `selectClass` (the same as the
 * admin filters), full width and red when the API rejected the field.
 */
export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return <select className={cn(selectClass, "w-full aria-invalid:border-destructive", className)} {...props} />;
}
