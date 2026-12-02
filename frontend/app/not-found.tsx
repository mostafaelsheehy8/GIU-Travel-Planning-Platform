import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto grid max-w-md gap-4 text-center">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="text-muted-foreground">It may have been moved, made private or deleted.</p>
      <Link href="/" className={buttonVariants({ variant: "outline" })}>Go to the home page</Link>
    </div>
  );
}
