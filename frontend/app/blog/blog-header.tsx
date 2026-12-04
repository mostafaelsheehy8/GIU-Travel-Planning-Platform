"use client";

import Link from "next/link";
import { useAuth } from "@/components/auth/auth-provider";
import { buttonVariants } from "@/components/ui/button";
import { Role } from "@/lib/api/types";

/** Write / My posts links for signed-in travellers (BLG-01, BLG-03). */
export function BlogHeaderActions() {
  const { user } = useAuth();
  if (user?.role !== Role.USER) return null;
  return (
    <div className="flex gap-2">
      <Link href="/account/posts" className={buttonVariants({ variant: "outline" })}>My posts</Link>
      <Link href="/blog/new" className={buttonVariants()}>Write a post</Link>
    </div>
  );
}
