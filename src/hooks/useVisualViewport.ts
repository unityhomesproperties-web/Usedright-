import { useEffect, useState } from 'react';

export interface VisualViewportState {
  height: number | null;
  offsetTop: number;
  isKeyboardOpen: boolean;
}

const KEYBOARD_HEIGHT_THRESHOLD_PX = 120;

/**
 * Tracks window.visualViewport height and offsetTop so fixed full-screen
 * mobile chats resize cleanly above iOS Safari and Android software keyboards.
 */
export function useVisualViewport(enabled: boolean): VisualViewportState {
  const [state, setState] = useState<VisualViewportState>({
    height: null,
    offsetTop: 0,
    isKeyboardOpen: false,
  });

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      setState({ height: null, offsetTop: 0, isKeyboardOpen: false });
      return;
    }

    let baselineHeight = window.innerHeight;

    const update = () => {
      const vv = window.visualViewport;
      const layoutHeight = window.innerHeight;
      if (!vv) {
        setState({
          height: layoutHeight,
          offsetTop: 0,
          isKeyboardOpen: false,
        });
        return;
      }

      // Reset baseline when orientation changes or layout height grows
      if (layoutHeight > baselineHeight) {
        baselineHeight = layoutHeight;
      }

      const visibleHeight = Math.round(vv.height);
      const offsetTop = Math.max(0, Math.round(vv.offsetTop));
      const heightDrop = Math.max(layoutHeight, baselineHeight) - visibleHeight;
      const isKeyboardOpen = heightDrop > KEYBOARD_HEIGHT_THRESHOLD_PX;

      setState({
        height: visibleHeight,
        offsetTop,
        isKeyboardOpen,
      });
    };

    update();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);

    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, [enabled]);

  return state;
}
