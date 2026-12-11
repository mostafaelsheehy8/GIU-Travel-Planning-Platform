import type { Metadata } from "next";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Change password" };

/**
 * ACC-07a, ACC-08, ACC-13. `?required=1` when a temporary password must be
 * replaced before anything else.
 */
export default async function ChangePasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ required?: string }>;
}) {
  const { required } = await searchParams;
  return (
    <div className="mx-auto grid w-full max-w-sm gap-6 rounded-xl bg-card p-6 ring-1 ring-foreground/10 sm:mt-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Change password</h1>
        {required === "1" && (
          <p role="status" className="text-sm text-muted-foreground">
            You signed in with a temporary password. Choose a new one to continue.
          </p>
        )}
      </div>
      <ChangePasswordForm />
    </div>
  );
}
