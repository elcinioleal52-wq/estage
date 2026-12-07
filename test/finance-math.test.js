import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateTotalCents,
  distributeCents,
  fromCents,
  percentageToRateMicros,
  rateMicrosToPercentage,
  toCents,
} from "../src/services/finance-math.js";

test("financial amounts use exact cent conversion", () => {
  assert.equal(toCents("123456789.01"), 12_345_678_901n);
  assert.equal(fromCents(12_345_678_901n), "123456789.01");
  assert.throws(() => toCents("1.001"), RangeError);
});

test("linear installment surcharge is calculated and rounded in cents", () => {
  const rate = percentageToRateMicros("10");
  assert.equal(rate, 100_000n);
  assert.equal(rateMicrosToPercentage(rate), "10");
  assert.equal(calculateTotalCents(toCents("900"), rate, 3), 117_000n);
  assert.equal(calculateTotalCents(toCents("0.05"), 100_000n, 1), 6n);
});

test("installment distribution leaves rounding remainder in the final installment", () => {
  assert.deepEqual(distributeCents(1_000n, 3), ["3.33", "3.33", "3.34"]);
  assert.deepEqual(distributeCents(0n, 3), ["0.00", "0.00", "0.00"]);
  assert.throws(() => distributeCents(100n, 0), RangeError);
});
