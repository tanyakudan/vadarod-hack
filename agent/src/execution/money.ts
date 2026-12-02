//баг 9, точная денежная арифметика без IEEE 754 float (масштаб NUMERIC(19,4), minor units и banker's rounding)
import { z } from 'zod';

const SCALE = 10_000n;

export class DecimalMoney {
  //храним значение в десятитысячных долях (NUMERIC(19,4))
  readonly scaled: bigint;

  constructor(scaled: bigint) {
    this.scaled = scaled;
  }

  static parse(value: string | number): DecimalMoney {
    const raw = typeof value === 'number' ? value.toString() : value.trim();
    if (!/^-?\d+(?:\.\d+)?$/.test(raw)) {
      throw new Error(`Некорректная денежная сумма: ${raw}`);
    }
    const negative = raw.startsWith('-');
    const unsigned = negative ? raw.slice(1) : raw;
    const [intPart = '0', fracPart = ''] = unsigned.split('.');
    const paddedFrac = fracPart.padEnd(4, '0').slice(0, 4);
    const scaled = BigInt(intPart) * SCALE + BigInt(paddedFrac);
    return new DecimalMoney(negative ? -scaled : scaled);
  }

  add(other: DecimalMoney): DecimalMoney {
    return new DecimalMoney(this.scaled + other.scaled);
  }

  subtract(other: DecimalMoney): DecimalMoney {
    return new DecimalMoney(this.scaled - other.scaled);
  }

  //конвертация в копейки (minor units, integer) с banker's rounding
  toMinorUnits(): number {
    const rounded = divideRoundHalfEven(this.scaled, 100n);
    return Number(rounded);
  }

  //строковая сериализация для JSON ("100.50")
  toJsonString(): string {
    const minor = divideRoundHalfEven(this.scaled, 100n);
    const neg = minor < 0n;
    const abs = neg ? -minor : minor;
    const intPart = abs / 100n;
    const fracPart = (abs % 100n).toString().padStart(2, '0');
    return `${neg ? '-' : ''}${intPart.toString()}.${fracPart}`;
  }
}

//banker's rounding (ROUND_HALF_EVEN) для целочисленного деления BigInt
export function divideRoundHalfEven(numerator: bigint, divisor: bigint): bigint {
  const neg = numerator < 0n;
  const absNum = neg ? -numerator : numerator;
  const q = absNum / divisor;
  const r = absNum % divisor;
  const twiceR = r * 2n;

  let rounded = q;
  if (twiceR > divisor) {
    rounded = q + 1n;
  } else if (twiceR === divisor && q % 2n === 1n) {
    rounded = q + 1n;
  }
  return neg ? -rounded : rounded;
}

//округление десятичной строки по правилу banker's rounding до указанного числа знаков
export function bankersRound(value: string | number, decimals = 0): string {
  const money = DecimalMoney.parse(value);
  const factor = BigInt(10 ** (4 - decimals));
  const rounded = divideRoundHalfEven(money.scaled, factor);
  if (decimals === 0) return rounded.toString();
  const neg = rounded < 0n;
  const abs = neg ? -rounded : rounded;
  const div = BigInt(10 ** decimals);
  const intPart = abs / div;
  const fracPart = (abs % div).toString().padStart(decimals, '0');
  return `${neg ? '-' : ''}${intPart.toString()}.${fracPart}`;
}

export const MoneyTransferPayloadSchema = z
  .object({
    amount: z.union([z.string(), z.number()]).transform((v) => DecimalMoney.parse(v)),
    fee: z
      .union([z.string(), z.number()])
      .transform((v) => DecimalMoney.parse(v))
      .optional(),
    currency: z.enum(['BYN', 'USD', 'EUR', 'RUB']),
  })
  .strict();
