import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in" };

/** ACC-04. The form is a Client Component (interactive); the shell is static. */
export default function LoginPage() {
  return (
    <div className="mx-auto grid w-full max-w-sm gap-6 rounded-xl bg-card p-6 ring-1 ring-foreground/10 sm:mt-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Log in</h1>
        <p className="text-sm text-muted-foreground">Welcome back.</p>
      </div>
      <Suspense>
        <LoginForm />
      </Suspense>
    </div>
  );
}
