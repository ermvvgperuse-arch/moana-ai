import { useEffect } from 'react';
import { X } from 'lucide-react';

interface ImageLightboxProps {
  src: string;
  alt: string;
  onClose: () => void;
}

export function ImageLightbox({ src, alt, onClose }: ImageLightboxProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onClick={onClose}
    >
      <div
        className="relative max-h-[90vh] max-w-[90vw]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close image preview"
          className="absolute -top-11 right-0 inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-sm font-medium text-white hover:bg-white/25 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
          <span>Close</span>
        </button>
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          className="max-h-[82vh] max-w-[90vw] rounded-xl object-contain bg-[#0F1E25]"
        />
        <p className="mt-2 text-center text-xs text-white/80 truncate max-w-[80vw] mx-auto">
          {alt}
        </p>
      </div>
    </div>
  );
}
