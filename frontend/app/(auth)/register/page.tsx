import type { Metadata } from "next";
import { Suspense } from "react";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Create an account" };

/** ACC-01, ACC-02. */
export default function RegisterPage() {
  return (
    <div className="mx-auto grid w-full max-w-sm gap-6 rounded-xl bg-card p-6 ring-1 ring-foreground/10 sm:mt-4">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Create an account</h1>
        <p className="text-sm text-muted-foreground">
          We will email you a link to verify your address before you can book.
        </p>
      </div>
      <Suspense>
        <RegisterForm />
      </Suspense>
    </div>
  );
}
