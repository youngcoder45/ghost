"use client";

import { useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { PullRequestTemplate } from "@/types/pull-request";

/** Radix refuses an empty item value, so starting from nothing is this. */
const BLANK = "blank";

/** Picks the template a new pull request's description starts from. Leaving a description someone has edited asks first. */
export function PullRequestTemplatePicker({
  id,
  defaultTemplate,
  templates,
  value,
  onChange,
  edited,
  disabled,
}: {
  id: string;
  defaultTemplate: PullRequestTemplate | null;
  templates: PullRequestTemplate[];
  /** The template the description last started from; null for none. */
  value: PullRequestTemplate | null;
  onChange: (template: PullRequestTemplate | null) => void;
  edited: boolean;
  disabled: boolean;
}) {
  const [pending, setPending] = useState<PullRequestTemplate | null>();
  const choices = [...(defaultTemplate ? [defaultTemplate] : []), ...templates];

  return (
    <>
      <Select
        value={value?.path ?? BLANK}
        onValueChange={(path) => {
          const next = choices.find((choice) => choice.path === path) ?? null;
          if (edited) setPending(next);
          else onChange(next);
        }}
        disabled={disabled}
      >
        <SelectTrigger id={id} className="w-full sm:w-72">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={BLANK}>No template</SelectItem>
          {defaultTemplate && (
            <SelectItem value={defaultTemplate.path}>Default</SelectItem>
          )}
          {templates.map((template) => (
            <SelectItem key={template.path} value={template.path}>
              {template.filename}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <AlertDialog
        open={pending !== undefined}
        onOpenChange={(open) => {
          if (!open) setPending(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace your description?</AlertDialogTitle>
            <AlertDialogDescription>
              {pending
                ? `The description will start over from ${pending.filename}, and what you wrote will be lost.`
                : "The description will be cleared, and what you wrote will be lost."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep my description</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                onChange(pending ?? null);
                setPending(undefined);
              }}
            >
              Replace it
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
