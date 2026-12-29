import { compareCodeUnits } from './hlc.js';

/**
 * Strictly ASCII-ascending base-62 alphabet.
 * '0' (48) .. '9' (57) < 'A' (65) .. 'Z' (90) < 'a' (97) .. 'z' (122)
 */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length; // 62
const ZERO = DIGITS[0]!; // '0'
const SMALLEST_INTEGER = 'A' + ZERO.repeat(26);
const INTEGER_ZERO = 'a0';

function getIntegerLength(head: string): number {
  if (head >= 'a' && head <= 'z') {
    return head.charCodeAt(0) - 'a'.charCodeAt(0) + 2;
  }
  if (head >= 'A' && head <= 'Z') {
    return 'Z'.charCodeAt(0) - head.charCodeAt(0) + 2;
  }
  throw new RangeError(`Invalid fractional index head character: "${head}"`);
}

function validateInteger(intPart: string): void {
  const head = intPart[0];
  if (head === undefined) {
    throw new RangeError('Fractional index integer part cannot be empty');
  }
  if (intPart.length !== getIntegerLength(head)) {
    throw new RangeError(`Invalid fractional index integer part: "${intPart}"`);
  }
}

function getIntegerPart(key: string): string {
  const head = key[0];
  if (head === undefined) {
    throw new RangeError('Fractional index key cannot be empty');
  }
  const intLen = getIntegerLength(head);
  if (intLen > key.length) {
    throw new RangeError(`Truncated fractional index key: "${key}"`);
  }
  return key.slice(0, intLen);
}

function validateOrderKey(key: string): void {
  if (key === SMALLEST_INTEGER) {
    throw new RangeError(`Invalid fractional index key: "${key}"`);
  }
  const intPart = getIntegerPart(key);
  const fracPart = key.slice(intPart.length);
  for (let i = 0; i < intPart.length; i += 1) {
    if (i > 0 && DIGITS.indexOf(intPart[i]!) === -1) {
      throw new RangeError(`Invalid character in fractional index integer part: "${key}"`);
    }
  }
  for (let i = 0; i < fracPart.length; i += 1) {
    if (DIGITS.indexOf(fracPart[i]!) === -1) {
      throw new RangeError(`Invalid character in fractional index fraction part: "${key}"`);
    }
  }
  if (fracPart.endsWith(ZERO)) {
    throw new RangeError(`Fractional index key cannot end with "${ZERO}": "${key}"`);
  }
}

function incrementInteger(intPart: string): string | null {
  validateInteger(intPart);
  const head = intPart[0]!;
  const digs = intPart.slice(1).split('');
  let carry = true;

  for (let i = digs.length - 1; carry && i >= 0; i -= 1) {
    const nextIdx = DIGITS.indexOf(digs[i]!) + 1;
    if (nextIdx === BASE) {
      digs[i] = ZERO;
    } else {
      digs[i] = DIGITS[nextIdx]!;
      carry = false;
    }
  }

  if (!carry) {
    return head + digs.join('');
  }
  if (head === 'Z') {
    return INTEGER_ZERO;
  }
  if (head === 'z') {
    return null;
  }
  const nextHead = String.fromCharCode(head.charCodeAt(0) + 1);
  if (nextHead > 'a') {
    digs.push(ZERO);
  } else {
    digs.pop();
  }
  return nextHead + digs.join('');
}

function decrementInteger(intPart: string): string | null {
  validateInteger(intPart);
  const head = intPart[0]!;
  const digs = intPart.slice(1).split('');
  let borrow = true;

  for (let i = digs.length - 1; borrow && i >= 0; i -= 1) {
    const nextIdx = DIGITS.indexOf(digs[i]!) - 1;
    if (nextIdx === -1) {
      digs[i] = DIGITS[BASE - 1]!;
    } else {
      digs[i] = DIGITS[nextIdx]!;
      borrow = false;
    }
  }

  if (!borrow) {
    return head + digs.join('');
  }
  if (head === 'a') {
    return 'Z' + DIGITS[BASE - 1]!;
  }
  if (head === 'A') {
    return null;
  }
  const prevHead = String.fromCharCode(head.charCodeAt(0) - 1);
  if (prevHead < 'Z') {
    digs.push(DIGITS[BASE - 1]!);
  } else {
    digs.pop();
  }
  return prevHead + digs.join('');
}

/**
 * Computes a lexicographical midpoint string strictly between `a` and `b`
 * where `a` and `b` are fractional suffixes (neither ending in '0').
 */
function midpoint(a: string, b: string | null): string {
  if (b !== null && compareCodeUnits(a, b) >= 0) {
    throw new RangeError(`Expected "${a}" < "${b}" in fractional midpoint`);
  }
  if (a.endsWith(ZERO) || (b !== null && b.endsWith(ZERO))) {
    throw new RangeError('Fractional suffix cannot have trailing zero');
  }

  if (b !== null) {
    let n = 0;
    while ((a[n] ?? ZERO) === b[n]) {
      n += 1;
    }
    if (n > 0) {
      return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
    }
  }

  const digitA = a.length > 0 ? DIGITS.indexOf(a[0]!) : 0;
  const digitB = b !== null && b.length > 0 ? DIGITS.indexOf(b[0]!) : BASE;

  if (digitB - digitA > 1) {
    const midDigit = Math.round(0.5 * (digitA + digitB));
    return DIGITS[midDigit]!;
  }

  if (b !== null && b.length > 1) {
    return b.slice(0, 1);
  }

  return DIGITS[digitA]! + midpoint(a.slice(1), null);
}

