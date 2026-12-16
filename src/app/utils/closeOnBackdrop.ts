import type { MouseEvent } from 'react';

/**
 * Props for a pop-up's dark background so a click outside the white box closes it.
 * It closes only when the press both starts and ends on the background, so selecting
 * text in the form and letting go outside it does not close the pop-up.
 */
export function closeOnBackdrop(onClose: () => void) {
  return {
    onMouseDown: (e: MouseEvent<HTMLElement>) => {
      e.currentTarget.dataset.backdropDown = e.target === e.currentTarget ? '1' : '';
    },
    onClick: (e: MouseEvent<HTMLElement>) => {
      const startedOnBackdrop = e.currentTarget.dataset.backdropDown === '1';
      e.currentTarget.dataset.backdropDown = '';
      if (startedOnBackdrop && e.target === e.currentTarget) onClose();
    },
  };
}
