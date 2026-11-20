import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AboutPage from "../src/app/o-cedis/page";
import PlannerPage from "../src/app/page";
import { AppShell } from "../src/components/app-shell";
import { messages } from "../src/i18n";

const { usePathname } = vi.hoisted(() => ({ usePathname: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname }));

describe("CEDIS shell", () => {
  beforeEach(() => usePathname.mockReturnValue("/"));

  it("shows the exact fictional-data warning", () => {
    render(
      <AppShell>
        <PlannerPage />
      </AppShell>,
    );
    const warning = screen.getByRole("complementary", {
      name: messages.warningLabel,
    });

    expect(warning).toHaveTextContent(
      /^Fiktivní demonstrační data\. Nejde o skutečný odjezd ani o provozovanou dopravu\.$/,
    );
  });

  it("links Czech navigation and marks the current route", () => {
    render(
      <AppShell>
        <PlannerPage />
      </AppShell>,
    );
    expect(screen.getByRole("link", { name: "CEDIS" })).toHaveAttribute(
      "href",
      "/",
    );
    const navigation = within(
      screen.getByRole("navigation", { name: "Hlavní navigace" }),
    );

    expect(navigation.getByRole("link", { name: "Plánovač" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(navigation.getByRole("link", { name: "Plánovač" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(navigation.getByRole("link", { name: "O CEDIS" })).toHaveAttribute(
      "href",
      "/o-cedis",
    );
  });

  it("provides a skip link to a focusable main landmark", () => {
    render(
      <AppShell>
        <PlannerPage />
      </AppShell>,
    );
    const skipLink = screen.getByRole("link", {
      name: "Přeskočit na hlavní obsah",
    });
    const main = screen.getByRole("main");

    expect(skipLink).toHaveAttribute("href", "#" + main.id);
    expect(main).toHaveAttribute("tabindex", "-1");
  });

  it("keeps the warning on the About page and marks that route active", () => {
    usePathname.mockReturnValue("/o-cedis");
    render(
      <AppShell>
        <AboutPage />
      </AppShell>,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "O CEDIS" }),
    ).toBeVisible();
    expect(screen.getByText(messages.warning)).toBeVisible();
    expect(screen.getByRole("link", { name: "O CEDIS" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});

describe("planner preview", () => {
  it("labels the preview and disables all search controls", () => {
    render(<PlannerPage />);
    const preview = within(
      screen.getByRole("region", { name: "Náhled vyhledávání" }),
    );
    const controls = preview.getByRole("group", { name: "Náhled vyhledávání" });

    expect(controls).toHaveAccessibleDescription(
      messages.planner.previewDescription,
    );
    expect(preview.getByRole("textbox", { name: "Odkud" })).toBeDisabled();
    expect(preview.getByRole("textbox", { name: "Kam" })).toBeDisabled();
    expect(
      preview.getByRole("button", { name: "Vyhledat spojení" }),
    ).toBeDisabled();
  });

  it("shows only explanatory content in the results area", () => {
    render(<PlannerPage />);
    const results = screen.getByRole("region", { name: "Výsledky spojení" });

    expect(results).toHaveTextContent(
      "Výsledky spojení" + messages.planner.resultsDescription,
    );
    expect(within(results).queryByRole("list")).not.toBeInTheDocument();
  });
});
