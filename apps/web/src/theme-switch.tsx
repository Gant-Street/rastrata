import { createSignal } from "solid-js";
import { applyTheme, storedTheme, type Theme } from "./theme";

// One choice for the whole page, so everything that shows it (the account menu in the header) agrees whichever was
// pressed. The choice is remembered on this device.
const [theme, setTheme] = createSignal<Theme>(storedTheme());

/** Light, dark, or follow the system: the choice now. */
export const currentTheme = theme;

/** Applies the choice to the page at once and remembers it on this device. */
export function chooseTheme(value: Theme): void {
  applyTheme(value);
  setTheme(value);
}
