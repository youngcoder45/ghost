"use client";

import { Check, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useAction } from "next-safe-action/hooks";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import type { components } from "@/lib/api/v1";

import { setAppListed } from "./actions";

const REQUIRED = {
  logo: "Logo",
  shortDescription: "Short description",
  longDescription: "Description",
  privacyPolicyUrl: "Privacy policy",
  supportUrl: "Support link",
};

/** What still blocks listing, and the switch that puts the app on the marketplace. An app that is already listed can always be taken off. */
export function AppListingStatus({
  slug,
  listing,
}: {
  slug: string;
  listing: Pick<components["schemas"]["AppListingDTO"], "missing" | "listedAt">;
}) {
  const router = useRouter();
  const listed = listing.listedAt !== null;
  const toggle = useAction(setAppListed, { onSuccess: () => router.refresh() });

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <ul className="flex flex-col gap-2 text-sm">
          {Object.entries(REQUIRED).map(([field, label]) => {
            const missing = listing.missing.includes(field);
            return (
              <li key={field} className="flex items-center gap-2">
                {missing ? (
                  <X className="size-4 text-destructive" />
                ) : (
                  <Check className="size-4 text-muted-foreground" />
                )}
                {label}
                {missing && (
                  <span className="text-muted-foreground">Missing</span>
                )}
              </li>
            );
          })}
        </ul>
        <Field orientation="horizontal">
          <Switch
            id="app-listing-listed"
            checked={listed}
            disabled={
              toggle.isExecuting || (!listed && listing.missing.length > 0)
            }
            onCheckedChange={(next) => toggle.execute({ slug, listed: next })}
          />
          <div className="flex flex-col gap-1">
            <FieldLabel htmlFor="app-listing-listed">
              List in marketplace
            </FieldLabel>
            <FieldDescription>
              Anyone can find the app in the marketplace while it is listed.
              Taking it off keeps the listing as a draft.
            </FieldDescription>
          </div>
        </Field>
        {toggle.result.serverError && (
          <Alert variant="destructive">
            <AlertDescription>{toggle.result.serverError}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
