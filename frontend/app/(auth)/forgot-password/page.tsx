import type { Metadata } from "next";
import { ForgotPasswordForm } from "./forgot-password-form";

export const metadata: Metadata = { title: "Forgot password" };

/** ACC-07 (bonus). Static shell, interactive form. */
export default function ForgotPasswordPage() {
  return (
    <div className="mx-auto grid w-full max-w-sm gap-6 rounded-xl bg-card p-6 ring-1 ring-foreground/10 sm:mt-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Forgot your password?</h1>
        <p className="text-sm text-muted-foreground">
          Enter your email and we will send you a link to choose a new one. It works once, for 30 minutes.
        </p>
      </div>
      <ForgotPasswordForm />
    </div>
  );
}
