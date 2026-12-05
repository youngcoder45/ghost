"use client";

import { APP_LISTING_LIMITS } from "@ghost/permissions";
import { ArrowDown, ArrowUp, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useAction } from "next-safe-action/hooks";
import { type ChangeEvent, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { apiErrorMessage } from "@/lib/api/client";
import type { components } from "@/lib/api/v1";
import { API_URL } from "@/lib/env";

import { removeListingScreenshot, reorderListingScreenshots } from "./actions";

/** The listing's screenshots, in display order. They are sent as picked, unlike the logo, which is resized to a square. */
export function AppListingScreenshots({
  slug,
  screenshots,
}: {
  slug: string;
  screenshots: components["schemas"]["AppListingDTO"]["screenshots"];
}) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const onError = ({ error }: { error: { serverError?: string } }) =>
    toast.error(error.serverError ?? "Could not change the screenshots.");
  const remove = useAction(removeListingScreenshot, {
    onSuccess: () => router.refresh(),
    onError,
  });
  const reorder = useAction(reorderListingScreenshots, {
    onSuccess: () => router.refresh(),
    onError,
  });
  const busy = uploading || remove.isExecuting || reorder.isExecuting;

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > APP_LISTING_LIMITS.screenshotBytes) {
      toast.error("A screenshot can be at most 5 MB.");
      return;
    }

    setUploading(true);
    try {
      const response = await fetch(
        `${API_URL}/api/apps/${slug}/listing/screenshots`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": file.type },
          body: file,
        },
      );
      if (!response.ok)
        throw new Error(
          apiErrorMessage(await response.json().catch(() => null)),
        );
      toast.success("Screenshot added");
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Something went wrong",
      );
    } finally {
      setUploading(false);
    }
  }

  function move(index: number, by: -1 | 1) {
    const ids = screenshots.map(({ id }) => id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    reorder.execute({ slug, ids });
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-sm font-semibold">Screenshots</h2>
          <p className="text-sm text-muted-foreground">
            Up to {APP_LISTING_LIMITS.screenshots}, PNG or JPEG, at most 5 MB
            each.
          </p>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg"
          className="hidden"
          onChange={upload}
        />
        <Button
          size="sm"
          variant="outline"
          className="shrink-0"
          disabled={
            busy || screenshots.length >= APP_LISTING_LIMITS.screenshots
          }
          onClick={() => fileInput.current?.click()}
        >
          {uploading ? <Spinner /> : <Upload />}
          Add a screenshot
        </Button>
      </div>
      {screenshots.length > 0 && (
        <Card className="py-0">
          <CardContent className="p-0">
            <ul className="divide-y">
              {screenshots.map((screenshot, index) => (
                <li key={screenshot.id} className="flex items-center gap-3 p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element -- screenshots are served from the avatar store, whose host next/image is not configured for */}
                  <img
                    src={screenshot.url}
                    alt={`Screenshot ${index + 1}`}
                    className="h-20 rounded-md border"
                  />
                  <div className="ml-auto flex gap-1">
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Move screenshot ${index + 1} up`}
                      disabled={busy || index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Move screenshot ${index + 1} down`}
                      disabled={busy || index === screenshots.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDown />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Remove screenshot ${index + 1}`}
                      disabled={busy}
                      onClick={() =>
                        remove.execute({ slug, id: screenshot.id })
                      }
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </section>
  );
}
