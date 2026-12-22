import { useEffect, useState } from "react";

export const accents = [
  ["Terracotta", "#a9512b"],
  ["Forest", "#3c6149"],
  ["Petrol", "#215062"],
  ["Plum", "#6d4163"],
  ["Slate", "#374552"],
];
const key = "chisel.accent";

// The Android app keeps web storage off, so there the choice lasts until the app closes.
function stored() {
  try {
    const value = window.localStorage?.getItem(key);
    return accents.find(([, color]) => color === value)?.[1];
  } catch {
    return;
  }
}

export function useAccent() {
  const [accent, setAccent] = useState(() => stored() ?? accents[0][1]);
  useEffect(() => {
    const { style } = document.documentElement;
    style.setProperty("--color-accent", accent);
    style.setProperty("--color-accent-pressed", `color-mix(in srgb,${accent} 80%,black)`);
    try {
      window.localStorage?.setItem(key, accent);
    } catch {
      // The color still applies to this page.
    }
  }, [accent]);
  return [accent, setAccent] as const;
}
