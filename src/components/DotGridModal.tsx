import React, {useMemo, useState} from 'react';
import {Minus, Plus, X} from 'lucide-react';
import {Point} from '../types/muggu';
import {createDiamondDotGrid, createDotGrid} from '../utils/mugguPresets';

interface DotGridModalProps {
  initialSpacing: number;
  onSelectGrid: (dots: Point[], label: string, spacing: number) => void;
  onClose: () => void;
}

const MIN_SPAN = 0.85;
const MAX_SPAN = 2.12;

export const DotGridModal: React.FC<DotGridModalProps> = ({
  initialSpacing,
  onSelectGrid,
  onClose,
}) => {
  const [spacing, setSpacing] = useState<number>(
    Math.min(MAX_SPAN, Math.max(MIN_SPAN, initialSpacing))
  );
  const [customMid, setCustomMid] = useState<number>(4);
  const [customKind, setCustomKind] = useState<'square' | 'diamond-1' | 'diamond-2'>('diamond-1');

  const previewDots = useMemo(() => {
    if (customKind === 'square') {
      return createDotGrid(customMid, spacing);
    }
    if (customKind === 'diamond-1') {
      return createDiamondDotGrid(customMid, 1, 1, spacing);
    }
    const end = customMid % 2 === 0 ? 2 : 1;
    return createDiamondDotGrid(customMid, end, 2, spacing);
  }, [customMid, customKind, spacing]);

  const applyCustom = () => {
    if (customKind === 'square') {
      onSelectGrid(createDotGrid(customMid, spacing), `${customMid}×${customMid}`, spacing);
    } else if (customKind === 'diamond-1') {
      onSelectGrid(
        createDiamondDotGrid(customMid, 1, 1, spacing),
        `${customMid}×1`,
        spacing
      );
    } else {
      const end = customMid % 2 === 0 ? 2 : 1;
      onSelectGrid(
        createDiamondDotGrid(customMid, end, 2, spacing),
        `${customMid}×${end}`,
        spacing
      );
    }
  };

  const spacingPct = Math.round(((spacing - MIN_SPAN) / (MAX_SPAN - MIN_SPAN)) * 60 + 40);

  return (
    <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-3 sm:p-4">
      <div className="bg-[#191614] border border-stone-700 rounded-xl max-w-lg w-full p-4 sm:p-5 flex flex-col gap-4 max-h-[92dvh] overflow-y-auto">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-stone-100">Place Straight Dot Grid</h3>
            <p className="text-xs text-stone-400 mt-0.5">
              Set the spacing between dots, then tap a grid like 4×4 or 4×1.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dot grid picker"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-100 hover:bg-stone-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Dot Spacing Control with Live Preview */}
        <div className="p-3 rounded-lg bg-[#12100E] border border-stone-800 flex items-center gap-3.5">
          <svg
            viewBox="-1.25 -1.25 2.5 2.5"
            className="w-16 h-16 shrink-0 rounded-md bg-[#4A120A] border border-stone-700"
            aria-label="Live dot spacing preview"
          >
            {previewDots.map((d, idx) => (
              <circle key={idx} cx={d.x} cy={d.y} r={0.048} fill="#FFFFFF" />
            ))}
          </svg>

          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-stone-200">Space Between Dots</span>
              <span className="font-mono-tabular text-amber-400">{spacingPct}%</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Decrease dot spacing"
                onClick={() => setSpacing((s) => Math.max(MIN_SPAN, Number((s - 0.14).toFixed(2))))}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md bg-stone-800 hover:bg-stone-700 text-stone-200 border border-stone-700 cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <input
                aria-label="Space between dots"
                type="range"
                min={MIN_SPAN}
                max={MAX_SPAN}
                step={0.02}
                value={spacing}
                onChange={(e) => setSpacing(Number(e.target.value))}
                className="flex-1 cursor-pointer"
              />
              <button
                type="button"
                aria-label="Increase dot spacing"
                onClick={() => setSpacing((s) => Math.min(MAX_SPAN, Number((s + 0.14).toFixed(2))))}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md bg-stone-800 hover:bg-stone-700 text-stone-200 border border-stone-700 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[
                {label: 'Tight', value: 1.05},
                {label: 'Medium', value: 1.45},
                {label: 'Wide', value: 1.82},
                {label: 'Max', value: 2.12},
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setSpacing(opt.value)}
                  className={`min-h-[32px] rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                    Math.abs(spacing - opt.value) < 0.08
                      ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                      : 'bg-stone-900 border-stone-700 text-stone-300 hover:border-stone-500'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Square Straight Grids */}
        <div>
          <span className="block text-xs font-medium text-stone-300 mb-2">
            Straight Square Grids (Sama Chukkalu)
          </span>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {[3, 4, 5, 6, 7, 8].map((n) => (
              <button
                key={`sq-${n}`}
                type="button"
                onClick={() => onSelectGrid(createDotGrid(n, spacing), `${n}×${n}`, spacing)}
                className="min-h-[44px] rounded-lg bg-[#12100E] hover:bg-amber-500 hover:text-stone-950 border border-stone-700 hover:border-amber-400 text-xs font-semibold text-stone-100 transition-colors cursor-pointer"
              >
                {n}×{n}
              </button>
            ))}
          </div>
        </div>

        {/* Decreasing-Ends Diamond Grids */}
        <div>
          <span className="block text-xs font-medium text-stone-300 mb-2">
            Middle to Ends Decreasing (Sandu Chukkalu)
          </span>
          <div className="grid grid-cols-4 gap-2">
            {[3, 4, 5, 6, 7, 8, 9].map((n) => (
              <button
                key={`dia-${n}`}
                type="button"
                onClick={() =>
                  onSelectGrid(createDiamondDotGrid(n, 1, 1, spacing), `${n}×1`, spacing)
                }
                className="min-h-[48px] px-2 py-1.5 rounded-lg bg-[#12100E] hover:bg-amber-500 hover:text-stone-950 border border-stone-700 hover:border-amber-400 text-stone-100 transition-colors flex flex-col items-center justify-center cursor-pointer group"
              >
                <span className="text-xs font-semibold">{n}×1</span>
                <span className="text-[10px] text-stone-400 group-hover:text-stone-900">
                  1…{n}…1
                </span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 mt-2">
            <button
              type="button"
              onClick={() =>
                onSelectGrid(createDiamondDotGrid(5, 1, 2, spacing), '5-3-1', spacing)
              }
              className="min-h-[44px] px-3 rounded-lg bg-[#12100E] hover:bg-amber-500 hover:text-stone-950 border border-stone-700 hover:border-amber-400 text-xs font-medium text-stone-200 transition-colors cursor-pointer"
            >
              5-3-1 Odd Diamond
            </button>
            <button
              type="button"
              onClick={() =>
                onSelectGrid(createDiamondDotGrid(7, 1, 2, spacing), '7-5-3-1', spacing)
              }
              className="min-h-[44px] px-3 rounded-lg bg-[#12100E] hover:bg-amber-500 hover:text-stone-950 border border-stone-700 hover:border-amber-400 text-xs font-medium text-stone-200 transition-colors cursor-pointer"
            >
              7-5-3-1 Odd Diamond
            </button>
          </div>
        </div>

        {/* Custom Size */}
        <div className="pt-3 border-t border-stone-800 space-y-2.5">
          <span className="block text-xs font-medium text-stone-300">Custom Dot Count</span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Middle dot count"
              value={customMid}
              onChange={(e) => setCustomMid(Number(e.target.value))}
              className="min-h-[42px] bg-[#12100E] border border-stone-700 rounded-lg px-2.5 text-xs text-stone-100"
            >
              {[3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => (
                <option key={n} value={n}>
                  {n} dots
                </option>
              ))}
            </select>

            <select
              aria-label="Grid pattern type"
              value={customKind}
              onChange={(e) =>
                setCustomKind(e.target.value as 'square' | 'diamond-1' | 'diamond-2')
              }
              className="flex-1 min-h-[42px] bg-[#12100E] border border-stone-700 rounded-lg px-2.5 text-xs text-stone-100"
            >
              <option value="diamond-1">Middle decreasing to 1 (N×1)</option>
              <option value="square">Straight Square (N×N)</option>
              <option value="diamond-2">Decrease by 2 each row</option>
            </select>

            <button
              type="button"
              onClick={applyCustom}
              className="min-h-[42px] px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-semibold cursor-pointer"
            >
              Place
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-stone-800">
          <button
            type="button"
            onClick={() => onSelectGrid([], '0', spacing)}
            className="min-h-[40px] px-3 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-medium text-stone-200 cursor-pointer"
          >
            Clear All Dots (0)
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-medium text-stone-200 cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
