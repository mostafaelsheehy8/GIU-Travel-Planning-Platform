"use client";

import { ImagePlus, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { ApiError, errorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/utils";

/** GEN-08 limits, the same as `backend/src/uploads/uploads.constants.ts`. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const IMAGE_TYPES = ["image/jpeg", "image/png"] as const;

export type ImageKind = "post" | "activity" | "hotel" | "airline-logo";

/** Most images per owner and the multipart field name the backend reads. */
export const IMAGE_RULES: Record<ImageKind, { max: number; field: "images" | "logo" }> = {
  post: { max: 5, field: "images" },
  activity: { max: 5, field: "images" },
  hotel: { max: 5, field: "images" },
  "airline-logo": { max: 1, field: "logo" },
};

/** Messages for the GEN-08 rejections, used when the API sends none. */
const STATUS_MESSAGES: Record<number, string> = {
  400: "Too many images, or no image was sent.",
  413: "An image is larger than 5 MB.",
  415: "Only JPG and PNG images are allowed.",
};

/**
 * GEN-08: choose JPG/PNG images (5 MB each, at most `max` in total), with
 * previews. Files outside the limits are refused before anything is sent.
 *
 * Two ways to use it:
 *
 * 1. Upload here: give `uploadPath`. The files are sent as multipart
 *    (field from `kind`) with apiFetch, and `onUploaded` gets the response.
 *
 *      <ImageUpload kind="post" existingCount={post.images.length}
 *        uploadPath={`/api/posts/${post.id}/images`} onUploaded={() => router.refresh()} />
 *
 * 2. Pick only: omit `uploadPath` and read the files from `onChange`, e.g. to
 *    send them with the rest of a form.
 *
 * API errors (400 too many, 413 too large, 415 wrong type) are shown in the
 * shared error style.
 */
export function ImageUpload<T = unknown>({
  kind,
  existingCount = 0,
  label,
  uploadPath,
  method = "POST",
  onUploaded,
  onChange,
  disabled,
  className,
}: {
  kind: ImageKind;
  /** Images the owner already has; they count towards the limit. */
  existingCount?: number;
  label?: string;
  uploadPath?: string;
  method?: "POST" | "PUT" | "PATCH";
  onUploaded?: (result: T) => void;
  onChange?: (files: File[]) => void;
  disabled?: boolean;
  className?: string;
}) {
  const { max, field } = IMAGE_RULES[kind];
  const remaining = Math.max(0, max - existingCount);
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews]);

  function update(next: File[]) {
    setFiles(next);
    onChange?.(next);
  }

  function add(list: FileList | null) {
    if (!list) return;
    const problems: string[] = [];
    const accepted: File[] = [];
    for (const file of Array.from(list)) {
      const problem = checkImage(file);
      if (problem) problems.push(problem);
      else accepted.push(file);
    }
    const room = remaining - files.length;
    if (accepted.length > room) {
      problems.push(
        room > 0
          ? `You can add ${room} more image${room === 1 ? "" : "s"} (at most ${max}).`
          : `The limit is ${max} image${max === 1 ? "" : "s"}.`,
      );
      accepted.splice(Math.max(0, room));
    }
    setError(problems.length ? problems.join(" ") : null);
    if (accepted.length) update([...files, ...accepted]);
    if (inputRef.current) inputRef.current.value = "";
  }

  function remove(index: number) {
    update(files.filter((_, i) => i !== index));
    setError(null);
  }

  async function upload() {
    if (!uploadPath || files.length === 0) return;
    setPending(true);
    setError(null);
    try {
      const body = new FormData();
      for (const file of files) body.append(field, file);
      const result = await apiFetch<T>(uploadPath, { method, body });
      update([]);
      onUploaded?.(result);
    } catch (err) {
      setError(uploadErrorMessage(err));
    } finally {
      setPending(false);
    }
  }

  const full = files.length >= remaining;
  const busy = disabled || pending;

  return (
    <div className={cn("grid gap-3", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-sm font-medium">
          {label ?? (max === 1 ? "Image" : "Images")}
        </label>
        <span className="text-xs text-muted-foreground">
          JPG or PNG, up to 5 MB each · {existingCount + files.length} of {max}
        </span>
      </div>

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept=".jpg,.jpeg,.png,image/jpeg,image/png"
        multiple={max > 1}
        className="sr-only"
        disabled={busy || full}
        aria-describedby={error ? `${inputId}-error` : undefined}
        onChange={(e) => add(e.target.files)}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {files.map((file, i) => (
          <figure key={`${file.name}-${i}`} className="relative overflow-hidden rounded-lg border">
            {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview, not optimisable */}
            <img src={previews[i]} alt={file.name} className="aspect-square w-full object-cover" />
            <Button
              type="button"
              variant="secondary"
              size="icon-xs"
              className="absolute top-1 right-1"
              aria-label={`Remove ${file.name}`}
              disabled={busy}
              onClick={() => remove(i)}
            >
              <X aria-hidden />
            </Button>
          </figure>
        ))}
        {!full && (
          <label
            htmlFor={inputId}
            className={cn(
              "flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-sm text-muted-foreground hover:bg-muted",
              busy && "pointer-events-none opacity-50",
            )}
          >
            <ImagePlus aria-hidden className="size-6" />
            Add
          </label>
        )}
      </div>

      {error && (
        <p
          id={`${inputId}-error`}
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}

      {uploadPath && files.length > 0 && (
        <Button type="button" onClick={() => void upload()} disabled={busy} className="w-full sm:w-fit">
          {pending ? "Uploading…" : `Upload ${files.length} image${files.length === 1 ? "" : "s"}`}
        </Button>
      )}
    </div>
  );
}

/** Why a file breaks the GEN-08 rules, or null if it is fine. */
export function checkImage(file: File): string | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return `${file.name} is not a JPG or PNG image.`;
  if (file.size > MAX_IMAGE_BYTES) return `${file.name} is larger than 5 MB.`;
  return null;
}

/** The API's message for a rejected upload, with a clear default per status. */
export function uploadErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.details.length === 0) {
    const fallback = STATUS_MESSAGES[error.status];
    // A 413 from a proxy may have no JSON body; ApiError then says "Request failed (413)".
    if (fallback && error.message.startsWith("Request failed")) return fallback;
  }
  return errorMessage(error);
}
