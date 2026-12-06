"use client";

import { useSyncExternalStore } from "react";
import { messages } from "../i18n";
import { Icon } from "./icon";
import { themeStorageKey } from "./theme-preference";

const themeChange = "cedis-theme-change";

function subscribe(listener: () => void) {
  window.addEventListener(themeChange, listener);
  return () => window.removeEventListener(themeChange, listener);
}

function isDark() {
  return document.documentElement.dataset.theme !== "light";
}

let transitionTimer: ReturnType<typeof setTimeout> | undefined;

function toggleTheme() {
  const root = document.documentElement;
  root.classList.add("theme-transitioning");
  // Commit the starting colours before changing the theme attributes.
  getComputedStyle(document.body).getPropertyValue("background-color");
  clearTimeout(transitionTimer);
  transitionTimer = setTimeout(
    () => root.classList.remove("theme-transitioning"),
    240,
  );
  const theme = isDark() ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(themeStorageKey, theme);
  } catch {
    // The current page still honors the choice when storage is unavailable.
  }
  window.dispatchEvent(new Event(themeChange));
}

export function ThemeToggle({ settings = false }: { settings?: boolean }) {
  const dark = useSyncExternalStore(subscribe, isDark, () => true);

  return (
    <button
      className={
        settings ? "theme-toggle theme-toggle--settings" : "theme-toggle"
      }
      type="button"
      aria-pressed={dark}
      onClick={toggleTheme}
    >
      <Icon name="theme" />
      <span>{messages.navigation.darkMode}</span>
      {settings && (
        <span className="theme-toggle__state" aria-hidden="true">
          {dark ? "Zapnuto" : "Vypnuto"}
        </span>
      )}
    </button>
  );
}
