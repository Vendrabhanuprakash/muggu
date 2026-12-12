import React, {useEffect, useRef, useState} from 'react';
import {Check, RotateCcw, X} from 'lucide-react';
import {CropRect} from '../types/muggu';

interface PhotoCropModalProps {
  imageSrc: string;
  initialCrop: CropRect;
  onApply: (crop: CropRect) => void;
  onClose: () => void;
}

export const PhotoCropModal: React.FC<PhotoCropModalProps> = ({
  imageSrc,
  initialCrop,
  onApply,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [crop, setCrop] = useState<CropRect>(initialCrop);
  const dragStartRef = useRef<{x: number; y: number} | null>(null);

  useEffect(() => {
    setCrop(initialCrop);
  }, [initialCrop]);

  const getRelCoords = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return {x: 0, y: 0};
    const rect = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const pt = getRelCoords(e);
    dragStartRef.current = pt;
    setCrop({x: pt.x, y: pt.y, w: 0.02, h: 0.02});
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const pt = getRelCoords(e);
    const sx = dragStartRef.current.x;
    const sy = dragStartRef.current.y;
    const x = Math.min(sx, pt.x);
    const y = Math.min(sy, pt.y);
    const w = Math.max(0.05, Math.abs(pt.x - sx));
    const h = Math.max(0.05, Math.abs(pt.y - sy));
    setCrop({
      x,
      y,
      w: Math.min(1 - x, w),
      h: Math.min(1 - y, h),
    });
  };

  const handlePointerUp = () => {
    dragStartRef.current = null;
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="bg-[#191614] border border-stone-700 rounded-xl max-w-2xl w-full p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-stone-100">
              Crop Around Your Muggu
            </h3>
            <p className="text-xs text-stone-400 mt-0.5">
              Drag a box around the muggu design to exclude margins, shadows, or stray marks.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close crop dialog"
            className="p-2 rounded-lg text-stone-400 hover:text-stone-100 hover:bg-stone-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex justify-center bg-[#12100E] border border-stone-800 rounded-lg p-3">
          <div
            ref={containerRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className="relative inline-block select-none cursor-crosshair touch-none max-h-[60vh]"
          >
            <img
              src={imageSrc}
              alt="Uploaded muggu for cropping"
              draggable={false}
              className="max-h-[58vh] w-auto block rounded pointer-events-none"
            />
            {/* Darkened outside region */}
            <div
              className="absolute inset-0 bg-black/55 pointer-events-none"
              style={{
                clipPath: `polygon(0% 0%, 0% 100%, ${crop.x * 100}% 100%, ${crop.x * 100}% ${crop.y * 100}%, ${(crop.x + crop.w) * 100}% ${crop.y * 100}%, ${(crop.x + crop.w) * 100}% ${(crop.y + crop.h) * 100}%, ${crop.x * 100}% ${(crop.y + crop.h) * 100}%, ${crop.x * 100}% 100%, 100% 100%, 100% 0%)`,
              }}
            />
            {/* Active crop frame */}
            <div
              className="absolute border-2 border-amber-400 pointer-events-none"
              style={{
                left: `${crop.x * 100}%`,
                top: `${crop.y * 100}%`,
                width: `${crop.w * 100}%`,
                height: `${crop.h * 100}%`,
              }}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setCrop({x: 0, y: 0, w: 1, h: 1})}
            className="py-2 px-3.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-medium text-stone-200 border border-stone-700 flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Full Photo</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="py-2 px-4 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-medium text-stone-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onApply(crop)}
              className="py-2 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Apply Crop</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
