import type { Metadata } from "next";
import Link from "next/link";
import { FormAlert } from "@/components/forms/form-alert";
import { ResetPasswordForm } from "./reset-password-form";

export const metadata: Metadata = { title: "Choose a new password" };

/** ACC-07 (bonus). Reached from the emailed link: /reset-password?token=… */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <div className="mx-auto grid w-full max-w-sm gap-6 rounded-xl bg-card p-6 ring-1 ring-foreground/10 sm:mt-4">
      <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
      {token ? (
        <ResetPasswordForm token={token} />
      ) : (
        <div className="grid gap-4">
          <FormAlert>This link is incomplete. Open the link from the email again, or ask for a new one.</FormAlert>
          <Link href="/forgot-password" className="text-center text-sm underline-offset-4 hover:underline">
            Send a new reset link
          </Link>
        </div>
      )}
    </div>
  );
}
