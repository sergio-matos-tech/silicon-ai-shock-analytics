import { describe, expect, it } from 'vitest';
import { hitTestPcpPolyline } from './hitTesting';

describe('hitTestPcpPolyline', () => {
  const xPositions = new Float32Array([0, 100, 200]);
  // Two 3-axis polylines:
  // row 0: (0, 20) -> (100, 40) -> (200, 80)
  // row 1: (0, 60) -> (100, 60) -> (200, 20)
  const yCoords = new Float32Array([20, 40, 80, 60, 60, 20]);

  it('selects the nearest active polyline within tolerance and skips masked rows', () => {
    const allActive = new Uint8Array([1, 1]);
    // At mx=50 (t=0.5 between axis 0 and 1): row 0 is at y=30, row 1 is at y=60.
    expect(
      hitTestPcpPolyline({
        mx: 50,
        my: 33,
        plotW: 200,
        plotH: 100,
        numAxes: 3,
        recordCount: 2,
        xPositions,
        yCoords,
        mask: allActive,
      }),
    ).toBe(0);

    // Mask out row 0 -> row 1 is 27px away (> 11px tolerance) -> -1.
    expect(
      hitTestPcpPolyline({
        mx: 50,
        my: 33,
        plotW: 200,
        plotH: 100,
        numAxes: 3,
        recordCount: 2,
        xPositions,
        yCoords,
        mask: new Uint8Array([0, 1]),
      }),
    ).toBe(-1);
  });

  it('returns -1 when cursor is outside plot bounds', () => {
    expect(
      hitTestPcpPolyline({
        mx: -1,
        my: 30,
        plotW: 200,
        plotH: 100,
        numAxes: 3,
        recordCount: 2,
        xPositions,
        yCoords,
        mask: new Uint8Array([1, 1]),
      }),
    ).toBe(-1);
  });
});
