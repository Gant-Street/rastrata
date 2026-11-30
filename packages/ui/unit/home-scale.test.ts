import { expect, test } from "bun:test";
import { barHeight, niceStep, niceTop, scaleLines, tallest } from "../src/home-scale";

test("the top of the scale is four easy steps at or above the tallest bar", () => {
  // In cents: 4,170.00 dollars is four steps of 1,500.
  expect(niceStep(4170_00n)).toBe(1500_00n);
  expect(niceTop(4170_00n)).toBe(6000_00n);
  expect(niceTop(1000_00n)).toBe(1000_00n);
  expect(niceTop(1000_01n)).toBe(1200_00n);
  expect(niceTop(2600_00n)).toBe(3200_00n);
  expect(niceTop(5500_00n)).toBe(6000_00n);
  expect(niceTop(7900_00n)).toBe(8000_00n);
  expect(niceTop(8100_00n)).toBe(10000_00n);
  expect(niceTop(123456_78n)).toBe(160000_00n);
  expect(niceTop(9_00n)).toBe(12_00n);
});

test("a figure is rounded up to a whole dollar for the scale, and nothing draws a step of a dollar", () => {
  expect(niceStep(0n)).toBe(100n);
  expect(niceTop(0n)).toBe(400n);
  expect(niceTop(1n)).toBe(400n);
  expect(niceTop(401n)).toBe(800n);
});

test("every line of the grid is a whole dollar, and the tallest bar fills at least three fifths", () => {
  for (let dollars = 1n; dollars <= 250_000n; dollars = dollars * 3n + 7n) {
    const cents = dollars * 100n + 37n;
    const top = niceTop(cents);
    expect(top >= cents).toBe(true);
    expect(cents * 5n >= top * 3n || top <= 400n).toBe(true);
    for (const line of scaleLines(top)) expect(line % 100n).toBe(0n);
  }
});

test("the grid has five lines, from zero to the top in four equal steps", () => {
  expect(scaleLines(8000_00n)).toEqual([0n, 2000_00n, 4000_00n, 6000_00n, 8000_00n]);
  expect(scaleLines(6000_00n)).toEqual([0n, 1500_00n, 3000_00n, 4500_00n, 6000_00n]);
});

test("a bar's height is its share of the top, to a tenth of a percent, and exact", () => {
  expect(barHeight("2500.00", 5000_00n)).toBe(50);
  expect(barHeight("4170.00", 5000_00n)).toBe(83.4);
  expect(barHeight("0.01", 5000_00n)).toBe(0);
  expect(barHeight("5000.00", 5000_00n)).toBe(100);
  // Never taller than the plot.
  expect(barHeight("9000.00", 5000_00n)).toBe(100);
});

test("a missing, zero or negative amount has no bar: the table says what it was", () => {
  expect(barHeight(null, 5000_00n)).toBe(0);
  expect(barHeight("0.00", 5000_00n)).toBe(0);
  expect(barHeight("-120.50", 5000_00n)).toBe(0);
});

test("the tallest figure is the largest of any month, in or out, and negatives and gaps count for nothing", () => {
  expect(
    tallest([
      { income: "1200.00", expenses: "300.00" },
      { income: null, expenses: null },
      { income: "-50.00", expenses: "2682.44" },
    ]),
  ).toBe(2682_44n);
  expect(tallest([])).toBe(0n);
  expect(tallest([{ income: "0.00", expenses: "0.00" }])).toBe(0n);
});
