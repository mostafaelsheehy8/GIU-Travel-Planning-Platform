import type { Metadata } from "next";
import { publicFetch } from "@/lib/api/public";
import { serverFetch } from "@/lib/api/server";
import { Role, type CurrentUser } from "@/lib/api/types";
import { DeactivateAccount } from "./deactivate-account";
import { ProfileForm } from "./profile-form";

export const metadata: Metadata = { title: "Profile" };

/**
 * ACC-09 (edit profile) and ACC-12 (deactivate). Dynamic SSR: the account is
 * read on the server with the visitor's cookie, so the form opens filled in.
 */
export default async function ProfilePage() {
  const [me, currencies] = await Promise.all([
    serverFetch<CurrentUser>("/api/users/me"),
    // GEN-12 reference data: the same for everyone, cached for an hour.
    publicFetch<{ code: string }[]>("/api/currencies", 3600),
  ]);
  return (
    <div className="mx-auto grid max-w-xl gap-10">
      <section className="grid gap-6">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
          <p className="text-sm text-muted-foreground">
            Member since {new Date(me.createdAt).toLocaleDateString("en-GB", { dateStyle: "long" })}
          </p>
        </div>
        <ProfileForm user={me} currencies={(currencies ?? []).map((c) => c.code)} />
      </section>
      {me.role === Role.USER && <DeactivateAccount />}
    </div>
  );
}
