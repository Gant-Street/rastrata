/** The words of the Billing page: plain, calm, and the same ones every time. What the page says about how a workspace stands is in billing-controller.ts, where the banner uses it too. */
export const billingWords = {
  title: "Billing",
  description: "Manage your plan, payment method, and invoices.",
  planEyebrow: "Plan",
  loading: "Reading your billing…",
  failed: "Billing could not be read",
  retry: "Try again",
  notHere: "Billing is not here",
  notHereBody: "This page is for a business on the service with accounts.",
  subscribeTitle: "Subscribe",
  subscribeBody: "You pay on Stripe's own page; Rastrata never sees your card.",
  subscribe: (price: string) => `Subscribe, ${price}`,
  opening: "Opening Stripe…",
  manageTitle: "Your subscription",
  manageBody:
    "Change the card, switch between monthly and yearly, see your invoices, or cancel, in Stripe's customer portal.",
  manage: "Manage subscription",
  complimentaryHeadline: "Included in your plan",
  onlyOwner: "The billing owner of this business manages billing.",
};
