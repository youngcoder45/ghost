"use client";

import { useRef, useState } from "react";

import { toggleMarkdownTask } from "@/lib/toggle-markdown-task";

/**
 * Task list toggling for a Markdown `body` that `save` stores and the page refreshes.
 * @returns `body` with every toggle that has not been refreshed into it yet, and the toggle to hand to `Markdown`.
 */
export function useTaskToggle(
  body: string,
  save: (body: string) => Promise<boolean>,
) {
  const [optimistic, setOptimistic] = useState<{
    shown: string;
    saving: boolean;
    /** Bodies this hook started from or saved: a refresh to one of them is still behind what is shown. */
    ours: string[];
  } | null>(null);
  const wanted = useRef<string | null>(null);
  const saving = useRef(false);

  const behind =
    optimistic &&
    (optimistic.saving ||
      (body !== optimistic.shown && optimistic.ours.includes(body)));
  if (optimistic && !behind) setOptimistic(null);
  const shown = behind ? optimistic.shown : body;

  // One save at a time, always of the newest body: clicks made during a save go out together in the next, built on the ones before, so none is undone and a burst of clicks is not a burst of requests.
  async function flush() {
    saving.current = true;
    let saved: string | null = null;
    while (wanted.current !== saved) {
      const next: string = wanted.current!;
      if (!(await save(next))) {
        wanted.current = null;
        saving.current = false;
        setOptimistic(null);
        return;
      }
      saved = next;
    }
    wanted.current = null;
    saving.current = false;
    setOptimistic((state) => state && { ...state, saving: false });
  }

  function toggle(offset: number, checked: boolean) {
    const next = toggleMarkdownTask(wanted.current ?? shown, offset, checked);
    if (next === null) return;
    wanted.current = next;
    setOptimistic((state) => ({
      shown: next,
      saving: true,
      ours: [...(state?.ours ?? [body]), next],
    }));
    if (!saving.current) void flush();
  }

  return { body: shown, toggle };
}
