"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from "@/components/ui/combobox";
import { cn } from "@/lib/utils";

const ROW_HEIGHT = 32;

/** A branch picker that stays fast with thousands of branches: the list is searched, and only the rows in view are rendered. Any long list of names, such as .gitignore templates, can use it with its own wording. */
export function BranchSelect({
  branches,
  value,
  onValueChange,
  placeholder = "Select a branch",
  searchPlaceholder = "Find a branch",
  emptyMessage = "No branch matches",
  inDialog = false,
  createLabel,
  id,
  className,
}: {
  branches: string[];
  value: string;
  onValueChange: (branch: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  /** A modal dialog makes everything outside it inert, so the list renders beside the trigger rather than at the end of <body>, where its search could not take focus. */
  inDialog?: boolean;
  /** Set, a name typed that is not in the list can be picked too, as a new one; this words its row. */
  createLabel?: (name: string) => string;
  id?: string;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);

  const typed = query.trim();
  const creating = Boolean(createLabel && typed && !branches.includes(typed));
  const matches = useMemo(() => {
    const needle = typed.toLowerCase();
    const found = needle
      ? branches.filter((branch) => branch.toLowerCase().includes(needle))
      : branches;
    return creating ? [typed, ...found] : found;
  }, [branches, typed, creating]);

  const virtualizer = useVirtualizer({
    count: matches.length,
    getScrollElement: () => list,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });

  return (
    <Combobox
      items={matches}
      // filtered above, so the virtualizer and the list agree on every index
      filter={null}
      virtualized
      value={value || null}
      onValueChange={(branch: string | null) => {
        if (branch) onValueChange(branch);
      }}
      inputValue={query}
      onInputValueChange={setQuery}
      onItemHighlighted={(branch, { reason, index }) => {
        // "none" is the selected branch being highlighted as the list opens; wait a tick so the freshly mounted list can be scrolled
        if (branch && (reason === "keyboard" || reason === "none")) {
          queueMicrotask(() => virtualizer.scrollToIndex(index));
        }
      }}
    >
      <ComboboxTrigger
        id={id}
        render={
          <Button
            variant="outline"
            className={cn("justify-between font-normal", className)}
          />
        }
      >
        <span className="truncate">
          <ComboboxValue placeholder={placeholder} />
        </span>
      </ComboboxTrigger>
      {inDialog && <div ref={setContainer} />}
      {/* null makes Base UI wait for a container that never comes, so fall back to <body> */}
      <ComboboxContent className="min-w-64" container={container ?? undefined}>
        <ComboboxInput placeholder={searchPlaceholder} showTrigger={false} />
        <ComboboxEmpty>{emptyMessage}</ComboboxEmpty>
        <ComboboxList ref={setList}>
          {matches.length > 0 && (
            <div
              role="presentation"
              className="relative w-full"
              style={{ height: virtualizer.getTotalSize() }}
            >
              {virtualizer.getVirtualItems().map((row) => (
                <ComboboxItem
                  key={row.key}
                  index={row.index}
                  value={matches[row.index]}
                  aria-setsize={matches.length}
                  aria-posinset={row.index + 1}
                  className="absolute top-0 left-0"
                  style={{
                    height: row.size,
                    transform: `translateY(${row.start}px)`,
                  }}
                >
                  <span className="truncate">
                    {creating && row.index === 0 && createLabel
                      ? createLabel(typed)
                      : matches[row.index]}
                  </span>
                </ComboboxItem>
              ))}
            </div>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
