/**
 * Pure spatial hit-test for Parallel Coordinates polylines.
 * Finds the active record index whose interpolated segment at `mx` is closest to `my`
 * within `tolerancePx`, or `-1` if no active polyline is within tolerance.
 */
export function hitTestPcpPolyline(params: {
  mx: number;
  my: number;
  plotW: number;
  plotH: number;
  numAxes: number;
  recordCount: number;
  xPositions: ArrayLike<number>;
  yCoords: Float32Array;
  mask: Uint8Array;
  tolerancePx?: number;
}): number {
  const {
    mx,
    my,
    plotW,
    plotH,
    numAxes,
    recordCount,
    xPositions,
    yCoords,
    mask,
    tolerancePx = 11,
  } = params;

  if (mx < 0 || mx > plotW || my < 0 || my > plotH || recordCount === 0 || numAxes < 2) {
    return -1;
  }

  let segIdx = 0;
  for (let a = 0; a < numAxes - 1; a += 1) {
    if (mx >= xPositions[a]! && mx <= xPositions[a + 1]!) {
      segIdx = a;
      break;
    }
  }
  const x0 = xPositions[segIdx]!;
  const x1 = xPositions[segIdx + 1]!;
  const t = x1 > x0 ? (mx - x0) / (x1 - x0) : 0;

  let bestIdx = -1;
  let bestDist = tolerancePx;

  for (let i = 0; i < recordCount; i += 1) {
    if (mask[i] !== 1) continue;
    const offset = i * numAxes;
    const y0 = yCoords[offset + segIdx]!;
    const y1 = yCoords[offset + segIdx + 1]!;
    const lineY = y0 + t * (y1 - y0);
    const dist = Math.abs(my - lineY);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }

  return bestIdx;
}
