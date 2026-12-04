"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { IMAGE_RULES, ImageUpload } from "@/components/shared/image-upload";
import { apiFetch } from "@/lib/api/client";
import type { Activity } from "@/lib/itineraries/types";

/**
 * ITN-12: an activity's images. Upload uses the shared ImageUpload (GEN-08:
 * JPG or PNG, 5 MB each, at most 5 per activity); removing one asks first,
 * because its file is deleted.
 */
export function ActivityImages({ activity }: { activity: Activity }) {
  const router = useRouter();
  const max = IMAGE_RULES.activity.max;

  return (
    // The shared ImageUpload shows the "Images" label and the "n of 5" count.
    <section aria-label="Images" className="grid gap-3 border-t pt-4">
      {activity.images.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {activity.images.map((image, i) => (
            <li key={image.id} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- served by the backend under /uploads */}
              <img
                src={image.url}
                alt={`${activity.name}, image ${i + 1}`}
                loading="lazy"
                className="aspect-square w-full rounded-md object-cover"
              />
              <ConfirmDialog
                trigger={
                  <>
                    <X aria-hidden className="size-3.5" />
                    <span className="sr-only">Remove image {i + 1}</span>
                  </>
                }
                triggerClassName="absolute top-1 right-1 size-6 rounded-full p-0 shadow-sm"
                title="Remove this image?"
                description="Its file is deleted. This cannot be undone."
                confirmLabel="Remove image"
                pendingLabel="Removing…"
                cancelLabel="Keep it"
                onConfirm={async () => {
                  await apiFetch(`/api/activities/${activity.id}/images/${image.id}`, { method: "DELETE" });
                  toast.success("Image removed.");
                  router.refresh();
                }}
              />
            </li>
          ))}
        </ul>
      )}

      {activity.images.length < max ? (
        <ImageUpload
          kind="activity"
          existingCount={activity.images.length}
          uploadPath={`/api/activities/${activity.id}/images`}
          onUploaded={() => {
            toast.success("Images added.");
            router.refresh();
          }}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {max} of {max} images. Remove one to add another.
        </p>
      )}
    </section>
  );
}
