"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { ImageUpload } from "@/components/shared/image-upload";
import { apiFetch } from "@/lib/api/client";
import type { HotelPhoto } from "@/lib/hotels/types";

/**
 * HTL-01, GEN-08: the hotel's photos (at most 5). New photos are uploaded
 * with the shared ImageUpload; removing one asks first (GEN-03).
 */
export function HotelPhotos({ hotelId, photos }: { hotelId: string; photos: HotelPhoto[] }) {
  const router = useRouter();

  return (
    <div className="grid gap-4">
      {photos.length === 0 ? (
        <p className="text-sm text-muted-foreground">No photos yet. Guests see the photos on your hotel page.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {photos.map((photo, index) => (
            <li key={photo.id} className="grid gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- served by the backend through the /uploads rewrite */}
              <img
                src={photo.url}
                alt={`Hotel photo ${index + 1}`}
                loading="lazy"
                className="aspect-square w-full rounded-lg border object-cover"
              />
              <ConfirmDialog
                trigger="Remove"
                triggerClassName="h-8 w-full text-sm"
                title="Remove this photo?"
                description="Guests will no longer see it, and the file is deleted."
                confirmLabel="Remove photo"
                cancelLabel="Keep it"
                onConfirm={async () => {
                  await apiFetch(`/api/hotels/${hotelId}/photos/${photo.id}`, { method: "DELETE" });
                  toast.success("Photo removed.");
                  router.refresh();
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {photos.length >= 5 ? (
        <p className="text-sm text-muted-foreground">Your hotel has 5 photos, the most allowed. Remove one to add another.</p>
      ) : (
        <ImageUpload
          kind="hotel"
          label="Add photos"
          existingCount={photos.length}
          uploadPath={`/api/hotels/${hotelId}/photos`}
          onUploaded={() => {
            toast.success("Photos uploaded.");
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
