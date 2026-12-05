import Form from "next/form";
import { Search } from "lucide-react";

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
  autoFocus,
  className,
}: {
  action: string;
  placeholder: string;
  query?: string;
  /** Fields submitted with the query, such as the results tab; unset ones are dropped. */
  hidden?: Record<string, string | null | undefined>;
  required?: boolean;
  autoFocus?: boolean;
  className?: string;
}) {
  return (
    <Form action={action} className={className}>
      {Object.entries(hidden).map(
        ([name, value]) =>
          value && <input key={name} type="hidden" name={name} value={value} />,
      )}
      <InputGroup>
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          key={query}
          type="search"
          name="q"
          required={required}
          defaultValue={query}
          placeholder={placeholder}
          aria-label={placeholder}
          autoFocus={autoFocus}
        />
      </InputGroup>
    </Form>
  );
}
