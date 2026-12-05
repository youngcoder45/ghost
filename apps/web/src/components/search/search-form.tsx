"use client";

import { useDebouncer } from "@tanstack/react-pacer";
import { Search } from "lucide-react";
import Form from "next/form";
import { useRouter } from "next/navigation";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";

export function SearchForm({
  action,
  placeholder,
  query = "",
  hidden = {},
  required = true,
  autoSubmit = false,
  autoFocus,
  className,
}: {
  action: string;
  placeholder: string;
  query?: string;
  /** Fields submitted with the query, such as the results tab; unset ones are dropped. */
  hidden?: Record<string, string | null | undefined>;
  required?: boolean;
  /** Searches once typing pauses, replacing the URL so each pause is not a history entry. For pages that show the results. */
  autoSubmit?: boolean;
  autoFocus?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const debouncer = useDebouncer(
    (form: HTMLFormElement) => {
      const params = new URLSearchParams();
      for (const [name, value] of new FormData(form)) {
        if (typeof value === "string" && value) params.append(name, value);
      }
      if (required && !params.has("q")) return;
      const search = params.toString();
      router.replace(search ? `${action}?${search}` : action);
    },
    { wait: 300 },
  );

  return (
    <Form
      action={action}
      className={className}
      onSubmit={autoSubmit ? () => debouncer.cancel() : undefined}
    >
      {Object.entries(hidden).map(
        ([name, value]) =>
          value && <input key={name} type="hidden" name={name} value={value} />,
      )}
      <InputGroup>
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          // Remounting picks up a query changed elsewhere, but would drop focus mid-typing when this form changed it.
          key={autoSubmit ? undefined : query}
          type="search"
          name="q"
          required={required}
          defaultValue={query}
          placeholder={placeholder}
          aria-label={placeholder}
          autoFocus={autoFocus}
          onChange={
            autoSubmit
              ? (event) =>
                  event.currentTarget.form &&
                  debouncer.maybeExecute(event.currentTarget.form)
              : undefined
          }
        />
      </InputGroup>
    </Form>
  );
}
