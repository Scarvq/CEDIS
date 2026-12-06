import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AboutPage from "../src/app/o-cedis/page";
import PersonalPage from "../src/app/osobni/page";
import TicketsPage from "../src/app/jizdenky/page";
import PlannerPage from "../src/app/page";
import DetailPage from "../src/app/spojeni/[id]/page";
import ResultsPage from "../src/app/spojeni/page";
import SavedPage from "../src/app/ulozene/page";
import { PlannerPreview } from "../src/components/planner-preview";
import { AppShell } from "../src/components/app-shell";
import { themeStorageKey } from "../src/components/theme-preference";
import { messages } from "../src/i18n";

const { usePathname } = vi.hoisted(() => ({ usePathname: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() }),
}));

beforeEach(() => usePathname.mockReturnValue("/"));

afterEach(() => {
  delete document.documentElement.dataset.theme;
  localStorage.removeItem(themeStorageKey);
});

describe("CEDIS shell", () => {
  it("shows the exact fictional-data warning and provides a heading skip target", () => {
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

    const heading = within(screen.getByRole("main")).getByRole("heading", {
      level: 1,
    });
    expect(heading).toHaveAttribute("tabindex", "-1");
    expect(
      screen.getByRole("link", { name: messages.navigation.skipLink }),
    ).toHaveAttribute("href", "#" + heading.id);
  });

  it("exposes the three available dock destinations", () => {
    render(
      <AppShell>
        <PlannerPage />
      </AppShell>,
    );
    const nav = within(
      screen.getByRole("navigation", { name: messages.navigation.label }),
    );
    expect(nav.getByRole("link", { name: "Hledat" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(nav.getByRole("link", { name: "Odjezdy" })).toHaveAttribute(
      "href",
      "/odjezdy",
    );
    expect(nav.getByRole("link", { name: "Mapa regionu" })).toHaveAttribute(
      "href",
      "/mapa",
    );
    expect(nav.getByRole("link", { name: "Nastavení" })).toHaveAttribute(
      "href",
      "/osobni",
    );
    expect(nav.getByRole("link", { name: "Jízdenky" })).toHaveAttribute(
      "href",
      "/jizdenky",
    );
  });

  it("shows the tickets destination as active and explains the demo limitation", () => {
    usePathname.mockReturnValue("/jizdenky");
    render(
      <AppShell>
        <TicketsPage />
      </AppShell>,
    );
    expect(screen.getByRole("link", { name: "Jízdenky" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      screen.getByRole("heading", { name: "Moje jízdenky" }),
    ).toBeVisible();
    expect(screen.getByText(/Nákup jízdenek zatím není/)).toBeVisible();
  });

  it("keeps the warning and explains the demo data on the About screen", () => {
    usePathname.mockReturnValue("/o-cedis");
    render(
      <AppShell>
        <AboutPage />
      </AppShell>,
    );
    expect(
      screen.getByRole("heading", { name: "Demonstrační data" }),
    ).toBeVisible();
    expect(screen.getByText(messages.warning)).toBeVisible();
    expect(
      screen.queryByRole("navigation", { name: messages.navigation.label }),
    ).toBeInTheDocument();
  });
});

describe("planner preview", () => {
  it("disables the search controls and links separately to the fictional examples", () => {
    render(<PlannerPreview />);
    const preview = within(
      screen.getByRole("region", { name: "Náhled vyhledávání" }),
    );
    expect(preview.getByRole("textbox", { name: "Odkud" })).toBeDisabled();
    expect(preview.getByRole("textbox", { name: "Kam" })).toBeDisabled();
    expect(
      preview.getByRole("button", { name: "Prohodit zastávky" }),
    ).toBeDisabled();
    expect(
      preview.getByRole("button", { name: /Odjezd 08:15/ }),
    ).toBeDisabled();
    expect(preview.getByRole("checkbox", { name: "Trolejbus" })).toBeDisabled();
    expect(
      preview.getByRole("button", { name: "Hledat spojení" }),
    ).toBeDisabled();
    expect(
      preview.getByRole("link", { name: "Prohlédnout ukázková spojení" }),
    ).toHaveAttribute("href", "/spojeni");
    expect(document.querySelector("form")).not.toBeInTheDocument();
  });

  it("links saved examples to their details", () => {
    render(<SavedPage />);
    expect(screen.getByRole("link", { name: /^Domů/ })).toHaveAttribute(
      "href",
      "/spojeni/prime-spojeni",
    );
    expect(screen.getByRole("link", { name: /^Práce/ })).toHaveAttribute(
      "href",
      "/spojeni/do-prace",
    );
  });
});

describe("fictional results and details", () => {
  it("lists three illustrative journeys in departure order", () => {
    render(<ResultsPage />);
    const list = within(screen.getByRole("list", { name: "Ukázková spojení" }));
    const cards = list.getAllByRole("link");

    expect(screen.getByText(messages.showcase.description)).toBeVisible();
    expect(cards).toHaveLength(3);
    expect(cards[0]).toHaveTextContent("08:42");
    expect(cards[1]).toHaveAttribute("href", "/spojeni/s-prestupem");
    expect(cards[2]).toHaveTextContent("09:30");
  });

  it("shows intermediate stops, transfer time and unavailable detail actions", async () => {
    render(
      await DetailPage({ params: Promise.resolve({ id: "s-prestupem" }) }),
    );
    const timeline = screen.getByRole("region", { name: "Průběh cesty" });

    expect(timeline).toHaveTextContent("Vrbenské louky");
    expect(timeline).toHaveTextContent("Brána u Jasanů");
    expect(timeline).toHaveTextContent("Přestup · 14 min");
    expect(timeline).toHaveTextContent("13:48");
    expect(screen.getByRole("link", { name: "Zpět" })).toHaveAttribute(
      "href",
      "/spojeni",
    );
    expect(
      screen.getByRole("button", { name: "Uložit spojení" }),
    ).toBeDisabled();
  });
});

describe("personal preview", () => {
  it("labels the fictional profile and keeps account tools unavailable", () => {
    render(<PersonalPage />);
    expect(screen.getByRole("heading", { name: "Nastavení" })).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Informace o CEDIS" }),
    ).toHaveAttribute("href", "/o-cedis");
    expect(
      screen.queryByRole("button", { name: /Platební metody/ }),
    ).not.toBeInTheDocument();
  });

  it("clears the temporary theme transition after a change", async () => {
    render(<PersonalPage />);
    fireEvent.click(screen.getByRole("button", { name: "Tmavý režim" }));
    expect(document.documentElement).toHaveClass("theme-transitioning");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(document.documentElement).not.toHaveClass("theme-transitioning");
  });

  it("switches from the reference's dark theme to light and saves both choices", () => {
    render(<PersonalPage />);
    fireEvent.click(screen.getByText("Nastavení"));
    const toggle = screen.getByRole("button", { name: "Tmavý režim" });

    expect(toggle).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem(themeStorageKey)).toBe("light");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(localStorage.getItem(themeStorageKey)).toBe("dark");
  });
});
