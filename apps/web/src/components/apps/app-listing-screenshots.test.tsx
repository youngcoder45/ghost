import { describe, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

const navigation = await import("next/navigation");
mock.module("next/navigation", () => ({
  ...navigation,
  useRouter: () => ({ refresh() {} }),
}));

const { AppListingScreenshots } = await import("./app-listing-screenshots");

const shots = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `s${index}`,
    url: `https://cdn.example/${index}.png`,
  }));
const render = (count: number) =>
  renderToStaticMarkup(
    <AppListingScreenshots slug="lint-bot" screenshots={shots(count)} />,
  );
const button = (html: string, label: string) =>
  html.match(new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`))![0];
const disabled = ' disabled=""';

describe("AppListingScreenshots", () => {
  test("cannot move the first screenshot up or the last down", () => {
    const html = render(3);
    expect(button(html, "Move screenshot 1 up")).toContain(disabled);
    expect(button(html, "Move screenshot 1 down")).not.toContain(disabled);
    expect(button(html, "Move screenshot 3 down")).toContain(disabled);
    expect(button(html, "Move screenshot 3 up")).not.toContain(disabled);
  });

  test("states the size limit from the shared limit", () => {
    expect(render(0)).toContain("5 MB each");
  });

  test("allows adding until the limit, then disables the control", () => {
    const add = (html: string) =>
      html.match(/<button[^>]*>(?:(?!<\/button>)[\s\S])*Add a screenshot/)![0];
    expect(add(render(4))).not.toContain(disabled);
    expect(add(render(5))).toContain(disabled);
  });
});
