"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { FieldError } from "@/components/forms/field-error";
import { NativeSelect } from "@/components/hotels/native-select";
import { FieldErrors } from "@/components/shared/field-errors";
import { FormAlert } from "@/components/forms/form-alert";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/components/auth/auth-provider";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import type { Page } from "@/lib/api/types";
import { refreshBlogPost } from "@/lib/blog/revalidate";
import { LIMITS, type PostDetail, type PostImage, type PostStatus } from "@/lib/blog/types";
import type { ItineraryListItem } from "@/lib/itineraries/types";

const ALLOWED = ["image/jpeg", "image/png"];

/** Splits "a, b" into trimmed tags; the API lower-cases and de-duplicates them (BLG-08). */
const parseTags = (value: string) => value.split(",").map((t) => t.trim()).filter(Boolean);

/**
 * BLG-01 create, BLG-03 edit, BLG-04 delete, BLG-07 draft or publish,
 * BLG-08 tags (5 max, 30 characters each) and BLG-10 images (JPG or PNG,
 * 5 MB, 5 per post) and BLG-13 an optional public itinerary of mine. One
 * form for both modes.
 */
export function PostEditor({ post }: { post?: PostDetail }) {
  const router = useRouter();
  const { user } = useAuth();
  const [title, setTitle] = useState(post?.title ?? "");
  const [body, setBody] = useState(post?.body ?? "");
  const [tags, setTags] = useState(post?.tags.join(", ") ?? "");
  const [images, setImages] = useState<PostImage[]>(post?.images ?? []);
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState("");
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState("");
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [imageToRemove, setImageToRemove] = useState<PostImage | null>(null);
  const [itineraryId, setItineraryId] = useState(post?.itinerary?.id ?? "");
  const [options, setOptions] = useState<{ id: string; title: string }[] | null>(null);
  const [optionsError, setOptionsError] = useState(false);

  // BLG-13: my itineraries, all pages (10 each), keeping the public ones.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const found: { id: string; title: string }[] = [];
        let page = 1;
        let totalPages = 1;
        do {
          const res = await apiFetch<Page<ItineraryListItem>>(`/api/itineraries?page=${page}`);
          totalPages = res.totalPages;
          for (const it of res.data) if (it.visibility === "PUBLIC") found.push({ id: it.id, title: it.title });
          page += 1;
        } while (page <= totalPages && page <= 20);
        if (!cancelled) setOptions(found);
      } catch {
        if (!cancelled) setOptionsError(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const tagList = parseTags(tags);
  const slots = LIMITS.images - images.length;

  function pick(list: FileList | null) {
    setFileError("");
    const chosen = Array.from(list ?? []);
    const bad = chosen.find((f) => !ALLOWED.includes(f.type) || f.size > LIMITS.imageBytes);
    if (bad) return setFileError(`“${bad.name}” must be a JPG or PNG up to 5 MB.`);
    if (chosen.length > slots) return setFileError(`You can add ${slots} more image${slots === 1 ? "" : "s"} (5 per post).`);
    setFiles(chosen);
  }

  async function uploadFiles(id: string) {
    if (!files.length) return;
    const form = new FormData();
    files.forEach((f) => form.append("images", f));
    await apiFetch(`/api/posts/${id}/images`, { method: "POST", body: form });
  }

  async function save(status: PostStatus) {
    setPending(true);
    setFormError("");
    setErrors({});
    // BLG-13: sent only when the choice changed, so saving an edit never
    // detaches an itinerary the API no longer shows here (it became private);
    // null removes it.
    const initialItinerary = post?.itinerary?.id ?? "";
    const dto = {
      title: title.trim(), body: body.trim(), tags: tagList, status,
      ...(itineraryId !== initialItinerary ? { itineraryId: itineraryId || null } : {}),
    };
    let id = post?.id;
    try {
      if (post) await apiFetch(`/api/posts/${post.id}`, { method: "PATCH", json: dto });
      else id = (await apiFetch<PostDetail>("/api/posts", { method: "POST", json: dto })).id;
      const authorId = post?.author.id ?? user?.id;
      try {
        await uploadFiles(id!);
      } catch (err) {
        await refreshBlogPost(id!, authorId);
        toast.error(`Post saved, but the images were not: ${errorMessage(err)}`);
        router.push(`/blog/${id}/edit`);
        router.refresh();
        return;
      }
      // BLG-04: the cached post page, blog list and author page show the change now.
      await refreshBlogPost(id!, authorId);
      toast.success(status === "PUBLISHED" ? "Post published." : "Draft saved.");
      router.push(status === "PUBLISHED" ? `/blog/${id}` : "/account/posts");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && err.details.length) setErrors(err.fieldErrors);
      setFormError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  // BLG-10, GEN-03: the image is deleted from the server, so ask first (ConfirmDialog).
  async function removeImage(image: PostImage) {
    await apiFetch(`/api/posts/${post!.id}/images/${image.id}`, { method: "DELETE" });
    setImages((list) => list.filter((i) => i.id !== image.id));
    await refreshBlogPost(post!.id, post!.author.id);
    toast.success("Image removed.");
  }

  async function removePost() {
    try {
      await apiFetch(`/api/posts/${post!.id}`, { method: "DELETE" });
      await refreshBlogPost(post!.id, post!.author.id);
      toast.success("Post deleted.");
      router.push("/account/posts");
      router.refresh();
    } catch (err) {
      setConfirmDelete(false);
      toast.error(errorMessage(err));
    }
  }

  const tooManyTags = tagList.length > LIMITS.tags;
  const longTag = tagList.find((t) => t.length > LIMITS.tag);
  const invalid = !title.trim() || !body.trim() || tooManyTags || !!longTag;

  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save(post?.status ?? "DRAFT"); }}>
      <FormAlert>{formError}</FormAlert>

      <div className="grid gap-1.5">
        <Label htmlFor="title">Title</Label>
        <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={LIMITS.title} aria-describedby="title-error" />
        <FieldError id="title-error" messages={errors.title} />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="body">Story</Label>
        <Textarea id="body" rows={12} value={body} onChange={(e) => setBody(e.target.value)} maxLength={LIMITS.body} aria-describedby="body-error" />
        <p className="text-xs text-muted-foreground">{body.length}/{LIMITS.body}</p>
        <FieldError id="body-error" messages={errors.body} />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="tags">Tags</Label>
        <Input id="tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="beach, budget, cairo" aria-describedby="tags-help tags-error" />
        <p id="tags-help" className="text-xs text-muted-foreground">Separate with commas. Up to {LIMITS.tags} tags, {LIMITS.tag} characters each.</p>
        {tooManyTags && <FieldError id="tags-count" messages={[`Use at most ${LIMITS.tags} tags.`]} />}
        {longTag && <FieldError id="tags-long" messages={[`“${longTag}” is longer than ${LIMITS.tag} characters.`]} />}
        <FieldError id="tags-error" messages={errors.tags} />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="itinerary">Attach an itinerary (optional)</Label>
        {options === null && !optionsError ? (
          <p className="text-sm text-muted-foreground" aria-busy="true">Loading your itineraries…</p>
        ) : optionsError ? (
          <p className="text-sm text-destructive" role="alert">We could not load your itineraries. You can still save the post.</p>
        ) : (
          <>
            {(() => {
              // Keep the attached one selectable even if it is not in the list (e.g. beyond the first pages).
              const list = options ?? [];
              const attached = post?.itinerary;
              const all = attached && !list.some((o) => o.id === attached.id) ? [{ id: attached.id, title: attached.title }, ...list] : list;
              return all.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Make an itinerary public to attach it. <Link href="/account/itineraries" className="underline">Go to my itineraries</Link>
                </p>
              ) : (
                <NativeSelect
                  id="itinerary"
                  value={itineraryId}
                  onChange={(e) => setItineraryId(e.target.value)}
                  aria-invalid={!!errors.itineraryId}
                  aria-describedby="itinerary-help itinerary-error"
                >
                  <option value="">None</option>
                  {all.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
                </NativeSelect>
              );
            })()}
            <p id="itinerary-help" className="text-xs text-muted-foreground">Only your public itineraries can be attached. Readers see a link to it on the post.</p>
          </>
        )}
        <FieldErrors id="itinerary-error" messages={errors.itineraryId} />
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="images">Images</Label>
        {images.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {images.map((image) => (
              <li key={image.id} className="grid gap-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image.url} alt="Uploaded" className="aspect-[4/3] w-full rounded-lg object-cover" />
                <Button type="button" variant="outline" size="sm" onClick={() => setImageToRemove(image)}>Remove</Button>
              </li>
            ))}
          </ul>
        )}
        {slots > 0 ? (
          <Input id="images" type="file" accept="image/jpeg,image/png" multiple onChange={(e) => pick(e.target.files)} aria-describedby="images-help images-error" />
        ) : <p className="text-sm text-muted-foreground">This post has the maximum of {LIMITS.images} images.</p>}
        <p id="images-help" className="text-xs text-muted-foreground">JPG or PNG, up to 5 MB each, {LIMITS.images} per post. Images are uploaded when you save.</p>
        <FieldError id="images-error" messages={fileError ? [fileError] : undefined} />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={pending || invalid} onClick={() => save("PUBLISHED")}>
          {pending ? "Saving…" : post?.status === "PUBLISHED" ? "Save changes" : "Publish"}
        </Button>
        {post?.status !== "PUBLISHED" && (
          <Button type="submit" variant="outline" disabled={pending || invalid}>Save as draft</Button>
        )}
        {post?.status === "PUBLISHED" && (
          <Button type="button" variant="outline" disabled={pending || invalid} onClick={() => save("DRAFT")}>Unpublish to draft</Button>
        )}
        <Button type="button" variant="ghost" onClick={() => router.back()}>Cancel</Button>
        {post && <Button type="button" variant="destructive" className="ml-auto" onClick={() => setConfirmDelete(true)}>Delete post</Button>}
      </div>

      <ConfirmDialog
        open={imageToRemove !== null}
        onOpenChange={(open) => !open && setImageToRemove(null)}
        title="Remove this image?"
        description="It is deleted from the post at once, even if you do not save your other changes."
        confirmLabel="Remove image"
        pendingLabel="Removing…"
        onConfirm={() => removeImage(imageToRemove!)}
      />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this post?</AlertDialogTitle>
            <AlertDialogDescription>The post, its comments and its likes will be removed for good.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={removePost}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
