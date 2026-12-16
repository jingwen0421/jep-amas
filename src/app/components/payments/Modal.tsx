import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { closeOnBackdrop } from '../../utils/closeOnBackdrop';

// The backdrop + white card chrome was hand-copied identically 5 times
// across the payments pages. Callers keep control of their own header/
// footer layout (they differ enough — bordered header+footer vs. inline
// title — that forcing one shape would change how pages look).
export function Modal({
  maxWidth = 'max-w-2xl',
  scrollable = false,
  onClose,
  children,
}: {
  maxWidth?: string;
  scrollable?: boolean;
  /** Called when the dark background outside the box is clicked. */
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 bg-black/50 modal-overlay z-50 p-4" {...closeOnBackdrop(onClose)}>
      <div
        className={`bg-white rounded-xl ${maxWidth} w-full ${
          scrollable ? 'max-h-[90vh] overflow-auto' : ''
        }`}
      >
        {children}
      </div>
    </div>
  );
}

export function ModalHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="text-xl text-[#284342]">{title}</h2>
      <button onClick={onClose}>
        <X size={20} className="text-[#284342]" />
      </button>
    </div>
  );
}
