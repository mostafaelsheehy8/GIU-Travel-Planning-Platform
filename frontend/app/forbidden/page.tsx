import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = { title: "Not allowed" };

export default function ForbiddenPage() {
  return (
    <div className="mx-auto grid max-w-md gap-4 text-center">
      <h1 className="text-2xl font-semibold">You can’t open this page</h1>
      <p className="text-muted-foreground">
        Your account doesn’t have access to it. If you think it should, contact an administrator.
      </p>
      <Link href="/" className={buttonVariants({ variant: "outline" })}>Go to the home page</Link>
    </div>
  );
}
