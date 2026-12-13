import { useEffect, useState, type RefObject } from 'react';
import { observeContainerSize } from './canvasUtils';

export interface ContainerSize {
  readonly width: number;
  readonly height: number;
}

/** Subscribes to container ResizeObserver updates with rounded pixel dimensions. */
export function useContainerSize(ref: RefObject<HTMLElement | null>): ContainerSize {
  const [size, setSize] = useState<ContainerSize>({ width: 0, height: 0 });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return observeContainerSize(el, (width, height) => {
      setSize({ width, height });
    });
  }, [ref]);

  return size;
}
