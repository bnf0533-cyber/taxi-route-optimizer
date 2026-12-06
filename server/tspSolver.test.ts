import { describe, expect, it } from 'vitest';
import { solveTspPath } from './tspSolver';

describe('solveTspPath', () => {
  it('finds exact optimal order for open-ended drop-off route (asymmetric traffic)', () => {
    // Nodes: 0 (start), 1, 2, 3
    // Optimal path: 0 -> 2 (5) -> 1 (4) -> 3 (6) = 15
    // Original path: 0 -> 1 (20) -> 2 (10) -> 3 (25) = 55
    const matrix = [
      [0, 20, 5, 30],
      [25, 0, 10, 6],
      [15, 4, 0, 25],
      [30, 12, 18, 0],
    ];

    const result = solveTspPath(matrix, { startIndex: 0 });
    expect(result.algorithm).toBe('exact-dp');
    expect(result.order).toEqual([0, 2, 1, 3]);
    expect(result.totalCost).toBe(15);
    expect(result.originalCost).toBe(55);
    expect(result.savedCost).toBe(40);
  });

  it('respects fixed end destination for pickup-to-airport route', () => {
    // Nodes: 0 (start), 1, 2, 3 (fixed end)
    // Only two possible paths:
    // 0 -> 1 -> 2 -> 3 = 10 + 20 + 5 = 35
    // 0 -> 2 -> 1 -> 3 = 8 + 7 + 6 = 21
    const matrix = [
      [0, 10, 8, 50],
      [10, 0, 20, 6],
      [8, 7, 0, 5],
      [50, 6, 5, 0],
    ];

    const result = solveTspPath(matrix, { startIndex: 0, endIndex: 3 });
    expect(result.order).toEqual([0, 2, 1, 3]);
    expect(result.totalCost).toBe(21);
    expect(result.originalCost).toBe(35);
    expect(result.savedCost).toBe(14);
  });

  it('handles trivial 1-stop route gracefully', () => {
    const matrix = [
      [0, 12],
      [14, 0],
    ];
    const result = solveTspPath(matrix, { startIndex: 0 });
    expect(result.algorithm).toBe('trivial');
    expect(result.order).toEqual([0, 1]);
    expect(result.totalCost).toBe(12);
    expect(result.savedCost).toBe(0);
  });

  it('optimizes large (>13 waypoints) routes with 2-opt without worsening original order', () => {
    // 16 nodes on a 1D line, shuffled in input
    const coords = [0, 15, 3, 12, 6, 9, 1, 14, 4, 11, 7, 10, 2, 13, 5, 8];
    const n = coords.length;
    const matrix = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => Math.abs(coords[i] - coords[j]))
    );

    const result = solveTspPath(matrix, { startIndex: 0 });
    expect(result.algorithm).toBe('two-opt');
    expect(result.order[0]).toBe(0);
    expect(new Set(result.order).size).toBe(n);
    expect(result.totalCost).toBeLessThan(result.originalCost);
    expect(result.savedCost).toBeGreaterThan(0);
  });
});
