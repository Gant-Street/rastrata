/** Make the account a kind of Stripe money goes into when the person asks for a new one: the way the New account
 * drawer makes one (a prepared plan, its commit, then the account's tags), with the plain name Rastrata would give
 * it. Making an account is configuration and books nothing. Where the money goes is then set with `stripe.configure`,
 * which is the caller's to send. */
import type { ApplicationOutputs } from "@rastrata/application/client-contracts";
import {
  type NewAccountValues,
  newAccountRequest,
  STRIPE_ROLE_KINDS,
  type StripeRoleKey,
  stripeNewAccountNames,
  suggestCode,
} from "@rastrata/ui";
import { ApplicationRequestError, type BrowserApplicationClient } from "../../application-client";

type AccountList = ApplicationOutputs["accounts.list"];
type AccountRow = AccountList["accounts"][number];

const FAILED = "The account could not be made.";

/** The account to make for a kind of Stripe money: its plain name, the first kind it may be, the next free code of
 * that kind, and the tags that make the books treat it as Stripe's (the role key, unless another account carries it
 * already, and cash for the balance and the payouts on the way). Pure. */
export function newStripeAccount(
  accounts: readonly AccountRow[],
  role: StripeRoleKey,
  effectiveOn: string,
): {
  values: NewAccountValues;
  tags: { cashFlowClass?: "cash" | "operating"; roleKey?: StripeRoleKey };
} {
  const kind = STRIPE_ROLE_KINDS[role][0] as NewAccountValues["kind"];
  const keyTaken = accounts.some((account) => account.tags?.roleKey === role);
  const cashFlowClass =
    role === "stripe.balance" || role === "payouts.in-transit"
      ? ("cash" as const)
      : role === "tax.sales"
        ? ("operating" as const)
        : undefined;
  return {
    values: {
      name: stripeNewAccountNames[role],
      kind,
      code: suggestCode(accounts, kind),
      parentId: "",
      effectiveOn,
      cashFlowClass: "",
      taxLine: "",
    },
    tags: {
      ...(cashFlowClass ? { cashFlowClass } : {}),
      ...(keyTaken ? {} : { roleKey: role }),
    },
  };
}

export async function createStripeAccount(
  client: BrowserApplicationClient,
  chart: AccountList,
  role: StripeRoleKey,
  workflow: string,
): Promise<AccountRow> {
  const { values, tags } = newStripeAccount(chart.accounts, role, chart.suggestedEffectiveOn);
  const plan = await client.write(
    "accounts.prepareCreate",
    newAccountRequest(values),
    `${workflow}:prepare`,
  );
  if (!plan.valid) throw new Error(plan.diagnostics.join(" ") || FAILED);
  const receipt = await client.write(
    "operations.commit",
    { planId: plan.planId, planHash: plan.planHash },
    `${workflow}:commit`,
  );
  if (receipt.disposition !== "committed") throw new Error(receipt.diagnostics.join(" ") || FAILED);
  const list = await client.read("accounts.list", {}, { fresh: true });
  const code = values.code.toLowerCase();
  const account = list.accounts.find((row) => row.code.toLowerCase() === code);
  if (!account) throw new Error("The account was made, but it could not be found in the chart.");
  if (Object.keys(tags).length > 0) {
    try {
      await client.write(
        "accounts.setTags",
        { accountId: account.id, effectiveOn: values.effectiveOn, tags },
        `${workflow}:tags`,
      );
    } catch (cause) {
      // Another account took the role key meanwhile: the Stripe settings name this one all the same.
      if (
        !(cause instanceof ApplicationRequestError) ||
        cause.code !== "role_key_in_use" ||
        !tags.roleKey
      )
        throw cause;
      const { roleKey: _taken, ...rest } = tags;
      if (Object.keys(rest).length > 0)
        await client.write(
          "accounts.setTags",
          { accountId: account.id, effectiveOn: values.effectiveOn, tags: rest },
          `${workflow}:tags-only`,
        );
    }
  }
  return account;
}
