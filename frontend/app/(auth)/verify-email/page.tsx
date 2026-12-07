import type { Metadata } from "next";
import { VerifyEmail } from "./verify-email";

export const metadata: Metadata = { title: "Verify your email" };

/**
 * ACC-02 (bonus). Reached from the emailed link: /verify-email?token=…
 * The token is sent with a POST from the browser, not on page load by the
 * server, so link previews in mail apps cannot use it up.
 */
export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <div className="mx-auto grid w-full max-w-sm gap-6 rounded-xl bg-card p-6 ring-1 ring-foreground/10 sm:mt-4">
      <h1 className="text-2xl font-semibold tracking-tight">Verify your email</h1>
      <VerifyEmail token={token ?? null} />
    </div>
  );
}
