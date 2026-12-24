import type { JSX } from "solid-js";
import { accountMarkOf } from "./bank-order";
import type { BankTileData } from "./bank-tile-types";

/** Stripe's own mark in an account's square, the same drawing the Stripe account page uses. */
export function StripeMark(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
      <path d="M7.34 5.95c0-.58.48-.8 1.27-.8 1.13 0 2.57.34 3.7.96V2.62C11.07 2.13 9.85 1.94 8.6 1.94 5.58 1.94 3.57 3.52 3.57 6.15c0 4.1 5.65 3.45 5.65 5.22 0 .68-.6.9-1.43.9-1.24 0-2.82-.51-4.08-1.2v3.54c1.39.6 2.8.85 4.08.85 3.1 0 5.23-1.53 5.23-4.2 0-4.43-5.68-3.64-5.68-5.31z" />
    </svg>
  );
}

/** Ramp's geometric upward-curve mark for Ramp corporate cards. */
function RampMark(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true">
      <path d="M11.6 2.2c0 4.8-3.4 8.5-8.4 9.5v2.1h9.6V2.2h-1.2zm-1.6 0H3.2v1.6h5.1c-.9 2.6-2.9 4.5-5.1 5.3v1.6c4-.9 6.8-4 6.8-8.5z" />
    </svg>
  );
}

/** Crisp architectural bank columns mark for checking and operating cash accounts. */
function BankMark(): JSX.Element {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="square"
      aria-hidden="true"
    >
      <path d="M2 6.5L8 2.5L14 6.5" />
      <path d="M2 13.5H14" />
      <path d="M4.5 7.5V11.5M8 7.5V11.5M11.5 7.5V11.5" />
    </svg>
  );
}

/** Crisp geometric vault dial mark for savings, reserve, and treasury accounts. */
function VaultMark(): JSX.Element {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="square"
      aria-hidden="true"
    >
      <rect x="2.5" y="2.5" width="11" height="11" />
      <circle cx="8" cy="8" r="2.25" />
      <path d="M8 5.75V4.25M8 11.75V10.25M10.25 8H11.75M4.25 8H5.75" />
    </svg>
  );
}

/** Crisp geometric credit card mark for corporate and business cards. */
function CardMark(): JSX.Element {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="square"
      aria-hidden="true"
    >
      <rect x="1.75" y="3.75" width="12.5" height="8.5" />
      <path d="M2 6.75H14" />
      <path d="M4.25 9.75H7.25" />
    </svg>
  );
}

/** Sharp square Swiss Polarity mark rendered beside every bank, card, and payment account. */
export function AccountMark(props: {
  tile: Pick<BankTileData, "kind" | "name">;
  class: string;
}): JSX.Element {
  const spec = () => accountMarkOf(props.tile);
  return (
    <span
      class={`rt-acct-mark ${props.class}`}
      data-mark-variant={spec().variant}
      data-glyph={spec().glyph}
      aria-hidden="true"
    >
      {spec().glyph === "stripe" ? (
        <StripeMark />
      ) : spec().glyph === "ramp" ? (
        <RampMark />
      ) : spec().glyph === "vault" ? (
        <VaultMark />
      ) : spec().glyph === "card" ? (
        <CardMark />
      ) : (
        <BankMark />
      )}
    </span>
  );
}
