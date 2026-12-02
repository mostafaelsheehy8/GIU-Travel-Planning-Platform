"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { FormAlert } from "@/components/forms/form-alert";
import { ResendVerificationButton } from "@/components/auth/resend-verification-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

type State = { kind: "ready" } | { kind: "verifying" } | { kind: "done" } | { kind: "failed"; message: string };

export function VerifyEmail({ token }: { token: string | null }) {
  const { user, reload } = useAuth();
  const [state, setState] = useState<State>({ kind: "ready" });

  async function verify() {
    if (!token) return;
    setState({ kind: "verifying" });
    try {
      await apiFetch("/api/auth/verify-email", { method: "POST", json: { token } });
      setState({ kind: "done" });
      if (user) await reload();
    } catch (err) {
      setState({ kind: "failed", message: errorMessage(err) });
    }
  }

  if (!token) {
    return (
      <div className="grid gap-4">
        <FormAlert>This link is incomplete. Open the link from the email again.</FormAlert>
        {user && !user.emailVerified && <ResendVerificationButton />}
      </div>
    );
  }

  // An old or used link opened by someone whose email is already verified.
  if (state.kind === "failed" && user?.emailVerified) {
    return (
      <div className="grid gap-4">
        <FormAlert tone="success">Your email is already verified.</FormAlert>
        <Link href="/" className={buttonVariants()}>Continue</Link>
      </div>
    );
  }

  if (state.kind === "done") {
    return (
      <div className="grid gap-4">
        <FormAlert tone="success">Your email is verified. You can now book flights and hotels.</FormAlert>
        <Link href={user ? "/" : "/login"} className={buttonVariants()}>
          {user ? "Continue" : "Log in"}
        </Link>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      {state.kind === "failed" && <FormAlert>{state.message}</FormAlert>}
      <p className="text-sm text-muted-foreground">
        Confirm that this email address is yours. Booking is available once it is verified.
      </p>
      <Button onClick={() => void verify()} disabled={state.kind === "verifying"}>
        {state.kind === "verifying" ? "Verifying…" : "Verify my email"}
      </Button>
      {state.kind === "failed" &&
        (user ? (
          <ResendVerificationButton />
        ) : (
          <p className="text-sm text-muted-foreground">
            Need a new link? <Link href="/login?next=%2Faccount%2Fprofile" className="underline">Log in</Link> and
            send one from your profile.
          </p>
        ))}
    </div>
  );
}
