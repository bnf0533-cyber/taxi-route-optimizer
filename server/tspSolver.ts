export interface TspOptions {
  /** Index of the fixed starting node (default 0) */
  startIndex: number;
  /** Optional index of a fixed ending node. If omitted, the route ends at whichever stop minimizes total cost. */
  endIndex?: number;
}

export interface TspResult {
  /** Ordered indices of all nodes from start to end */
  order: number[];
  /** Total cost of the optimized order */
  totalCost: number;
  /** Total cost of the original input order (0, 1, ..., n-1) */
  originalCost: number;
  /** Cost saved compared to original order (>= 0) */
  savedCost: number;
  /** Algorithm used */
  algorithm: 'exact-dp' | 'two-opt' | 'trivial';
}

const INF = 1e15;

export function calculatePathCost(matrix: number[][], order: number[]): number {
  let total = 0;
  for (let i = 0; i < order.length - 1; i++) {
    const cost = matrix[order[i]]?.[order[i + 1]];
    if (typeof cost !== 'number' || !Number.isFinite(cost)) {
      return INF;
    }
    total += cost;
  }
  return total;
}

/**
 * Exact Held-Karp Dynamic Programming solver for asymmetric TSP path.
 * Supports both fixed-end (start -> waypoints -> end) and open-end (start -> waypoints).
 * Optimal for up to ~13 intermediate waypoints (2^13 * 13 ≈ 106k states -> < 5ms).
 */
function solveHeldKarp(
  matrix: number[][],
  startIndex: number,
  waypoints: number[],
  endIndex?: number
): number[] {
  const k = waypoints.length;
  if (k === 0) {
    return endIndex !== undefined ? [startIndex, endIndex] : [startIndex];
  }

  const size = 1 << k;
  const dp = new Float64Array(size * k).fill(INF);
  const parent = new Int32Array(size * k).fill(-1);

  // Base cases: start -> waypoint[i]
  for (let i = 0; i < k; i++) {
    const mask = 1 << i;
    dp[mask * k + i] = matrix[startIndex][waypoints[i]];
  }

  // Transitions
  for (let mask = 1; mask < size; mask++) {
    for (let last = 0; last < k; last++) {
      if ((mask & (1 << last)) === 0) continue;
      const curCost = dp[mask * k + last];
      if (curCost >= INF) continue;

      const lastNode = waypoints[last];
      for (let next = 0; next < k; next++) {
        if ((mask & (1 << next)) !== 0) continue;
        const nextMask = mask | (1 << next);
        const newCost = curCost + matrix[lastNode][waypoints[next]];
        const idx = nextMask * k + next;
        if (newCost < dp[idx]) {
          dp[idx] = newCost;
          parent[idx] = last;
        }
      }
    }
  }

  // Find best final waypoint
  const fullMask = size - 1;
  let bestLast = 0;
  let bestTotal = INF;

  for (let last = 0; last < k; last++) {
    let cost = dp[fullMask * k + last];
    if (endIndex !== undefined) {
      cost += matrix[waypoints[last]][endIndex];
    }
    if (cost < bestTotal) {
      bestTotal = cost;
      bestLast = last;
    }
  }

  // Reconstruct waypoint sequence
  const reversedWaypoints: number[] = [];
  let mask = fullMask;
  let cur = bestLast;
  while (cur !== -1) {
    reversedWaypoints.push(waypoints[cur]);
    const prev = parent[mask * k + cur];
    mask ^= 1 << cur;
    cur = prev;
  }
  reversedWaypoints.reverse();

  const result = [startIndex, ...reversedWaypoints];
  if (endIndex !== undefined) {
    result.push(endIndex);
  }
  return result;
}

/**
 * Nearest-neighbor heuristic followed by 2-opt local search for larger stop counts (> 13 waypoints).
 */
function solveTwoOpt(
  matrix: number[][],
  startIndex: number,
  waypoints: number[],
  endIndex?: number
): number[] {
  const remaining = new Set(waypoints);
  const path: number[] = [startIndex];

  let current = startIndex;
  while (remaining.size > 0) {
    let nearest = -1;
    let bestCost = INF;
    for (const candidate of remaining) {
      const c = matrix[current][candidate];
      if (c < bestCost) {
        bestCost = c;
        nearest = candidate;
      }
    }
    if (nearest === -1) break;
    path.push(nearest);
    remaining.delete(nearest);
    current = nearest;
  }

  if (endIndex !== undefined) {
    path.push(endIndex);
  }

  // 2-opt improvement (keep index 0 fixed; keep last index fixed if endIndex is specified)
  const lastMutable = endIndex !== undefined ? path.length - 2 : path.length - 1;
  let improved = true;
  let iterations = 0;
  const maxIterations = 250;

  while (improved && iterations < maxIterations) {
    improved = false;
    iterations++;
    const currentBestCost = calculatePathCost(matrix, path);

    for (let i = 1; i <= lastMutable - 1; i++) {
      for (let j = i + 1; j <= lastMutable; j++) {
        // Reverse segment [i..j]
        const candidate = [
          ...path.slice(0, i),
          ...path.slice(i, j + 1).reverse(),
          ...path.slice(j + 1),
        ];
        const candidateCost = calculatePathCost(matrix, candidate);
        if (candidateCost + 1e-6 < currentBestCost) {
          path.splice(0, path.length, ...candidate);
          improved = true;
          break;
        }
      }
      if (improved) break;
    }
  }

  return path;
}

/**
 * Solves the asymmetric shortest-path visit problem for a taxi route.
 * matrix[i][j] is the travel duration (in seconds) from node i to node j.
 */
export function solveTspPath(matrix: number[][], options: TspOptions): TspResult {
  const n = matrix.length;
  const { startIndex, endIndex } = options;

  const originalOrder: number[] = [];
  for (let i = 0; i < n; i++) {
    originalOrder.push(i);
  }

  // Ensure original order reflects startIndex first and endIndex last
  const baseWaypoints: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i !== startIndex && i !== endIndex) {
      baseWaypoints.push(i);
    }
  }
  const canonicalOriginal = [
    startIndex,
    ...baseWaypoints,
    ...(endIndex !== undefined ? [endIndex] : []),
  ];

  const originalCost = calculatePathCost(matrix, canonicalOriginal);

  if (baseWaypoints.length <= 1) {
    return {
      order: canonicalOriginal,
      totalCost: originalCost,
      originalCost,
      savedCost: 0,
      algorithm: 'trivial',
    };
  }

  let order: number[];
  let algorithm: TspResult['algorithm'];

  if (baseWaypoints.length <= 13) {
    order = solveHeldKarp(matrix, startIndex, baseWaypoints, endIndex);
    algorithm = 'exact-dp';
  } else {
    order = solveTwoOpt(matrix, startIndex, baseWaypoints, endIndex);
    algorithm = 'two-opt';
  }

  let totalCost = calculatePathCost(matrix, order);

  // Never return a worse route than the original order
  if (totalCost >= originalCost) {
    order = canonicalOriginal;
    totalCost = originalCost;
  }

  return {
    order,
    totalCost,
    originalCost,
    savedCost: Math.max(0, originalCost - totalCost),
    algorithm,
  };
}
