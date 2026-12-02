import { describe, expect, test } from 'vitest';
import { qrMatrix, qrPath } from './qr.ts';

describe('генератор QR-кода', () => {
  test('строит квадратную матрицу с поисковыми узорами для адреса туннеля', () => {
    const url = 'https://vera-demo-bank-show.trycloudflare.com';
    const m = qrMatrix(url);
    expect(m.length).toBeGreaterThanOrEqual(29);
    expect(m[0]?.length).toBe(m.length);
    //левый верхний искатель 7 на 7, углы темные, центр темный
    expect(m[0]?.[0]).toBe(true);
    expect(m[3]?.[3]).toBe(true);
    expect(m[1]?.[1]).toBe(false);
    const { size, d } = qrPath(url);
    expect(size).toBe(m.length);
    expect(d.startsWith('M0 0h1v1h-1z')).toBe(true);
  });
});
