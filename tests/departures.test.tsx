import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import DeparturesPage from "../src/app/odjezdy/page";

it("shows scheduled fictional departures from the selected stop", async () => {
  render(
    await DeparturesPage({
      searchParams: Promise.resolve({
        stop: "stop:HRA",
        date: "2026-12-03",
        time: "08:00",
      }),
    }),
  );
  expect(screen.getByRole("heading", { name: "Hrádek" })).toBeVisible();
  expect(screen.getByText(/fiktivní demonstrační data/)).toBeVisible();
  const rows = within(screen.getByRole("list")).getAllByRole("listitem");
  expect(rows.length).toBeGreaterThan(0);
  expect(rows[0]).toHaveTextContent(/R-101|B-/);
});