export function compareFractionalKeys(a: string, b: string): number {
  return compareCodeUnits(a, b);
}

/**
 * Generates a deterministic fractional key strictly between `lower` and `upper`.
 * Pass `null` for unbounded ends.
 */
export function generateKeyBetween(lower: string | null, upper: string | null): string {
  if (lower !== null) validateOrderKey(lower);
  if (upper !== null) validateOrderKey(upper);
  if (lower !== null && upper !== null && compareCodeUnits(lower, upper) >= 0) {
    throw new RangeError(`Invalid fractional bounds: "${lower}" >= "${upper}"`);
  }

  if (lower === null && upper === null) {
    return INTEGER_ZERO;
  }

  if (lower === null) {
    const upperInt = getIntegerPart(upper!);
    const upperFrac = upper!.slice(upperInt.length);
    if (upperInt === SMALLEST_INTEGER) {
      return upperInt + midpoint('', upperFrac);
    }
    const prevInt = decrementInteger(upperInt);
    if (prevInt !== null && compareCodeUnits(prevInt, upper!) < 0) {
      return prevInt;
    }
    return upperInt + midpoint('', upperFrac);
  }

  if (upper === null) {
    const lowerInt = getIntegerPart(lower);
    const lowerFrac = lower.slice(lowerInt.length);
    const nextInt = incrementInteger(lowerInt);
    if (nextInt !== null) {
      return nextInt;
    }
    return lowerInt + midpoint(lowerFrac, null);
  }

  const lowerInt = getIntegerPart(lower);
  const lowerFrac = lower.slice(lowerInt.length);
  const upperInt = getIntegerPart(upper);
  const upperFrac = upper.slice(upperInt.length);

  if (lowerInt === upperInt) {
    return lowerInt + midpoint(lowerFrac, upperFrac);
  }

  const nextInt = incrementInteger(lowerInt);
  if (nextInt === null) {
    throw new RangeError(`Cannot increment maximum fractional integer: "${lowerInt}"`);
  }
  if (compareCodeUnits(nextInt, upper) < 0) {
    return nextInt;
  }
  return lowerInt + midpoint(lowerFrac, null);
}

/**
 * Generates `count` strictly ascending keys between `lower` and `upper`.
 */
export function generateNKeysBetween(
  lower: string | null,
  upper: string | null,
  count: number,
): string[] {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`Expected non-negative integer count, received ${count}`);
  }
  if (count === 0) return [];
  if (count === 1) return [generateKeyBetween(lower, upper)];

  if (upper === null) {
    let cursor = generateKeyBetween(lower, null);
    const result = [cursor];
    for (let i = 1; i < count; i += 1) {
      cursor = generateKeyBetween(cursor, null);
      result.push(cursor);
    }
    return result;
  }

  if (lower === null) {
    let cursor = generateKeyBetween(null, upper);
    const result = [cursor];
    for (let i = 1; i < count; i += 1) {
      cursor = generateKeyBetween(null, cursor);
      result.push(cursor);
    }
    result.reverse();
    return result;
  }

  const mid = Math.floor(count / 2);
  const midKey = generateKeyBetween(lower, upper);
  return [
    ...generateNKeysBetween(lower, midKey, mid),
    midKey,
    ...generateNKeysBetween(midKey, upper, count - mid - 1),
  ];
}

/**
 * Returns a key strictly greater than all existing keys (or `"a0"` if empty).
 */
export function bringToFront(existingKeys: Iterable<string>): string {
  let maxKey: string | null = null;
  for (const key of existingKeys) {
    if (maxKey === null || compareCodeUnits(key, maxKey) > 0) {
      maxKey = key;
    }
  }
  return generateKeyBetween(maxKey, null);
}

/**
 * Returns a key strictly smaller than all existing keys (or `"a0"` if empty).
 */
export function sendToBack(existingKeys: Iterable<string>): string {
  let minKey: string | null = null;
  for (const key of existingKeys) {
    if (minKey === null || compareCodeUnits(key, minKey) < 0) {
      minKey = key;
    }
  }
  return generateKeyBetween(null, minKey);
}

/**
 * Generates a key between `lower` and `upper`.
 * If concurrent peers produced identical neighbor keys (`lower === upper`),
 * appends a deterministic midpoint suffix so Z-order operations never crash.
 */
export function moveBetween(lower: string | null, upper: string | null): string {
  if (lower !== null && upper !== null && lower === upper) {
    validateOrderKey(lower);
    const intPart = getIntegerPart(lower);
    const fracPart = lower.slice(intPart.length);
    return intPart + midpoint(fracPart, null);
  }
  return generateKeyBetween(lower, upper);
}
