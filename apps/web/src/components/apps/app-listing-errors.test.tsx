import { expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { components } from "@/lib/api/v1";

const navigation = await import("next/navigation");
mock.module("next/navigation", () => ({
  ...navigation,
  useRouter: () => ({ refresh() {} }),
}));
mock.module("next-safe-action/hooks", () => ({
  useAction: () => ({
    isExecuting: false,
    execute() {},
    result: { serverError: "Add a privacy policy first." },
  }),
}));

const { AppListingForm } = await import("./app-listing-form");

const listing: components["schemas"]["AppListingDTO"] = {
  shortDescription: null,
  longDescription: null,
  privacyPolicyUrl: null,
  supportUrl: null,
  termsUrl: null,
  categories: [],
  screenshots: [],
  listedAt: null,
  missing: [],
};

test("shows the API's refusal in the status card and the details form", () => {
  const html = renderToStaticMarkup(
    <AppListingForm slug="lint-bot" listing={listing} />,
  );
  expect(html.match(/Add a privacy policy first\./g)).toHaveLength(2);
});
