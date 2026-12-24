import type { JSX } from "solid-js";

/** Stripe's mark, drawn in the square where a bank shows its first letter: on Settings, Stripe and on Banks and cards. */
export function StripeMark(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
      <path d="M7.34 5.95c0-.58.48-.8 1.27-.8 1.13 0 2.57.34 3.7.96V2.62C11.07 2.13 9.85 1.94 8.6 1.94 5.58 1.94 3.57 3.52 3.57 6.15c0 4.1 5.65 3.45 5.65 5.22 0 .68-.6.9-1.43.9-1.24 0-2.82-.51-4.08-1.2v3.54c1.39.6 2.8.85 4.08.85 3.1 0 5.23-1.53 5.23-4.2 0-4.43-5.68-3.64-5.68-5.31z" />
    </svg>
  );
}
