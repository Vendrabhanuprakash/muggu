export interface Point {
  x: number;
  y: number;
}

export type Stroke = Point[];

export type StudioMode = 'upload' | 'draw' | 'preset';

export type FloorTheme = 'terracotta' | 'slate' | 'charcoal' | 'paper' | 'custom';

export type AspectRatio = '16:9' | '9:16';

export type HandStyle = 'pencil' | 'powder' | 'custom' | 'none';

export type PolarityMode = 'auto' | 'dark-on-light' | 'light-on-dark';

export type AudioMode = 'builtin' | 'custom' | 'none';

export type TraceSymmetryMode = 'none' | 'mirror-x' | '4-way';

export interface CropRect {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  w: number; // 0..1 normalized
  h: number; // 0..1 normalized
}

export interface VectorizeOptions {
  polarity: PolarityMode;
  sensitivity: number; // 0..100
  cleanNoise: number; // 0..100
  smoothness: number; // 0..100
  detectDots: boolean;
  snapDotsToGrid: boolean;
  symmetryMode: TraceSymmetryMode;
  dotRadiusBias: number; // 0..100
  centerOutOrder: boolean;
  ignoreEdgeBars: boolean;
  crop: CropRect;
}

export interface VectorizeResult {
  dots: Point[];
  strokes: Stroke[];
  detectedPolarity: 'dark-on-light' | 'light-on-dark';
  previewDataUrl: string;
  croppedDataUrl: string;
  stats: {
    dotCount: number;
    strokeCount: number;
    pointCount: number;
  };
}

export interface MugguDesign {
  name: string;
  dots: Point[];
  strokes: Stroke[];
}
