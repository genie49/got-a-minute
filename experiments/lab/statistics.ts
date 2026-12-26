/** 씨앗이 같으면 늘 같은 순서로 나오는 0 이상 1 미만의 수예요. */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function variance(values: number[]): number {
  const middle = mean(values);
  return values.reduce((sum, value) => sum + (value - middle) ** 2, 0) / (values.length - 1);
}

export function correlation(one: number[], other: number[]): number {
  const [a, b] = [mean(one), mean(other)];
  const together = one.reduce(
    (sum, value, index) => sum + (value - a) * ((other[index] ?? 0) - b),
    0,
  );
  return together / (one.length - 1) / Math.sqrt(variance(one) * variance(other));
}

/** 순서가 있는 등급이 얼마나 맞는지예요. 1이면 똑같고, 많이 어긋날수록 크게 깎아요. */
export function weightedKappa(actual: number[], guessed: number[]): number {
  let apart = 0;
  let byChance = 0;
  for (const [index, level] of actual.entries()) {
    apart += (level - (guessed[index] ?? 0)) ** 2;
    for (const guess of guessed) byChance += (level - guess) ** 2;
  }
  return 1 - apart / (byChance / guessed.length);
}

export interface Linear {
  base: number;
  weights: number[];
}

/** 무게를 준 능선 회귀예요. 칸마다 크기가 달라도 되게 안에서 맞춰요. */
export function ridge(rows: number[][], target: number[], weight: number[], penalty = 3): Linear {
  const total = weight.reduce((sum, value) => sum + value, 0);
  const average = (pick: (row: number) => number) =>
    rows.reduce((sum, _, row) => sum + (weight[row] ?? 0) * pick(row), 0) / total;
  const columns = (rows[0] ?? []).map((_, column) => {
    const middle = average((row) => rows[row]?.[column] ?? 0);
    const spread = Math.sqrt(average((row) => ((rows[row]?.[column] ?? 0) - middle) ** 2)) || 1;
    return { middle, spread };
  });
  const middle = average((row) => target[row] ?? 0);
  const scaled = rows.map((row) =>
    columns.map((column, index) => ((row[index] ?? 0) - column.middle) / column.spread),
  );
  const matrix = columns.map((_, i) =>
    columns.map(
      (_, j) =>
        average((row) => (scaled[row]?.[i] ?? 0) * (scaled[row]?.[j] ?? 0)) +
        (i === j ? penalty / rows.length : 0),
    ),
  );
  const right = columns.map((_, i) =>
    average((row) => (scaled[row]?.[i] ?? 0) * ((target[row] ?? 0) - middle)),
  );
  const solved = solve(matrix, right);
  const weights = solved.map((value, index) => value / (columns[index]?.spread ?? 1));
  const base =
    middle - weights.reduce((sum, w, index) => sum + w * (columns[index]?.middle ?? 0), 0);
  return { base, weights };
}

export function predict({ base, weights }: Linear, row: number[]): number {
  return weights.reduce((sum, weight, index) => sum + weight * (row[index] ?? 0), base);
}

function solve(matrix: number[][], right: number[]): number[] {
  const rows = matrix.map((row, index) => [...row, right[index] ?? 0]);
  const size = rows.length;
  for (let pivot = 0; pivot < size; pivot += 1) {
    const best = rows.slice(pivot).reduce((top, row, index) => {
      return Math.abs(row[pivot] ?? 0) > Math.abs(rows[top]?.[pivot] ?? 0) ? pivot + index : top;
    }, pivot);
    [rows[pivot], rows[best]] = [rows[best] ?? [], rows[pivot] ?? []];
    const lead = rows[pivot] ?? [];
    for (const [index, row] of rows.entries()) {
      if (index === pivot) continue;
      const times = (row[pivot] ?? 0) / (lead[pivot] ?? 1);
      for (let column = pivot; column <= size; column += 1) {
        row[column] = (row[column] ?? 0) - times * (lead[column] ?? 0);
      }
    }
  }
  return rows.map((row, index) => (row[size] ?? 0) / (row[index] ?? 1));
}
