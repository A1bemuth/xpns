type Box = { x: number; y: number; width: number; height: number };
export type Row = { amount: Box; timestamp: Box; merchant: Box };

type Raster = Pick<ImageData, "width" | "height" | "data">;

// Half-open runs of rows/columns. Using the actual text bands (not fixed screen
// coordinates or a fixed list pitch) also works when the list is scrolled.
function runs(length: number, active: (i: number) => boolean) {
  const result: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= length; i++) {
    if (i < length && active(i)) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      result.push([start, i]);
      start = -1;
    }
  }
  return result;
}

export function locateRows({ data, width, height }: Raster) {
  // Bybit's Russian, light-theme payment history: only successful payments
  // have green text at the right. Red, grey and missing statuses fail closed.
  const statuses = runs(height, (y) => {
    let count = 0;
    for (let x = Math.floor(width * 0.65); x < width; x++) {
      const i = 4 * (y * width + x);
      const g = data[i + 1];
      if (g > 110 && g - data[i] > 55 && g - data[i + 2] > 22 && ++count >= 4)
        return true;
    }
    return false;
  });

  function ink(y: number, bottom: number, threshold: number) {
    return (x: number) => {
      for (let line = y; line < bottom; line++) {
        const i = 4 * (line * width + x);
        if (Math.max(data[i], data[i + 1], data[i + 2]) < threshold) return true;
      }
      return false;
    };
  }

  const rows: Row[] = [];
  let skipped = 0;
  for (const [y, end] of statuses) {
    const h = end - y; // height of the status glyphs sets the local font scale
    if (h < width * 0.012 || h > width * 0.04) continue;
    const top = Math.floor(y - 2.6 * h);
    const bottom = Math.floor(y - 0.4 * h);
    const lower = end + Math.round(0.6 * h);
    skipped++;
    if (top < 0 || lower > height) continue;

    // Scan from the right: the last wide inter-word gap precedes the value.
    const dark = ink(top, bottom, 110);
    const gap = runs(width, (x) => !dark(x)).filter(
      ([a, b]) => a > 0 && b < width && b - a > h,
    ).at(-1);
    if (!gap || gap[1] < width * 0.5) continue;

    // The grey QR payment label is not English. Isolate its ISO timestamp
    // by the word gap preceding the date, roughly 13 glyph heights from the end.
    const metaTop = y - Math.round(h * 0.22);
    const grey = ink(metaTop, lower, 205);
    const right = Math.floor(width * 0.72);
    const gaps = runs(right, (x) => !grey(x));
    const last = gaps.at(-1);
    if (!last || last[1] !== right) continue;
    const tsEnd = last[0];
    const beforeDate = gaps.find(([a, b]) =>
      b - a > h * 0.3 && tsEnd - b > 11 * h && tsEnd - b < 15 * h,
    );
    if (!beforeDate) continue;
    const tsStart = Math.round((beforeDate[0] + beforeDate[1]) / 2);
    const split = Math.round((gap[0] + gap[1]) / 2);
    const amountStart = gap[1] - Math.floor(h * 0.4);
    rows.push({
      merchant: { x: 0, y: top, width: split, height: bottom - top },
      amount: { x: amountStart, y: top, width: width - amountStart, height: bottom - top },
      timestamp: { x: tsStart, y: metaTop, width: tsEnd - tsStart + 5, height: lower - metaTop },
    });
    skipped--;
  }
  return { rows, skipped };
}
