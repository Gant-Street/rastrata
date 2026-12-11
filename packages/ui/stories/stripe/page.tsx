import type { ComponentProps, JSX } from "solid-js";
import { userEvent, within } from "storybook/test";
import { Button, PageHeader, RowMenu, StripeBlock, stripeWords as words } from "../../src";
import { accounts, rolesFromChart } from "./fixtures";
import { Frame } from "./frame";

const noop = () => undefined;

/** The Stripe page as the application composes it: the title, and once connected the description, Sync now and the
 * page's menu; then what is there to show. A story sends nothing. */
export function StripePage(props: {
  connected?: boolean;
  /** Where the service holds the key: the menu can change it. */
  keyHeld?: boolean;
  syncing?: boolean;
  dir?: "rtl" | "ltr";
  children: JSX.Element;
}) {
  return (
    <Frame dir={props.dir ?? "ltr"}>
      <PageHeader
        titleId="story-stripe-title"
        title={words.title}
        description={props.connected ? words.lead : undefined}
        actions={
          props.connected ? (
            <div class="rt-stripe-head-actions">
              <Button
                variant="secondary"
                label={words.syncNow}
                pendingLabel={words.syncing}
                pending={props.syncing ?? false}
                onClick={noop}
              />
              <RowMenu
                id="rt-stripe-page-actions"
                label={words.actionsLabel}
                actions={[
                  ...(props.keyHeld ? [{ id: "key", label: words.changeKey, onSelect: noop }] : []),
                  { id: "start", label: words.changeStartDate, onSelect: noop },
                  { id: "disconnect", label: words.disconnect, onSelect: noop },
                ]}
              />
            </div>
          ) : undefined
        }
      />
      {props.children}
    </Frame>
  );
}

type BlockProps = ComponentProps<typeof StripeBlock>;

/** The connected block with made-up figures, any of them replaced. */
export function Block(props: Partial<BlockProps>) {
  return (
    <StripeBlock
      name="Willow Lane Goods"
      dateline="Updated today at 6:27 PM"
      currency="USD"
      balance="81.40"
      review={{ count: 3, href: "#review" }}
      roles={rolesFromChart}
      accounts={accounts}
      salesTax="stripe"
      accountHref={(id) => `#account-${id}`}
      onChangeAccount={noop}
      onViewPayouts={noop}
      {...props}
    />
  );
}

/** Opens the menu of one row and chooses Change account in books: the change in place. */
export async function changeOne(canvasElement: HTMLElement, row: string) {
  const page = within(canvasElement.ownerDocument.body);
  await userEvent.click(page.getByRole("button", { name: words.rowActions(row) }));
  await userEvent.click(await page.findByRole("menuitem", { name: words.changeAccount }));
}
