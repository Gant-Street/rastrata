import type { Meta, StoryObj } from "storybook-solidjs-vite";
import {
  BankTileBand,
  type BankTileData,
  formatWeekdayDate,
  HomeKpi,
  type HomeKpiItem,
  HomeStart,
  type HomeStartView,
  homeWords,
  MoneyInOut,
  type MoneyMonthView,
  type NeedRowView,
  NeedsYou,
  PageHeader,
  UiProvider,
} from "../../src";
import { everyKind, links } from "../uxbanking/fixtures";
import { rows, sixMonths, startConnect } from "./fixtures";

/** The whole page, as the web application lays it out: what needs a person, the money in and out, then
 * the accounts (the banking lane's component, read here from its own fixtures). A new book is the start
 * alone. A section with nothing to show is not on the page. */
function Page(props: {
  start?: HomeStartView;
  kpis?: readonly HomeKpiItem[];
  kpiLoading?: boolean;
  needs?: readonly NeedRowView[];
  needsState?: "loading" | "ready";
  months?: readonly MoneyMonthView[];
  moneyState?: "loading" | "ready";
  tiles?: readonly BankTileData[];
  width?: string;
}) {
  return (
    <UiProvider locale="en-US">
      <div class="rt-theme" style={{ "max-width": props.width ?? "76rem", padding: "1rem" }}>
        <div class="rt-today">
          <PageHeader
            size="home"
            title={homeWords.title}
            actions={
              <p class="rt-home-date">
                <time datetime="2026-10-05">{formatWeekdayDate("2026-10-05")}</time>
              </p>
            }
          />
          {props.start ? <HomeStart start={props.start} /> : null}
          {props.kpiLoading || props.kpis ? (
            <HomeKpi items={props.kpis ?? []} loading={props.kpiLoading} />
          ) : null}
          {props.needs ? (
            <div class="rt-home-columns">
              <NeedsYou
                rows={props.needs}
                total={props.needs.length}
                hidden={0}
                state={props.needsState ?? "ready"}
              />
              {props.months || props.moneyState === "loading" ? (
                <MoneyInOut
                  months={props.months ?? []}
                  state={props.moneyState ?? "ready"}
                  cash
                  currency="USD"
                  any={Boolean(props.months)}
                  hideNet={props.kpis?.some((item) => item.id === "profit")}
                />
              ) : null}
            </div>
          ) : null}
          {props.tiles ? (
            <div class="rt-sheet rt-tiles">
              <h2 class="rt-home-heading">{homeWords.tiles.heading}</h2>
              <BankTileBand tiles={props.tiles} links={links} headingLevel={3} />
            </div>
          ) : null}
        </div>
      </div>
    </UiProvider>
  );
}

const meta = {
  title: "Lanes/UXHome/Home",
  component: Page,
  parameters: { layout: "fullscreen", a11y: { test: "error" } },
} satisfies Meta<typeof Page>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A new book: one thing to do, and nothing else on the page. */
export const NewBook: Story = { args: { start: startConnect } };

/** The working day of a book: what needs a person (each row is the link to where it is done), the last six
 * months, and the accounts. */
export const WorkingDay: Story = {
  args: { needs: [rows.review, rows.reconcile, rows.backup], months: sixMonths, tiles: everyKind },
};

/** Transactions have come in and nothing is posted yet: there is no chart to draw, so there is none. */
export const FirstImport: Story = { args: { needs: [rows.review], tiles: everyKind } };

/** Everything is done and nothing needs anyone: no account has anything to review either. */
export const AllQuiet: Story = {
  args: {
    needs: [],
    months: sixMonths,
    tiles: everyKind.map((tile) => ({ ...tile, toReview: 0 })),
  },
};

/** First visit while KPIs and the six-month chart load: heights stay reserved so nothing jumps. */
export const LoadingSummary: Story = {
  args: {
    kpiLoading: true,
    needs: [],
    needsState: "loading",
    moneyState: "loading",
    tiles: everyKind,
  },
};

/** Settled KPI summary matching the exact footprint of LoadingSummary. The strip says the year's net profit,
 * so the chart under it says no net of its own. */
export const WithSummary: Story = {
  args: {
    kpis: [
      {
        id: "cash",
        label: "Cash on hand",
        value: "26729.65",
        note: "2 cash accounts",
        href: "#accounts",
      },
      { id: "revenue", label: "Money in", value: "45094.11", note: "This year", href: "#reports" },
      {
        id: "expenses",
        label: "Money out",
        value: "35256.96",
        note: "This year",
        href: "#reports",
      },
      { id: "profit", label: "Net profit", value: "9837.15", note: "This year", href: "#reports" },
    ],
    needs: [rows.review, rows.closeReady],
    months: sixMonths,
    tiles: everyKind,
  },
};

/** A phone with three figures (no cash account is marked yet): the last spans the row, so no cell is
 * left empty. */
export const ThreeFiguresAtPhoneWidth: Story = {
  args: {
    kpis: [
      { id: "revenue", label: "Money in", value: "45094.11", note: "This year", href: "#reports" },
      {
        id: "expenses",
        label: "Money out",
        value: "35256.96",
        note: "This year",
        href: "#reports",
      },
      { id: "profit", label: "Net profit", value: "9837.15", note: "This year", href: "#reports" },
    ],
    needs: [rows.review],
    months: sixMonths,
    tiles: everyKind,
    width: "24rem",
  },
};

/** A phone: one column; each row of what needs you is its sentence across the row and a chevron. */
export const AtPhoneWidth: Story = {
  args: {
    needs: [rows.review, rows.reconcile, rows.closeReady],
    months: sixMonths,
    tiles: everyKind,
    width: "24rem",
  },
};

/** A new book on a phone. */
export const NewBookAtPhoneWidth: Story = { args: { start: startConnect, width: "22.5rem" } };
