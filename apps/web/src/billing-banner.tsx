import { buttonAttrs, Notice } from "@rastrata/ui";
import { Show } from "solid-js";
import { AppLink } from "./app-link";
import type { Banner } from "./billing-controller";

/** Global billing banner under the header: shown on working sub-pages during the final 3 trial days, and everywhere (except Billing) when view-only, past due, or ending. Not a live region. */
export function BillingBanner(props: { readonly banner: Banner | null }) {
  return (
    <Show when={props.banner}>
      {(banner) => (
        <div class="billing-banner">
          <Notice title={banner().title} tone={banner().tone}>
            <div class="billing-banner-inner">
              <div class="billing-banner-copy">
                <span class="billing-banner-title">{banner().title}</span>
                <p class="billing-banner-text">{banner().text}</p>
              </div>
              <div class="billing-banner-action">
                <AppLink
                  {...buttonAttrs({
                    variant: banner().primaryCta ? "primary" : "secondary",
                    size: "sm",
                  })}
                  href="/settings/billing"
                >
                  {banner().link}
                </AppLink>
              </div>
            </div>
          </Notice>
        </div>
      )}
    </Show>
  );
}
