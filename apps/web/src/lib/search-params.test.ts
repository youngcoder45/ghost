import { describe, expect, it } from "bun:test";

import { searchParamsOf } from "./search-params";

describe("searchParamsOf", () => {
  it("keeps repeated keys, empty values, and drops absent ones", () => {
    expect(
      searchParamsOf({
        labels: ["bug", "ui"],
        title: "",
        body: undefined,
      }).toString(),
    ).toBe("labels=bug&labels=ui&title=");
  });
});
