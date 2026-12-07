const MONEY_PATTERN = /^(?:0|[1-9]\d{0,10})(?:\.\d{1,2})?$/;
const RATE_PATTERN = /^(?:0|[1-9]\d{0,7})(?:\.\d{1,4})?$/;
const RATE_SCALE = 1_000_000n;

export function toCents(value) {
  const text = String(value);
  if (!MONEY_PATTERN.test(text)) {
    throw new RangeError("Money values must have at most two decimal places.");
  }
  const [whole, fraction = ""] = text.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

export function fromCents(cents) {
  const value = BigInt(cents);
  return `${value / 100n}.${String(value % 100n).padStart(2, "0")}`;
}

export function percentageToRateMicros(value) {
  const text = String(value);
  if (!RATE_PATTERN.test(text)) {
    throw new RangeError("Rates must have at most four decimal places.");
  }
  const [whole, fraction = ""] = text.split(".");
  const percentTenThousandths =
    BigInt(whole) * 10_000n + BigInt(fraction.padEnd(4, "0"));
  return percentTenThousandths;
}

export function rateMicrosToPercentage(value) {
  const micros = BigInt(value);
  const whole = micros / 10_000n;
  const fraction = String(micros % 10_000n).padStart(4, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

export function calculateTotalCents(basePrice, rateMicros, installmentCount) {
  const baseCents = BigInt(basePrice);
  const rate = BigInt(rateMicros);
  const count = BigInt(installmentCount);
  if (baseCents < 0n || rate < 0n || count < 1n) {
    throw new RangeError("A financial plan requires non-negative values and at least one installment.");
  }
  const numerator = baseCents * (RATE_SCALE + rate * count);
  return (numerator + RATE_SCALE / 2n) / RATE_SCALE;
}

export function distributeCents(totalCents, installmentCount) {
  const total = BigInt(totalCents);
  if (!Number.isInteger(installmentCount) || installmentCount < 1 || total < 0n) {
    throw new RangeError("A financial plan requires a non-negative total and at least one installment.");
  }
  const count = BigInt(installmentCount);
  const regularAmount = total / count;
  const finalAmount = total - regularAmount * (count - 1n);
  return [
    ...Array(installmentCount - 1).fill(regularAmount).map(fromCents),
    fromCents(finalAmount),
  ];
}
