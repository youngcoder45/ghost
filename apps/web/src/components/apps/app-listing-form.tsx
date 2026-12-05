"use client";

import { APP_CATEGORIES, APP_LISTING_LIMITS } from "@ghost/permissions";
import { useRouter } from "next/navigation";
import { useAction } from "next-safe-action/hooks";
import { useState } from "react";
import { toast } from "sonner";

import { SettingCard } from "@/components/repositories/setting-card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { components } from "@/lib/api/v1";

import { updateAppListing } from "./actions";
import { AppListingStatus } from "./app-listing-status";
import { categoryLabel } from "./category-label";

const URL_FIELDS = [
  [
    "privacyPolicyUrl",
    "Privacy policy URL",
    "https://ci.example/privacy",
    true,
  ],
  [
    "supportUrl",
    "Support link",
    "https://ci.example/support or mailto:help@ci.example",
    true,
  ],
  ["termsUrl", "Terms of service URL", "https://ci.example/terms", false],
] as const;

/** An app's marketplace listing: what blocks it, the switch, and the text and categories it shows. */
export function AppListingForm({
  slug,
  listing,
}: {
  slug: string;
  listing: components["schemas"]["AppListingDTO"];
}) {
  const router = useRouter();
  const saved = {
    shortDescription: listing.shortDescription ?? "",
    longDescription: listing.longDescription ?? "",
    privacyPolicyUrl: listing.privacyPolicyUrl ?? "",
    supportUrl: listing.supportUrl ?? "",
    termsUrl: listing.termsUrl ?? "",
    categories: listing.categories,
  };
  const [values, setValues] = useState(saved);
  const set = (patch: Partial<typeof values>) =>
    setValues((current) => ({ ...current, ...patch }));
  const update = useAction(updateAppListing, {
    onSuccess: () => {
      toast.success("Listing saved");
      router.refresh();
    },
  });
  const full = values.categories.length >= APP_LISTING_LIMITS.categories;

  return (
    <div className="flex flex-col gap-4">
      <AppListingStatus slug={slug} listing={listing} />
      <SettingCard
        title="Details"
        hint="Shown on the app's marketplace page."
        onSubmit={() => update.execute({ slug, ...values })}
        pending={update.isExecuting}
        canSave={JSON.stringify(values) !== JSON.stringify(saved)}
      >
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="listing-short">Short description</FieldLabel>
            <Input
              id="listing-short"
              maxLength={APP_LISTING_LIMITS.shortDescription}
              value={values.shortDescription}
              disabled={update.isExecuting}
              onChange={(event) =>
                set({ shortDescription: event.target.value })
              }
            />
            <FieldDescription className="text-right tabular-nums">
              {values.shortDescription.length}/
              {APP_LISTING_LIMITS.shortDescription}
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="listing-long">Description</FieldLabel>
            <Textarea
              id="listing-long"
              rows={8}
              maxLength={APP_LISTING_LIMITS.longDescription}
              value={values.longDescription}
              disabled={update.isExecuting}
              onChange={(event) => set({ longDescription: event.target.value })}
            />
            <FieldDescription>
              Markdown. {values.longDescription.length}/
              {APP_LISTING_LIMITS.longDescription}
            </FieldDescription>
          </Field>
          {URL_FIELDS.map(([key, label, placeholder, required]) => (
            <Field key={key}>
              <FieldLabel htmlFor={`listing-${key}`}>
                {label}
                {!required && (
                  <span className="font-normal text-muted-foreground">
                    {" "}
                    (optional)
                  </span>
                )}
              </FieldLabel>
              <Input
                id={`listing-${key}`}
                inputMode="url"
                placeholder={placeholder}
                value={values[key]}
                disabled={update.isExecuting}
                onChange={(event) => set({ [key]: event.target.value })}
              />
            </Field>
          ))}
          <FieldSet>
            <FieldLegend variant="label">Categories</FieldLegend>
            <FieldDescription>
              Up to {APP_LISTING_LIMITS.categories}.
            </FieldDescription>
            <div className="grid gap-2 sm:grid-cols-2">
              {APP_CATEGORIES.map((category) => {
                const checked = values.categories.includes(category);
                return (
                  <Field key={category} orientation="horizontal">
                    <Checkbox
                      id={`listing-category-${category}`}
                      checked={checked}
                      disabled={update.isExecuting || (full && !checked)}
                      onCheckedChange={(next) =>
                        set({
                          categories: next
                            ? [...values.categories, category]
                            : values.categories.filter(
                                (each) => each !== category,
                              ),
                        })
                      }
                    />
                    <FieldLabel
                      htmlFor={`listing-category-${category}`}
                      className="font-normal"
                    >
                      {categoryLabel(category)}
                    </FieldLabel>
                  </Field>
                );
              })}
            </div>
          </FieldSet>
          {update.result.serverError && (
            <Alert variant="destructive">
              <AlertDescription>{update.result.serverError}</AlertDescription>
            </Alert>
          )}
        </FieldGroup>
      </SettingCard>
    </div>
  );
}
