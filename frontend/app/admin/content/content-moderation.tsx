"use client";

import { useState } from "react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { selectClass } from "@/components/admin/filter-bar";
import { apiFetch } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { refreshBlogPost } from "@/lib/blog/revalidate";
import { refreshPublicItinerary } from "@/lib/itineraries/revalidate";

type Mode = "hide" | "delete";

export function ContentModeration() {
  const [type, setType] = useState("post");
  const [id, setId] = useState("");
  const [mode, setMode] = useState<Mode | null>(null);
  const [pending, setPending] = useState(false);
  const valid = /^[0-9a-f]{24}$/i.test(id.trim());

  async function run() {
    if (!mode) return;
    setPending(true);
    try {
      await apiFetch(mode === "hide" ? `/api/admin/content/${type}/${id.trim()}/hide` : `/api/admin/content/${type}/${id.trim()}`, { method: mode === "hide" ? "PATCH" : "DELETE" });
      // GEN-10: a hidden or deleted post or itinerary leaves the cached public pages now.
      if (type === "post") await refreshBlogPost(id.trim());
      if (type === "itinerary") await refreshPublicItinerary(id.trim());
      toast.success(mode === "hide" ? "Content hidden." : "Content deleted.");
      setId("");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPending(false);
      setMode(null);
    }
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="type">Content type</Label>
        <select id="type" value={type} onChange={(e) => setType(e.target.value)} className={selectClass}>
          <option value="post">Post</option><option value="comment">Comment</option>
          <option value="review">Review</option><option value="itinerary">Itinerary</option>
        </select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="content-id">Content ID</Label>
        <Input id="content-id" value={id} onChange={(e) => setId(e.target.value)} placeholder="24-character ID" aria-invalid={!!id && !valid} />
        {!!id && !valid && <p className="text-sm text-destructive">The ID is 24 letters and digits.</p>}
      </div>
      <div className="flex gap-2">
        <Button variant="outline" disabled={!valid} onClick={() => setMode("hide")}>Hide</Button>
        <Button variant="destructive" disabled={!valid} onClick={() => setMode("delete")}>Delete</Button>
      </div>
      <AlertDialog open={!!mode} onOpenChange={(open) => !open && setMode(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{mode === "hide" ? `Hide this ${type}?` : `Delete this ${type} for good?`}</AlertDialogTitle>
            <AlertDialogDescription>{mode === "hide" ? "Only its author and admins will see it." : "This cannot be undone."}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={pending} onClick={run}>{pending ? "Working…" : mode === "hide" ? "Hide" : "Delete"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
