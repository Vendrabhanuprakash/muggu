import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  CircleDot,
  Crop,
  Download,
  Eraser,
  Eye,
  Grid3X3,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Minus,
  Move,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {DotGridModal} from './components/DotGridModal';
import {PhotoCropModal} from './components/PhotoCropModal';
import {YouTubeUploadPage} from './components/YouTubeUploadPage';
import {
  AspectRatio,
  AudioMode,
  CropRect,
  FloorTheme,
  HandStyle,
  Point,
  PolarityMode,
  Stroke,
  StudioMode,
  TraceSymmetryMode,
  VectorizeOptions,
  VectorizeResult,
} from './types/muggu';
import {PeacefulAudioEngine} from './utils/audioEngine';
import {
  createDiamondDotGrid,
  createDotGrid,
  createSamplePaperSketchDataUrl,
  MUGGU_PRESETS,
  rotatePoint,
} from './utils/mugguPresets';
import {
  buildAnimationTimeline,
  buildFloorBackground,
  canvasToNorm,
  getCanvasDimensions,
  renderMugguFrame,
} from './utils/mugguRenderer';
import {vectorizeMugguImage} from './utils/mugguVectorizer';
import {smoothFingerStroke} from './utils/strokeSmoothing';
import {exportMugguVideoFast} from './utils/videoExporter';

type CanvasTool = 'dots' | 'draw' | 'erase' | 'move-photo' | 'preview';

const FULL_CROP: CropRect = {x: 0, y: 0, w: 1, h: 1};

const DEFAULT_VECTOR_OPTIONS: VectorizeOptions = {
  polarity: 'auto',
  sensitivity: 55,
  cleanNoise: 55,
  smoothness: 70,
  detectDots: true,
  snapDotsToGrid: true,
  symmetryMode: 'none',
  dotRadiusBias: 50,
  centerOutOrder: true,
  ignoreEdgeBars: true,
  crop: FULL_CROP,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const floorCacheRef = useRef<{key: string; canvas: HTMLCanvasElement} | null>(null);
  const audioEngineRef = useRef<PeacefulAudioEngine | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);
  const handFileInputRef = useRef<HTMLInputElement | null>(null);
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);

  // Studio page / mode & active canvas tool
  const [activePage, setActivePage] = useState<'studio' | 'youtube'>('studio');
  const [mode, setMode] = useState<StudioMode>('draw');
  const [canvasTool, setCanvasTool] = useState<CanvasTool>('dots');
  const [selectedPresetKey, setSelectedPresetKey] = useState<string>('sukravaram-diya');
  const [isFocusDraw, setIsFocusDraw] = useState<boolean>(false);

  // Upload & vectorization state
  const [uploadedDataUrl, setUploadedDataUrl] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [vectorOptions, setVectorOptions] = useState<VectorizeOptions>(DEFAULT_VECTOR_OPTIONS);
  const [vectorResult, setVectorResult] = useState<VectorizeResult | null>(null);
  const [isVectorizing, setIsVectorizing] = useState<boolean>(false);
  const [vectorError, setVectorError] = useState<string | null>(null);
  const [isCropModalOpen, setIsCropModalOpen] = useState<boolean>(false);
  const [showOriginalOverlay, setShowOriginalOverlay] = useState<boolean>(false);
  const [isTracePadActive, setIsTracePadActive] = useState<boolean>(false);
  const [referenceOpacity, setReferenceOpacity] = useState<number>(0.42);
  const [refOffset, setRefOffset] = useState<Point>({x: 0, y: 0});
  const [refScale, setRefScale] = useState<number>(1);
  const [referenceImageEl, setReferenceImageEl] = useState<HTMLImageElement | null>(null);
  const isFreshUploadRef = useRef<boolean>(false);
  const dragPhotoRef = useRef<{startPt: Point; startOffset: Point} | null>(null);

  // Active dots & strokes used for drawing & animation
  const [dots, setDots] = useState<Point[]>(() => createDotGrid(5, 1.15));
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const undoStackRef = useRef<Array<{dots: Point[]; strokes: Stroke[]}>>([]);
  const [undoCount, setUndoCount] = useState<number>(0);

  // Draw options
  const [isGridPickerOpen, setIsGridPickerOpen] = useState<boolean>(false);
  const [activeGridLabel, setActiveGridLabel] = useState<string>('5×5');
  const [dotGridSpacing, setDotGridSpacing] = useState<number>(1.55);
  const [drawSymmetry, setDrawSymmetry] = useState<number>(1);
  const [alignTapDots, setAlignTapDots] = useState<boolean>(true);
  const activeDrawStrokeRef = useRef<Point[] | null>(null);
  const activeStrokePushedRef = useRef<boolean>(false);
  const activeStrokeStartCountRef = useRef<number>(0);
  const isBrushingEraseRef = useRef<boolean>(false);

  // Visual & video configuration
  const [floorTheme, setFloorTheme] = useState<FloorTheme>('terracotta');
  const [customBgImage, setCustomBgImage] = useState<HTMLImageElement | null>(null);
  const [customBgName, setCustomBgName] = useState<string>('');
  const [customBgVersion, setCustomBgVersion] = useState<number>(0);
  const [customBgDim, setCustomBgDim] = useState<number>(0.18);
  const [customBgFit, setCustomBgFit] = useState<'cover' | 'contain'>('cover');
  const [customBgLightText, setCustomBgLightText] = useState<boolean>(false);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [handStyle, setHandStyle] = useState<HandStyle>('pencil');
  const [handScale, setHandScale] = useState<number>(1.0);
  const [strokeWidth, setStrokeWidth] = useState<number>(5.5);
  const [dotRadius, setDotRadius] = useState<number>(6.5);
  const [channelName, setChannelName] = useState<string>('Lakshmi Rangoli');
  const [showWatermark, setShowWatermark] = useState<boolean>(true);
  const [showPencilBrand, setShowPencilBrand] = useState<boolean>(true);
  const [customHandImage, setCustomHandImage] = useState<HTMLImageElement | null>(null);
  const [customHandName, setCustomHandName] = useState<string>('');

  // Audio state
  const [audioMode, setAudioMode] = useState<AudioMode>('builtin');
  const [customAudioName, setCustomAudioName] = useState<string>('');
  const [previewAudioEnabled, setPreviewAudioEnabled] = useState<boolean>(false);

  // Playback & export state
  const [durationSec, setDurationSec] = useState<number>(22);
  const [durationDraft, setDurationDraft] = useState<string>('22');
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(1);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const exportAbortRef = useRef<AbortController | null>(null);

  const isBusyExport = isRecording;

  const updateDurationSec = (sec: number) => {
    const clamped = Math.max(4, Math.min(600, Math.round(sec)));
    setDurationSec(clamped);
    setDurationDraft(String(clamped));
  };

  const progressRef = useRef<number>(progress);
  progressRef.current = progress;

  const {width: canvasW, height: canvasH} = useMemo(
    () => getCanvasDimensions(aspectRatio),
    [aspectRatio]
  );

  const timeline = useMemo(
    () => buildAnimationTimeline(dots, strokes, durationSec),
    [dots, strokes, durationSec]
  );

  const pushUndoSnapshot = useCallback((d: Point[], s: Stroke[]) => {
    undoStackRef.current.push({
      dots: d.map((p) => ({...p})),
      strokes: s.map((st) => st.map((p) => ({...p}))),
    });
    if (undoStackRef.current.length > 35) {
      undoStackRef.current.shift();
    }
    setUndoCount(undoStackRef.current.length);
  }, []);

  const handleUndoEdit = () => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    setUndoCount(undoStackRef.current.length);
    setIsPlaying(false);
    setProgress(1);
    progressRef.current = 1;
    setDots(prev.dots);
    setStrokes(prev.strokes);
  };

  const handleClearCanvas = () => {
    if (dots.length === 0 && strokes.length === 0) return;
    pushUndoSnapshot(dots, strokes);
    setIsPlaying(false);
    setProgress(1);
    progressRef.current = 1;
    // If lines exist, clear lines first while keeping her dots; tap again to clear dots too
    if (strokes.length > 0) {
      setStrokes([]);
    } else {
      setDots([]);
      setActiveGridLabel('0');
    }
  };

  // Lock page scroll while fullscreen focus draw is open
  useEffect(() => {
    if (!isFocusDraw) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [isFocusDraw]);

  // Initialize Web Audio engine once
  useEffect(() => {
    audioEngineRef.current = new PeacefulAudioEngine();
    return () => {
      audioEngineRef.current?.dispose();
    };
  }, []);

  // Re-run vectorization whenever uploaded image or options change
  useEffect(() => {
    if (!uploadedDataUrl) return;
    let cancelled = false;
    setIsVectorizing(true);
    setVectorError(null);

    vectorizeMugguImage(uploadedDataUrl, vectorOptions)
      .then((res) => {
        if (cancelled) return;
        setVectorResult(res);
        setDots(res.dots);
        setStrokes(res.strokes);
        undoStackRef.current = [];
        setUndoCount(0);

        const refImg = new Image();
        refImg.onload = () => {
          if (!cancelled) setReferenceImageEl(refImg);
        };
        refImg.src = res.croppedDataUrl;

        if (isFreshUploadRef.current) {
          isFreshUploadRef.current = false;
          setCanvasTool('preview');
          setProgress(0);
          progressRef.current = 0;
          setIsPlaying(true);
        } else {
          setProgress(1);
          progressRef.current = 1;
          setIsPlaying(false);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setVectorError(err instanceof Error ? err.message : 'Failed to process image.');
      })
      .finally(() => {
        if (!cancelled) setIsVectorizing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [uploadedDataUrl, vectorOptions]);

  // Sync live preview audio when playing
  useEffect(() => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    if (isRecording) return;

    if (isPlaying && previewAudioEnabled && audioMode !== 'none') {
      engine.start(audioMode, false);
    } else {
      engine.stop();
    }
  }, [isPlaying, previewAudioEnabled, audioMode, isRecording]);

  const isLightBackground =
    floorTheme === 'paper' || (floorTheme === 'custom' && customBgLightText);

  const getFloorCanvas = useCallback((): HTMLCanvasElement => {
    const key =
      floorTheme === 'custom'
        ? `${canvasW}x${canvasH}-custom-${customBgVersion}-${customBgFit}-${customBgDim.toFixed(2)}`
        : `${canvasW}x${canvasH}-${floorTheme}`;
    if (floorCacheRef.current && floorCacheRef.current.key === key) {
      return floorCacheRef.current.canvas;
    }
    const floor = buildFloorBackground(
      canvasW,
      canvasH,
      floorTheme,
      floorTheme === 'custom'
        ? {
            image: customBgImage,
            dimOpacity: customBgDim,
            fit: customBgFit,
          }
        : undefined
    );
    floorCacheRef.current = {key, canvas: floor};
    return floor;
  }, [canvasW, canvasH, floorTheme, customBgImage, customBgVersion, customBgFit, customBgDim]);

  // Draw single frame helper
  const drawFrameAt = useCallback(
    (p: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const floorCanvas = getFloorCanvas();
      const shouldShowRef =
        !isRecording &&
        mode === 'upload' &&
        (showOriginalOverlay || (isTracePadActive && canvasTool !== 'preview')) &&
        referenceImageEl;
      const showHand =
        isRecording || (isPlaying && canvasTool === 'preview') ? handStyle : 'none';

      renderMugguFrame(ctx, floorCanvas, dots, strokes, timeline, p, {
        floorTheme,
        aspectRatio,
        handStyle: showHand,
        handScale,
        channelName,
        showWatermark,
        showPencilBrand,
        strokeWidth,
        dotRadius,
        lightBackground: isLightBackground,
        customHandImage,
        referenceImage: shouldShowRef ? referenceImageEl : null,
        referenceOpacity: shouldShowRef ? (isTracePadActive ? referenceOpacity : 0.34) : 0,
        referenceOffset: refOffset,
        referenceScale: refScale,
      });
    },
    [
      getFloorCanvas,
      isRecording,
      mode,
      showOriginalOverlay,
      isTracePadActive,
      referenceOpacity,
      refOffset,
      refScale,
      referenceImageEl,
      isPlaying,
      canvasTool,
      handStyle,
      dots,
      strokes,
      timeline,
      floorTheme,
      isLightBackground,
      aspectRatio,
      handScale,
      channelName,
      showWatermark,
      showPencilBrand,
      strokeWidth,
      dotRadius,
      customHandImage,
    ]
  );

  // Animation loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const finishRecording = () => {
      setIsRecording(false);
      setIsPlaying(false);
      audioEngineRef.current?.stop();
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        window.setTimeout(() => {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        }, 300);
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      if (isPlaying) {
        const nextP = progressRef.current + (dt * playbackSpeed) / durationSec;
        if (nextP >= 1) {
          progressRef.current = 1;
          setProgress(1);
          drawFrameAt(1);
          if (isRecording) {
            finishRecording();
          } else {
            setIsPlaying(false);
          }
        } else {
          progressRef.current = nextP;
          setProgress(nextP);
          drawFrameAt(nextP);
        }
      } else {
        drawFrameAt(progressRef.current);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, playbackSpeed, durationSec, isRecording, drawFrameAt]);

  useEffect(() => {
    if (!isPlaying) {
      drawFrameAt(progress);
    }
  }, [isPlaying, progress, drawFrameAt]);

  // File upload handlers
  const handleImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setVectorError('Please select a valid image file (PNG, JPG, WebP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        isFreshUploadRef.current = true;
        setIsTracePadActive(false);
        setRefOffset({x: 0, y: 0});
        setRefScale(1);
        setMode('upload');
        setUploadedFileName(file.name);
        setVectorOptions((prev) => ({...prev, crop: FULL_CROP}));
        setUploadedDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleLoadSamplePaperPhoto = () => {
    const sampleUrl = createSamplePaperSketchDataUrl();
    isFreshUploadRef.current = true;
    setIsTracePadActive(false);
    setRefOffset({x: 0, y: 0});
    setRefScale(1);
    setMode('upload');
    setUploadedFileName('sample_paper_muggu.png');
    setVectorOptions((prev) => ({...prev, crop: FULL_CROP}));
    setUploadedDataUrl(sampleUrl);
  };

  const handleCustomHandFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const img = new Image();
        img.onload = () => {
          setCustomHandImage(img);
          setCustomHandName(file.name);
          setHandStyle('custom');
        };
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCustomBgFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setExportStatus('Please choose a valid image file (PNG, JPG, WebP) for the background.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const img = new Image();
        img.onload = () => {
          // Sample average brightness so white chalk vs dark ink picks best contrast automatically
          let isBright = false;
          try {
            const sampleCanvas = document.createElement('canvas');
            sampleCanvas.width = 24;
            sampleCanvas.height = 24;
            const sctx = sampleCanvas.getContext('2d');
            if (sctx) {
              sctx.drawImage(img, 0, 0, 24, 24);
              const {data} = sctx.getImageData(0, 0, 24, 24);
              let sumLum = 0;
              for (let i = 0; i < data.length; i += 4) {
                sumLum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
              }
              const avgLum = sumLum / (24 * 24);
              isBright = avgLum > 175;
            }
          } catch {
            isBright = false;
          }
          setCustomBgImage(img);
          setCustomBgName(file.name);
          setCustomBgLightText(isBright);
          setCustomBgDim(isBright ? 0.08 : 0.18);
          setCustomBgVersion((v) => v + 1);
          setFloorTheme('custom');
        };
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCustomAudioFile = async (file: File) => {
    try {
      const name = await audioEngineRef.current?.loadCustomAudioFile(file);
      if (name) {
        setCustomAudioName(name);
        setAudioMode('custom');
      }
    } catch {
      setExportStatus('Could not decode audio file. Try MP3 or WAV.');
    }
  };

  const switchToMode = (nextMode: StudioMode) => {
    setMode(nextMode);
    undoStackRef.current = [];
    setUndoCount(0);
    if (nextMode === 'preset') {
      const p = MUGGU_PRESETS[selectedPresetKey] ?? MUGGU_PRESETS['sukravaram-diya'];
      setDots(p.dots);
      setStrokes(p.strokes);
      setCanvasTool('preview');
      setProgress(0);
      progressRef.current = 0;
      setIsPlaying(true);
    } else if (nextMode === 'draw') {
      setDots(createDotGrid(5, dotGridSpacing));
      setActiveGridLabel('5×5');
      setStrokes([]);
      setCanvasTool('dots');
      setProgress(1);
      progressRef.current = 1;
      setIsPlaying(false);
    } else if (nextMode === 'upload') {
      if (vectorResult) {
        setDots(vectorResult.dots);
        setStrokes(vectorResult.strokes);
        setCanvasTool('preview');
        setProgress(0);
        progressRef.current = 0;
        setIsPlaying(true);
      } else {
        setCanvasTool('preview');
      }
    }
  };

  const selectTool = (tool: CanvasTool) => {
    if (tool === 'preview') {
      setCanvasTool('preview');
      progressRef.current = 0;
      setProgress(0);
      setIsPlaying(true);
      return;
    }
    setIsPlaying(false);
    setProgress(1);
    progressRef.current = 1;
    setCanvasTool(tool);
  };

  const applyDotGrid = (newDots: Point[], label: string, spacing?: number) => {
    pushUndoSnapshot(dots, strokes);
    if (typeof spacing === 'number') {
      setDotGridSpacing(spacing);
    }
    if (mode === 'upload' && uploadedDataUrl) {
      setIsTracePadActive(true);
    }
    setDots(newDots);
    setActiveGridLabel(label);
    setIsPlaying(false);
    setProgress(1);
    progressRef.current = 1;
    setCanvasTool(newDots.length > 0 ? 'draw' : 'dots');
  };

  const rescaleCanvasSpacing = (nextSpanRaw: number, saveUndo = false) => {
    const nextSpan = Math.min(2.12, Math.max(0.85, Number(nextSpanRaw.toFixed(2))));
    setDotGridSpacing(nextSpan);
    if (dots.length < 2) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const d of dots) {
      if (d.x < minX) minX = d.x;
      if (d.x > maxX) maxX = d.x;
      if (d.y < minY) minY = d.y;
      if (d.y > maxY) maxY = d.y;
    }
    const curSpan = Math.max(maxX - minX, maxY - minY);
    if (curSpan < 0.05) return;

    if (saveUndo) {
      pushUndoSnapshot(dots, strokes);
    }

    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const scale = nextSpan / curSpan;
    const halfH = ((maxY - minY) * scale) / 2;
    const targetCy = halfH > 1.06 ? 0 : Math.max(-1.08 + halfH, Math.min(1.08 - halfH, cy));

    setDots((prev) =>
      prev.map((p) => ({
        x: (p.x - cx) * scale + cx,
        y: (p.y - cy) * scale + targetCy,
      }))
    );
    if (strokes.length > 0) {
      setStrokes((prev) =>
        prev.map((st) =>
          st.map((p) => ({
            x: (p.x - cx) * scale + cx,
            y: (p.y - cy) * scale + targetCy,
          }))
        )
      );
    }
  };

  // Pointer helpers for Tap-to-Dot, Smooth Finger Drawing & Erase
  const getPointerNorm = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const canvas = canvasRef.current;
    if (!canvas) return {x: 0, y: 0};
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const py = ((e.clientY - rect.top) / rect.height) * canvas.height;
    return canvasToNorm(px, py, canvas.width, canvas.height);
  };

  const snapDotToExistingRows = (pt: Point, existing: Point[]): Point => {
    if (!alignTapDots || existing.length === 0) return pt;
    const snapTol = 0.045;
    let bestX = pt.x;
    let bestDx = snapTol;
    let bestY = pt.y;
    let bestDy = snapTol;

    for (const d of existing) {
      const dx = Math.abs(d.x - pt.x);
      if (dx < bestDx) {
        bestDx = dx;
        bestX = d.x;
      }
      const dy = Math.abs(d.y - pt.y);
      if (dy < bestDy) {
        bestDy = dy;
        bestY = d.y;
      }
    }
    return {x: bestX, y: bestY};
  };

  const placeDotAt = (rawPt: Point) => {
    const sym = mode === 'draw' || (mode === 'upload' && isTracePadActive) ? drawSymmetry : 1;
    const aligned = snapDotToExistingRows(rawPt, dots);

    setDots((prev) => {
      const next = [...prev];
      let added = false;
      for (let k = 0; k < sym; k++) {
        const ang = (k * Math.PI * 2) / sym;
        const candidate = rotatePoint(aligned, ang);
        const tooClose = next.some((d) => Math.hypot(d.x - candidate.x, d.y - candidate.y) < 0.036);
        if (!tooClose) {
          next.push(candidate);
          added = true;
        }
      }
      if (!added) return prev;
      pushUndoSnapshot(prev, strokes);
      return next;
    });
  };

  const eraseAtPoint = (pt: Point) => {
    const brushRadius = 0.085;
    setDots((prev) => prev.filter((d) => Math.hypot(d.x - pt.x, d.y - pt.y) > brushRadius));
    setStrokes((prev) => {
      const next: Stroke[] = [];
      for (const stroke of prev) {
        let chunk: Point[] = [];
        for (const p of stroke) {
          if (Math.hypot(p.x - pt.x, p.y - pt.y) <= brushRadius) {
            if (chunk.length >= 2) next.push(chunk);
            chunk = [];
          } else {
            chunk.push(p);
          }
        }
        if (chunk.length >= 2) next.push(chunk);
      }
      return next;
    });
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isBusyExport) return;
    // Capture pointer so finger drags stay smooth on touch screens
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if unsupported
    }

    const pt = getPointerNorm(e);

    // If user taps canvas while paused/playing in preview during Draw or Trace Pad mode, start drawing smoothly
    const effectiveTool: CanvasTool =
      canvasTool === 'preview' &&
      (mode === 'draw' || (mode === 'upload' && isTracePadActive)) &&
      !isPlaying
        ? 'draw'
        : canvasTool;

    if (effectiveTool === 'move-photo') {
      setIsPlaying(false);
      setProgress(1);
      progressRef.current = 1;
      dragPhotoRef.current = {
        startPt: pt,
        startOffset: {...refOffset},
      };
      return;
    }

    if (effectiveTool === 'dots') {
      setIsPlaying(false);
      setProgress(1);
      progressRef.current = 1;
      placeDotAt(pt);
      return;
    }

    if (effectiveTool === 'erase') {
      setIsPlaying(false);
      setProgress(1);
      progressRef.current = 1;
      pushUndoSnapshot(dots, strokes);
      isBrushingEraseRef.current = true;
      eraseAtPoint(pt);
      return;
    }

    if (effectiveTool === 'draw') {
      setIsPlaying(false);
      setProgress(1);
      progressRef.current = 1;
      pushUndoSnapshot(dots, strokes);
      activeDrawStrokeRef.current = [pt];
      activeStrokePushedRef.current = false;
      activeStrokeStartCountRef.current = strokes.length;
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragPhotoRef.current && canvasTool === 'move-photo') {
      const pt = getPointerNorm(e);
      const dx = pt.x - dragPhotoRef.current.startPt.x;
      const dy = pt.y - dragPhotoRef.current.startPt.y;
      setRefOffset({
        x: Math.max(-1.8, Math.min(1.8, dragPhotoRef.current.startOffset.x + dx)),
        y: Math.max(-1.5, Math.min(1.5, dragPhotoRef.current.startOffset.y + dy)),
      });
      return;
    }

    if (isBrushingEraseRef.current && canvasTool === 'erase') {
      eraseAtPoint(getPointerNorm(e));
      return;
    }

    const active = activeDrawStrokeRef.current;
    if (!active) return;
    const pt = getPointerNorm(e);
    const last = active[active.length - 1];
    if (Math.hypot(pt.x - last.x, pt.y - last.y) < 0.01) return;

    active.push(pt);
    const sym = mode === 'draw' || (mode === 'upload' && isTracePadActive) ? drawSymmetry : 1;
    const previewBranches: Stroke[] = [];
    for (let k = 0; k < sym; k++) {
      const ang = (k * Math.PI * 2) / sym;
      previewBranches.push(active.map((p) => rotatePoint(p, ang)));
    }
    const alreadyPushed = activeStrokePushedRef.current;
    activeStrokePushedRef.current = true;
    setStrokes((prev) => {
      const base = alreadyPushed ? prev.slice(0, Math.max(0, prev.length - sym)) : prev;
      return [...base, ...previewBranches];
    });
  };

  const handleCanvasPointerUp = () => {
    dragPhotoRef.current = null;

    const active = activeDrawStrokeRef.current;
    if (active && active.length >= 2 && activeStrokePushedRef.current) {
      // Smooth finger-drawn strokes cleanly on lift so mobile curves look crisp!
      const smoothed = smoothFingerStroke(active);
      const sym = mode === 'draw' || (mode === 'upload' && isTracePadActive) ? drawSymmetry : 1;
      const smoothBranches: Stroke[] = [];
      for (let k = 0; k < sym; k++) {
        const ang = (k * Math.PI * 2) / sym;
        smoothBranches.push(smoothed.map((p) => rotatePoint(p, ang)));
      }
      setStrokes((prev) => {
        const base = prev.slice(0, Math.max(0, prev.length - sym));
        return [...base, ...smoothBranches];
      });
    } else if (active && active.length < 2 && !activeStrokePushedRef.current) {
      // Single tap in Draw mode shouldn't pollute undo stack
      undoStackRef.current.pop();
      setUndoCount(undoStackRef.current.length);
    }

    activeDrawStrokeRef.current = null;
    activeStrokePushedRef.current = false;
    isBrushingEraseRef.current = false;
  };

  const triggerVideoDownload = (blob: Blob, ext: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = (channelName.trim() || 'muggu').toLowerCase().replace(/[^a-z0-9]+/g, '_');
    a.href = url;
    a.download = `${slug}_tutorial_${Date.now()}.${ext}`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const handleCancelExport = () => {
    exportAbortRef.current?.abort();
  };

  // Fallback real-time MediaRecorder (used only if browser lacks WebCodecs)
  const startRealtimeRecorderFallback = () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      setExportStatus('Video export requires a modern browser like Chrome, Edge, or Firefox.');
      return;
    }

    setExportStatus('Using real-time fallback recorder…');
    setShowOriginalOverlay(false);
    setCanvasTool('preview');
    recordedChunksRef.current = [];
    setPlaybackSpeed(1);
    setProgress(0);
    progressRef.current = 0;
    setIsRecording(true);
    setIsPlaying(true);

    const videoStream = canvas.captureStream(30);
    const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

    const audioTrack = audioEngineRef.current?.start(audioMode, true);
    if (audioTrack) {
      tracks.push(audioTrack);
    }

    const combinedStream = new MediaStream(tracks);

    const candidateMimes = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9',
      'video/webm',
      'video/mp4',
    ];
    const mimeType = candidateMimes.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';

    const recorder = mimeType
      ? new MediaRecorder(combinedStream, {mimeType, videoBitsPerSecond: 6_000_000})
      : new MediaRecorder(combinedStream);

    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        recordedChunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = () => {
      const actualMime = recorder.mimeType || mimeType || 'video/webm';
      const ext = actualMime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(recordedChunksRef.current, {type: actualMime});
      triggerVideoDownload(blob, ext);
      setExportStatus(
        `Saved ${ext.toUpperCase()} video (${(blob.size / (1024 * 1024)).toFixed(1)} MB)`
      );
    };

    recorder.start(250);
  };

  // Fast offline background download (never stops live playback or touches anything on screen)
  const handleExportVideo = async () => {
    if (isRecording || isExporting || (dots.length === 0 && strokes.length === 0)) return;

    setExportStatus('Preparing download…');
    setExportProgress(0);
    setIsExporting(true);

    const controller = new AbortController();
    exportAbortRef.current = controller;

    // Snapshot current Muggu state so live playback & user edits continue undisturbed
    const exportDots = dots.map((p) => ({...p}));
    const exportStrokes = strokes.map((st) => st.map((p) => ({...p})));
    const exportDuration = durationSec;
    const exportTimeline = timeline;
    const floorCanvas = getFloorCanvas();
    const renderConfigSnapshot = {
      floorTheme,
      aspectRatio,
      handStyle,
      handScale,
      channelName,
      showWatermark,
      showPencilBrand,
      strokeWidth,
      dotRadius,
      lightBackground: isLightBackground,
      customHandImage,
      referenceImage: null,
      referenceOpacity: 0,
      referenceOffset: {...refOffset},
      referenceScale: refScale,
    };

    let shouldFallback = false;

    try {
      let audioBuffer: AudioBuffer | null = null;
      if (audioMode !== 'none' && audioEngineRef.current) {
        audioBuffer = await audioEngineRef.current.renderOfflineTrack(audioMode, exportDuration);
      }

      if (controller.signal.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }

      const result = await exportMugguVideoFast({
        width: canvasW,
        height: canvasH,
        durationSec: exportDuration,
        fps: 30,
        dots: exportDots,
        strokes: exportStrokes,
        timeline: exportTimeline,
        floorCanvas,
        renderConfig: renderConfigSnapshot,
        audioBuffer,
        signal: controller.signal,
        onProgress: (ratio, text) => {
          setExportProgress(ratio);
          setExportStatus(text);
        },
      });

      if (result) {
        triggerVideoDownload(result.blob, result.ext);
        setExportStatus(
          `Downloaded ${exportDuration}s ${result.ext.toUpperCase()} (${(
            result.blob.size /
            (1024 * 1024)
          ).toFixed(1)} MB)`
        );
      } else {
        shouldFallback = true;
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExportStatus('Download cancelled.');
      } else {
        shouldFallback = true;
      }
    } finally {
      setIsExporting(false);
      setExportProgress(0);
      exportAbortRef.current = null;
    }

    if (shouldFallback) {
      startRealtimeRecorderFallback();
    }
  };

  const renderFinishedSnapshotCanvas = useCallback((): HTMLCanvasElement | null => {
    const snap = document.createElement('canvas');
    snap.width = canvasW;
    snap.height = canvasH;
    const ctx = snap.getContext('2d');
    if (!ctx) return null;
    const floorCanvas = getFloorCanvas();
    renderMugguFrame(ctx, floorCanvas, dots, strokes, timeline, 1, {
      floorTheme,
      aspectRatio,
      handStyle: 'none',
      handScale,
      channelName,
      showWatermark,
      showPencilBrand,
      strokeWidth,
      dotRadius,
      lightBackground: isLightBackground,
      customHandImage,
      referenceImage: null,
      referenceOpacity: 0,
      referenceOffset: refOffset,
      referenceScale: refScale,
    });
    return snap;
  }, [
    aspectRatio,
    canvasH,
    canvasW,
    channelName,
    customHandImage,
    dotRadius,
    dots,
    floorTheme,
    getFloorCanvas,
    handScale,
    isLightBackground,
    refOffset,
    refScale,
    showPencilBrand,
    showWatermark,
    strokeWidth,
    strokes,
    timeline,
  ]);

  const renderVideoForUpload = useCallback(
    async (onProgress: (ratio: number, status: string) => void, signal: AbortSignal) => {
      const exportDots = dots.map((p) => ({...p}));
      const exportStrokes = strokes.map((st) => st.map((p) => ({...p})));
      const floorCanvas = getFloorCanvas();
      let audioBuffer: AudioBuffer | null = null;
      if (audioMode !== 'none' && audioEngineRef.current) {
        audioBuffer = await audioEngineRef.current.renderOfflineTrack(audioMode, durationSec);
      }
      if (signal.aborted) {
        throw new DOMException('Cancelled', 'AbortError');
      }
      return exportMugguVideoFast({
        width: canvasW,
        height: canvasH,
        durationSec,
        fps: 30,
        dots: exportDots,
        strokes: exportStrokes,
        timeline,
        floorCanvas,
        renderConfig: {
          floorTheme,
          aspectRatio,
          handStyle,
          handScale,
          channelName,
          showWatermark,
          showPencilBrand,
          strokeWidth,
          dotRadius,
          lightBackground: isLightBackground,
          customHandImage,
          referenceImage: null,
          referenceOpacity: 0,
          referenceOffset: {...refOffset},
          referenceScale: refScale,
        },
        audioBuffer,
        signal,
        onProgress,
      });
    },
    [
      aspectRatio,
      audioMode,
      canvasH,
      canvasW,
      channelName,
      customHandImage,
      dotRadius,
      dots,
      durationSec,
      floorTheme,
      getFloorCanvas,
      handScale,
      handStyle,
      isLightBackground,
      refOffset,
      refScale,
      showPencilBrand,
      showWatermark,
      strokeWidth,
      strokes,
      timeline,
    ]
  );

  const handleSavePng = () => {
    const prevP = progressRef.current;
    drawFrameAt(1);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `muggu_design_${Date.now()}.png`;
    a.click();
    drawFrameAt(prevP);
  };

  const formatTime = (sec: number) => {
    const s = Math.max(0, Math.round(sec));
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const railButtonClass = (active: boolean) =>
    `min-h-[44px] min-w-[54px] sm:min-w-[66px] px-2 py-1.5 rounded-lg border text-[11px] font-medium flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer select-none ${
      active
        ? 'bg-amber-500 text-stone-950 border-amber-400 font-semibold'
        : 'bg-[#12100E] text-stone-200 border-stone-700 hover:border-stone-500'
    }`;

  // Side Tool Rail docked right beside the drawing canvas (landscape & portrait phone friendly, no extra scrollbar)
  const renderSideToolRail = () => (
    <div
      className="grid grid-cols-1 [@media(max-height:620px)]:grid-cols-2 gap-1.5 shrink-0"
      aria-label="Drawing tools beside canvas"
    >
      <button
        type="button"
        disabled={isBusyExport}
        onClick={() => selectTool('dots')}
        className={railButtonClass(canvasTool === 'dots')}
        title="Tap canvas to place dots"
      >
        <CircleDot className="w-4 h-4" />
        <span>Dots</span>
      </button>

      <button
        type="button"
        disabled={isBusyExport}
        onClick={() => selectTool('draw')}
        className={railButtonClass(canvasTool === 'draw')}
        title="Draw smooth lines around dots"
      >
        <Pencil className="w-4 h-4" />
        <span>Draw</span>
      </button>

      <button
        type="button"
        disabled={isBusyExport}
        onClick={() => selectTool('erase')}
        className={railButtonClass(canvasTool === 'erase')}
        title="Tap or drag to erase dots or lines"
      >
        <Eraser className="w-4 h-4" />
        <span>Erase</span>
      </button>

      <button
        type="button"
        disabled={isBusyExport || undoCount === 0}
        onClick={handleUndoEdit}
        className="min-h-[44px] min-w-[54px] sm:min-w-[66px] px-2 py-1.5 rounded-lg border border-stone-700 bg-[#12100E] hover:border-stone-500 disabled:opacity-35 text-stone-200 text-[11px] font-medium flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer select-none"
        title="Undo last action"
      >
        <Undo2 className="w-4 h-4" />
        <span>Undo</span>
      </button>

      <button
        type="button"
        disabled={isBusyExport || (dots.length === 0 && strokes.length === 0)}
        onClick={handleClearCanvas}
        className="min-h-[44px] min-w-[54px] sm:min-w-[66px] px-2 py-1.5 rounded-lg border border-red-900/60 bg-red-950/40 hover:bg-red-900/50 disabled:opacity-35 text-red-200 text-[11px] font-medium flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer select-none"
        title="Clear lines (tap again to clear dots)"
      >
        <Trash2 className="w-4 h-4" />
        <span>Delete</span>
      </button>

      {(mode === 'draw' || mode === 'upload') && (
        <button
          type="button"
          disabled={isBusyExport}
          onClick={() => setIsGridPickerOpen(true)}
          className="min-h-[44px] min-w-[54px] sm:min-w-[66px] px-1.5 py-1.5 rounded-lg border border-stone-700 bg-[#12100E] hover:border-amber-500/70 text-amber-300 text-[11px] font-medium flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer select-none whitespace-nowrap"
          title="Place straight dot grid (e.g. 4×4 or 4×1)"
        >
          <Grid3X3 className="w-4 h-4" />
          <span className="font-mono-tabular text-[10px] leading-tight">
            {activeGridLabel === '0' ? 'Grid' : activeGridLabel}
          </span>
        </button>
      )}

      {mode === 'upload' && uploadedDataUrl && (
        <button
          type="button"
          disabled={isBusyExport}
          onClick={() => {
            setIsTracePadActive(true);
            selectTool('move-photo');
          }}
          className={railButtonClass(canvasTool === 'move-photo')}
          title="Drag the background photo to align it under your dots"
        >
          <Move className="w-4 h-4" />
          <span>Move</span>
        </button>
      )}

      <button
        type="button"
        disabled={isBusyExport}
        onClick={() => {
          if (isPlaying) {
            setIsPlaying(false);
          } else {
            selectTool('preview');
          }
        }}
        className={railButtonClass(canvasTool === 'preview' && isPlaying)}
        title="Play hand-drawing video preview"
      >
        {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        <span>{isPlaying ? 'Pause' : 'Play'}</span>
      </button>

      <button
        type="button"
        disabled={isBusyExport}
        onClick={() => setIsFocusDraw((f) => !f)}
        className="min-h-[44px] min-w-[54px] sm:min-w-[66px] px-2 py-1.5 rounded-lg border border-stone-700 bg-[#12100E] hover:border-stone-500 text-stone-200 text-[11px] font-medium flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer select-none"
        title={isFocusDraw ? 'Exit fullscreen' : 'Expand drawing area'}
      >
        {isFocusDraw ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        <span>{isFocusDraw ? 'Exit' : 'Full'}</span>
      </button>
    </div>
  );

  if (activePage === 'youtube') {
    return (
      <YouTubeUploadPage
        onBack={() => setActivePage('studio')}
        aspectRatio={aspectRatio}
        durationSec={durationSec}
        channelHint={channelName}
        dotCount={dots.length}
        strokeCount={strokes.length}
        renderFinishedSnapshotCanvas={renderFinishedSnapshotCanvas}
        renderVideoForUpload={renderVideoForUpload}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#12100E] text-[#F5F0E8] overflow-x-hidden">
      {/* Top Bar Contract: 3 zones — Wordmark · Nav Links · 1 Primary Action */}
      <header className="border-b border-stone-800/90 bg-[#161310] px-4 sm:px-6 py-2.5 sm:py-3.5 flex items-center justify-between gap-4 sm:gap-8">
        <a
          href="#top"
          className="font-display text-lg sm:text-xl font-bold tracking-tight text-stone-100 whitespace-nowrap shrink-0"
        >
          Muggu Studio
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-stone-400">
          <button
            type="button"
            onClick={() => switchToMode('draw')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
              mode === 'draw'
                ? 'text-amber-400 border-b border-amber-400'
                : 'hover:text-stone-100'
            }`}
          >
            Draw on Screen
          </button>
          <button
            type="button"
            onClick={() => switchToMode('upload')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
              mode === 'upload'
                ? 'text-amber-400 border-b border-amber-400'
                : 'hover:text-stone-100'
            }`}
          >
            Upload Photo
          </button>
          <button
            type="button"
            onClick={() => switchToMode('preset')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
              mode === 'preset'
                ? 'text-amber-400 border-b border-amber-400'
                : 'hover:text-stone-100'
            }`}
          >
            Friday Presets
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={isExporting ? handleCancelExport : handleExportVideo}
            disabled={isRecording || (!isExporting && dots.length === 0 && strokes.length === 0)}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed text-stone-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 cursor-pointer"
          >
            {isExporting ? <X className="w-4 h-4" /> : <Video className="w-4 h-4" />}
            <span>
              {isExporting
                ? `Cancel (${Math.round(exportProgress * 100)}%)`
                : isRecording
                ? 'Recording...'
                : 'Export Video'}
            </span>
          </button>
        </div>
      </header>

      {/* Main Studio Workspace: Canvas Stage FIRST on mobile so landscape & portrait phones start right on the drawing board */}
      <main
        id="top"
        className="flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-6 py-3 sm:py-5 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start"
      >
        {/* Canvas Stage + Right-Side Tool Rail (First on Mobile, Right on Desktop) */}
        <section
          className={
            isFocusDraw
              ? 'fixed inset-0 z-50 bg-[#12100E] p-2 sm:p-4 flex flex-col justify-center'
              : 'order-1 lg:order-2 lg:col-span-8 flex flex-col gap-3'
          }
        >
          {/* Compact Mobile Mode Switcher */}
          {!isFocusDraw && (
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#191614] border border-stone-800 rounded-lg md:hidden">
              <button
                type="button"
                onClick={() => switchToMode('draw')}
                className={`min-h-[40px] px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'draw'
                    ? 'bg-amber-500 text-stone-950 font-semibold'
                    : 'text-stone-300'
                }`}
              >
                Draw
              </button>
              <button
                type="button"
                onClick={() => switchToMode('upload')}
                className={`min-h-[40px] px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'upload'
                    ? 'bg-amber-500 text-stone-950 font-semibold'
                    : 'text-stone-300'
                }`}
              >
                Photo
              </button>
              <button
                type="button"
                onClick={() => switchToMode('preset')}
                className={`min-h-[40px] px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'preset'
                    ? 'bg-amber-500 text-stone-950 font-semibold'
                    : 'text-stone-300'
                }`}
              >
                Presets
              </button>
            </div>
          )}

          <div
            className={`bg-[#191614] border border-stone-800 rounded-xl p-2.5 sm:p-4 flex flex-col ${
              isFocusDraw ? 'h-full justify-between' : ''
            }`}
          >
            {isRecording && (
              <div className="mb-2 px-4 py-1.5 rounded-lg bg-red-950/80 border border-red-700/80 text-xs font-medium text-red-100 text-center">
                Recording {durationSec}s fallback video… please keep this screen open
              </div>
            )}

            {/* Canvas + Side Tool Rail side-by-side (designed for landscape phone & desktop) */}
            <div
              className={`w-full flex flex-row items-center justify-center gap-2 sm:gap-3 ${
                isFocusDraw ? 'flex-1 min-h-0' : ''
              }`}
            >
              <div className="flex-1 min-w-0 flex items-center justify-center">
                <canvas
                  ref={canvasRef}
                  width={canvasW}
                  height={canvasH}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerLeave={handleCanvasPointerUp}
                  onPointerCancel={handleCanvasPointerUp}
                  className={`rounded-lg max-w-full w-auto h-auto border border-stone-700/80 shadow-2xl touch-none select-none ${
                    isFocusDraw ? 'max-h-[calc(100dvh-64px)]' : 'max-h-[64dvh] lg:max-h-[68vh]'
                  } ${
                    canvasTool === 'move-photo'
                      ? 'cursor-grab active:cursor-grabbing'
                      : canvasTool === 'draw' || canvasTool === 'dots' || canvasTool === 'erase'
                      ? 'cursor-crosshair'
                      : 'cursor-default'
                  }`}
                />
              </div>

              {/* Ergonomic Vertical Side Rail right next to drawing area */}
              {renderSideToolRail()}
            </div>

            {/* Subtle active-tool guide */}
            {!isFocusDraw && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-400">
                <span>
                  {canvasTool === 'move-photo'
                    ? 'Drag anywhere on the canvas to move your photo · Tap Draw when aligned'
                    : canvasTool === 'dots'
                    ? 'Tap anywhere to place a dot · Switch to Draw when ready'
                    : canvasTool === 'draw'
                    ? `Finger/mouse drawing (${drawSymmetry}× symmetry) · Curves smooth automatically`
                    : canvasTool === 'erase'
                    ? 'Tap or swipe across any dot or line to remove it'
                    : 'Previewing hand-drawn video animation'}
                </span>
                <span className="font-mono-tabular text-stone-400">
                  {dots.length} dots · {strokes.length} lines
                </span>
              </div>
            )}

            {/* Playback & Export Transport Bar */}
            {!isFocusDraw && (
              <div className="w-full mt-3 pt-3 border-t border-stone-800 flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono-tabular text-stone-300 w-12 shrink-0">
                    {formatTime(progress * durationSec)}
                  </span>
                  <input
                    aria-label="Video timeline position"
                    type="range"
                    min={0}
                    max={1000}
                    value={Math.round(progress * 1000)}
                    onChange={(e) => {
                      if (isBusyExport) return;
                      const p = Number(e.target.value) / 1000;
                      setIsPlaying(false);
                      setCanvasTool('preview');
                      progressRef.current = p;
                      setProgress(p);
                    }}
                    className="flex-1 cursor-pointer"
                  />
                  <span className="text-xs font-mono-tabular text-stone-400 w-12 text-right shrink-0">
                    {formatTime(durationSec)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusyExport}
                      onClick={() => {
                        if (isPlaying) {
                          setIsPlaying(false);
                        } else {
                          if (progress >= 0.999) {
                            progressRef.current = 0;
                            setProgress(0);
                          }
                          setCanvasTool('preview');
                          setIsPlaying(true);
                        }
                      }}
                      className="min-h-[42px] py-2 px-4 rounded-lg bg-stone-100 hover:bg-white disabled:opacity-50 text-stone-950 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      {isPlaying ? (
                        <>
                          <Pause className="w-3.5 h-3.5" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" />
                          <span>{progress >= 0.999 ? 'Replay' : 'Play'}</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isBusyExport}
                      onClick={() => {
                        setCanvasTool('preview');
                        progressRef.current = 0;
                        setProgress(0);
                        setIsPlaying(true);
                      }}
                      className="min-h-[42px] py-2 px-3.5 rounded-lg bg-stone-800 hover:bg-stone-700 disabled:opacity-50 text-stone-200 text-xs font-medium border border-stone-700 transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restart</span>
                    </button>

                    <select
                      aria-label="Preview playback speed"
                      value={playbackSpeed}
                      disabled={isBusyExport}
                      onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                      className="min-h-[42px] bg-[#12100E] border border-stone-700 rounded-lg px-2.5 py-2 text-xs text-stone-200 font-mono-tabular"
                    >
                      <option value={1}>1× Speed</option>
                      <option value={2}>2× Preview</option>
                      <option value={4}>4× Preview</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusyExport}
                      onClick={handleSavePng}
                      className="min-h-[42px] py-2 px-3.5 rounded-lg bg-stone-800 hover:bg-stone-700 disabled:opacity-50 text-stone-200 text-xs font-medium border border-stone-700 transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>Save PNG</span>
                    </button>

                    {isExporting ? (
                      <button
                        type="button"
                        onClick={handleCancelExport}
                        className="min-h-[42px] py-2 px-4 rounded-lg bg-stone-800 hover:bg-stone-700 text-amber-300 text-xs font-semibold border border-amber-600/60 transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Cancel ({Math.round(exportProgress * 100)}%)</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isRecording || (dots.length === 0 && strokes.length === 0)}
                        onClick={handleExportVideo}
                        className="min-h-[42px] py-2 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{isRecording ? 'Recording...' : 'Download Video'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isRecording || (dots.length === 0 && strokes.length === 0)}
                      onClick={() => {
                        setIsPlaying(false);
                        audioEngineRef.current?.stop();
                        setActivePage('youtube');
                      }}
                      className="min-h-[42px] py-2 px-4 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload YouTube</span>
                    </button>
                  </div>
                </div>

                {isExporting ? (
                  <div className="flex items-center gap-3">
                    <div className="flex-1 h-1.5 bg-stone-800 rounded-sm overflow-hidden">
                      <div
                        className="h-full bg-amber-500 transition-[width] duration-150"
                        style={{width: `${Math.min(100, Math.round(exportProgress * 100))}%`}}
                      />
                    </div>
                    <span className="text-xs text-amber-300 font-mono-tabular shrink-0">
                      {exportStatus || `Downloading ${Math.round(exportProgress * 100)}%`}
                    </span>
                  </div>
                ) : (
                  exportStatus && (
                    <p className="text-xs text-amber-300 font-medium">{exportStatus}</p>
                  )
                )}
              </div>
            )}
          </div>
        </section>

        {/* Left Control Panel (Below Stage on Mobile, Left Sidebar on Desktop) */}
        <aside className="order-2 lg:order-1 lg:col-span-4 bg-[#191614] border border-stone-800 rounded-xl p-5 flex flex-col gap-5">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-stone-100">1. Muggu Source</h2>
              <span className="text-xs text-stone-400 font-mono-tabular">
                {dots.length} dots · {strokes.length} lines
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 bg-[#12100E] border border-stone-800 rounded-lg mb-4">
              <button
                type="button"
                onClick={() => switchToMode('draw')}
                className={`py-2 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'draw'
                    ? 'bg-amber-500 text-stone-950 font-semibold'
                    : 'text-stone-400 hover:text-stone-100'
                }`}
              >
                Draw
              </button>
              <button
                type="button"
                onClick={() => switchToMode('upload')}
                className={`py-2 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'upload'
                    ? 'bg-amber-500 text-stone-950 font-semibold'
                    : 'text-stone-400 hover:text-stone-100'
                }`}
              >
                Upload Photo
              </button>
              <button
                type="button"
                onClick={() => switchToMode('preset')}
                className={`py-2 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  mode === 'preset'
                    ? 'bg-amber-500 text-stone-950 font-semibold'
                    : 'text-stone-400 hover:text-stone-100'
                }`}
              >
                Presets
              </button>
            </div>

            {/* DRAW MODE SETTINGS */}
            {mode === 'draw' && (
              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-xs text-stone-300">Quick Dot Grid</span>
                    <button
                      type="button"
                      onClick={() => setIsGridPickerOpen(true)}
                      className="text-xs font-medium text-amber-300 hover:text-amber-200 cursor-pointer"
                    >
                      More Grids…
                    </button>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[
                      {label: '0', text: 'Empty', make: () => []},
                      {label: '4×4', text: '4×4', make: () => createDotGrid(4, dotGridSpacing)},
                      {label: '5×5', text: '5×5', make: () => createDotGrid(5, dotGridSpacing)},
                      {
                        label: '4×1',
                        text: '4×1',
                        make: () => createDiamondDotGrid(4, 1, 1, dotGridSpacing),
                      },
                      {
                        label: '5×1',
                        text: '5×1',
                        make: () => createDiamondDotGrid(5, 1, 1, dotGridSpacing),
                      },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => applyDotGrid(preset.make(), preset.label)}
                        className={`min-h-[42px] rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                          activeGridLabel === preset.label
                            ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                            : 'bg-[#12100E] border-stone-700 text-stone-300 hover:border-stone-500'
                        }`}
                      >
                        {preset.text}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <label htmlFor="dot-spacing-range" className="text-stone-300">
                      Space Between Dots
                    </label>
                    <span className="font-mono-tabular text-amber-400">
                      {Math.round(((dotGridSpacing - 0.85) / (2.12 - 0.85)) * 60 + 40)}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Tighten dot spacing"
                      onClick={() => rescaleCanvasSpacing(dotGridSpacing - 0.14, true)}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-[#12100E] border border-stone-700 hover:border-stone-500 text-stone-200 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <input
                      id="dot-spacing-range"
                      type="range"
                      min={0.85}
                      max={2.12}
                      step={0.02}
                      value={dotGridSpacing}
                      onChange={(e) => rescaleCanvasSpacing(Number(e.target.value), false)}
                      className="flex-1 cursor-pointer"
                    />
                    <button
                      type="button"
                      aria-label="Widen dot spacing"
                      onClick={() => rescaleCanvasSpacing(dotGridSpacing + 0.14, true)}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-[#12100E] border border-stone-700 hover:border-stone-500 text-stone-200 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="sym-select" className="text-xs text-stone-300">
                    Drawing Symmetry
                  </label>
                  <select
                    id="sym-select"
                    value={drawSymmetry}
                    onChange={(e) => setDrawSymmetry(Number(e.target.value))}
                    className="bg-[#12100E] border border-stone-700 rounded-lg px-2.5 py-2 text-xs text-stone-200"
                  >
                    <option value={1}>1× Freehand</option>
                    <option value={4}>4-Way Muggu</option>
                  </select>
                </div>

                <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={alignTapDots}
                    onChange={(e) => setAlignTapDots(e.target.checked)}
                    className="rounded accent-amber-500"
                  />
                  <span>Auto-align tapped dots into straight rows</span>
                </label>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      pushUndoSnapshot(dots, strokes);
                      setStrokes([]);
                    }}
                    className="min-h-[40px] py-2 px-3 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-medium text-stone-200 cursor-pointer"
                  >
                    Clear Lines Only
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      pushUndoSnapshot(dots, strokes);
                      setDots([]);
                      setStrokes([]);
                      setActiveGridLabel('0');
                    }}
                    className="min-h-[40px] py-2 px-3 rounded-lg bg-red-950/50 hover:bg-red-900/60 border border-red-900/50 text-xs font-medium text-red-200 cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>
              </div>
            )}

            {/* UPLOAD PHOTO WORKFLOW */}
            {mode === 'upload' && (
              <div className="space-y-4">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleImageFile(file);
                    e.target.value = '';
                  }}
                />

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingOver(true);
                  }}
                  onDragLeave={() => setIsDraggingOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingOver(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) handleImageFile(file);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`border border-dashed rounded-xl p-4 text-center cursor-pointer transition-colors ${
                    isDraggingOver
                      ? 'border-amber-400 bg-amber-500/10'
                      : 'border-stone-700 hover:border-amber-500/70 bg-[#12100E]/70'
                  }`}
                >
                  <Upload className="w-5 h-5 text-amber-400 mx-auto mb-2" />
                  <p className="text-sm font-medium text-stone-200">
                    {uploadedDataUrl
                      ? 'Upload Another Paper Drawing'
                      : 'Upload Paper Sketch or Muggu Photo'}
                  </p>
                  <p className="text-xs text-stone-400 mt-1">
                    Pen on paper or chalk on floor · 100% offline in browser
                  </p>
                </div>

                {!uploadedDataUrl && (
                  <button
                    type="button"
                    onClick={handleLoadSamplePaperPhoto}
                    className="w-full min-h-[42px] py-2 px-4 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-medium text-amber-200 border border-stone-700 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Try Sample Paper Sketch</span>
                  </button>
                )}

                {vectorError && (
                  <p className="text-xs text-red-400 bg-red-950/40 border border-red-900/60 rounded-lg px-3 py-2">
                    {vectorError}
                  </p>
                )}

                {uploadedDataUrl && (
                  <div className="space-y-3 pt-1">
                    <div className="flex items-center gap-3">
                      {vectorResult && (
                        <img
                          src={vectorResult.previewDataUrl}
                          alt="Detected muggu lines and dots preview"
                          className="w-16 h-16 rounded-lg object-cover border border-stone-700 shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-stone-200 truncate">
                          {uploadedFileName || 'Uploaded Muggu'}
                        </p>
                        <p className="text-xs text-stone-400 mt-0.5">
                          {isVectorizing
                            ? 'Tracing lines & dots...'
                            : vectorResult
                            ? `${
                                vectorResult.detectedPolarity === 'dark-on-light'
                                  ? 'Dark ink on paper'
                                  : 'White chalk on dark'
                              } · ${vectorResult.stats.dotCount} dots · ${
                                vectorResult.stats.strokeCount
                              } strokes`
                            : 'Ready'}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-2">
                          <button
                            type="button"
                            onClick={() => setIsCropModalOpen(true)}
                            className="py-1.5 px-2.5 rounded-md bg-stone-800 hover:bg-stone-700 text-xs font-medium text-amber-300 border border-stone-700 flex items-center gap-1 cursor-pointer"
                          >
                            <Crop className="w-3 h-3" />
                            <span>Crop Area</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowOriginalOverlay((v) => !v)}
                            className={`py-1.5 px-2.5 rounded-md text-xs font-medium border flex items-center gap-1 cursor-pointer ${
                              showOriginalOverlay
                                ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                                : 'bg-stone-800 border-stone-700 text-stone-300 hover:bg-stone-700'
                            }`}
                          >
                            <Eye className="w-3 h-3" />
                            <span>Compare</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsTracePadActive((prev) => {
                                const next = !prev;
                                if (next) {
                                  setIsPlaying(false);
                                  setProgress(1);
                                  progressRef.current = 1;
                                  setCanvasTool('draw');
                                }
                                return next;
                              });
                            }}
                            className={`py-1.5 px-2.5 rounded-md text-xs font-medium border flex items-center gap-1 cursor-pointer ${
                              isTracePadActive
                                ? 'bg-amber-500 text-stone-950 border-amber-400 font-semibold'
                                : 'bg-stone-800 border-stone-700 text-amber-200 hover:bg-stone-700'
                            }`}
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Trace Over Photo</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {isTracePadActive && (
                      <div className="p-3 rounded-lg bg-[#12100E] border border-amber-500/40 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-amber-300">
                            Trace Over Photo
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setRefOffset({x: 0, y: 0});
                                setRefScale(1);
                              }}
                              className="text-[11px] text-stone-300 hover:text-amber-300 cursor-pointer"
                            >
                              Center Photo
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setIsTracePadActive(false);
                                setShowOriginalOverlay(false);
                                if (canvasTool === 'move-photo') setCanvasTool('draw');
                              }}
                              className="text-[11px] text-stone-400 hover:text-stone-200 cursor-pointer"
                            >
                              Hide
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => selectTool('move-photo')}
                            className={`min-h-[40px] px-2.5 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
                              canvasTool === 'move-photo'
                                ? 'bg-amber-500 text-stone-950 border-amber-400 font-semibold'
                                : 'bg-stone-800 hover:bg-stone-700 border-stone-700 text-stone-200'
                            }`}
                          >
                            <Move className="w-3.5 h-3.5" />
                            <span>Move Photo</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => selectTool('draw')}
                            className={`min-h-[40px] px-2.5 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
                              canvasTool === 'draw'
                                ? 'bg-amber-500 text-stone-950 border-amber-400 font-semibold'
                                : 'bg-stone-800 hover:bg-stone-700 border-stone-700 text-stone-200'
                            }`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Draw Lines</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <div className="flex justify-between text-xs mb-1">
                              <label htmlFor="ref-scale" className="text-stone-300">
                                Photo Size
                              </label>
                              <span className="font-mono-tabular text-amber-400">
                                {Math.round(refScale * 100)}%
                              </span>
                            </div>
                            <input
                              id="ref-scale"
                              type="range"
                              min={40}
                              max={200}
                              value={Math.round(refScale * 100)}
                              onChange={(e) => setRefScale(Number(e.target.value) / 100)}
                              className="w-full cursor-pointer"
                            />
                          </div>

                          <div>
                            <div className="flex justify-between text-xs mb-1">
                              <label htmlFor="ref-opacity" className="text-stone-300">
                                Photo Fade
                              </label>
                              <span className="font-mono-tabular text-amber-400">
                                {Math.round(referenceOpacity * 100)}%
                              </span>
                            </div>
                            <input
                              id="ref-opacity"
                              type="range"
                              min={15}
                              max={80}
                              value={Math.round(referenceOpacity * 100)}
                              onChange={(e) => setReferenceOpacity(Number(e.target.value) / 100)}
                              className="w-full cursor-pointer"
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="trace-sym-select" className="text-xs text-stone-300">
                            Finger Symmetry
                          </label>
                          <select
                            id="trace-sym-select"
                            value={drawSymmetry}
                            onChange={(e) => setDrawSymmetry(Number(e.target.value))}
                            className="bg-[#191614] border border-stone-700 rounded-lg px-2.5 py-1.5 text-xs text-stone-200"
                          >
                            <option value={1}>1× Freehand</option>
                            <option value={4}>4-Way Muggu</option>
                          </select>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                          <button
                            type="button"
                            onClick={() => setIsGridPickerOpen(true)}
                            className="min-h-[38px] px-2 rounded bg-stone-800 hover:bg-stone-700 text-[11px] font-medium text-amber-200 border border-stone-700 cursor-pointer"
                          >
                            Place Grid
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              pushUndoSnapshot(dots, strokes);
                              setStrokes([]);
                              setCanvasTool('draw');
                            }}
                            className="min-h-[38px] px-2 rounded bg-stone-800 hover:bg-stone-700 text-[11px] font-medium text-stone-200 border border-stone-700 cursor-pointer"
                          >
                            Clear Lines
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!vectorResult) return;
                              pushUndoSnapshot(dots, strokes);
                              setDots(vectorResult.dots);
                              setStrokes(vectorResult.strokes);
                            }}
                            className="min-h-[38px] px-2 rounded bg-stone-800 hover:bg-stone-700 text-[11px] font-medium text-stone-200 border border-stone-700 cursor-pointer"
                          >
                            Auto-Trace
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="space-y-2.5 pt-2 border-t border-stone-800/80">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="polarity-select" className="text-xs text-stone-300">
                          Photo Type
                        </label>
                        <select
                          id="polarity-select"
                          value={vectorOptions.polarity}
                          onChange={(e) =>
                            setVectorOptions((prev) => ({
                              ...prev,
                              polarity: e.target.value as PolarityMode,
                            }))
                          }
                          className="bg-[#12100E] border border-stone-700 rounded-lg px-2.5 py-1.5 text-xs text-stone-200"
                        >
                          <option value="auto">Auto Detect</option>
                          <option value="dark-on-light">Pen/Pencil on Paper</option>
                          <option value="light-on-dark">White Chalk on Floor</option>
                        </select>
                      </div>

                      <div>
                        <div className="flex justify-between text-xs mb-1">
                          <label htmlFor="sens-range" className="text-stone-300">
                            Line Sensitivity
                          </label>
                          <span className="font-mono-tabular text-amber-400">
                            {vectorOptions.sensitivity}%
                          </span>
                        </div>
                        <input
                          id="sens-range"
                          type="range"
                          min={10}
                          max={95}
                          value={vectorOptions.sensitivity}
                          onChange={(e) =>
                            setVectorOptions((prev) => ({
                              ...prev,
                              sensitivity: Number(e.target.value),
                            }))
                          }
                          className="w-full cursor-pointer"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-xs mb-1">
                          <label htmlFor="noise-range" className="text-stone-300">
                            Remove Paper Speckles
                          </label>
                          <span className="font-mono-tabular text-amber-400">
                            {vectorOptions.cleanNoise}%
                          </span>
                        </div>
                        <input
                          id="noise-range"
                          type="range"
                          min={0}
                          max={95}
                          value={vectorOptions.cleanNoise}
                          onChange={(e) =>
                            setVectorOptions((prev) => ({
                              ...prev,
                              cleanNoise: Number(e.target.value),
                            }))
                          }
                          className="w-full cursor-pointer"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-xs mb-1">
                          <label htmlFor="smooth-range" className="text-stone-300">
                            Curve Smoothness
                          </label>
                          <span className="font-mono-tabular text-amber-400">
                            {vectorOptions.smoothness}%
                          </span>
                        </div>
                        <input
                          id="smooth-range"
                          type="range"
                          min={0}
                          max={100}
                          value={vectorOptions.smoothness}
                          onChange={(e) =>
                            setVectorOptions((prev) => ({
                              ...prev,
                              smoothness: Number(e.target.value),
                            }))
                          }
                          className="w-full cursor-pointer"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="sym-trace-select" className="text-xs text-stone-300">
                          Preset Symmetry
                        </label>
                        <select
                          id="sym-trace-select"
                          value={vectorOptions.symmetryMode}
                          onChange={(e) =>
                            setVectorOptions((prev) => ({
                              ...prev,
                              symmetryMode: e.target.value as TraceSymmetryMode,
                            }))
                          }
                          className="bg-[#12100E] border border-stone-700 rounded-lg px-2.5 py-1.5 text-xs text-stone-200"
                        >
                          <option value="none">Original Shape</option>
                          <option value="mirror-x">Mirror Left-Right</option>
                          <option value="4-way">4-Way Muggu Symmetry</option>
                        </select>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={vectorOptions.detectDots}
                            onChange={(e) =>
                              setVectorOptions((prev) => ({
                                ...prev,
                                detectDots: e.target.checked,
                              }))
                            }
                            className="rounded accent-amber-500"
                          />
                          <span>Detect Dots First</span>
                        </label>

                        <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={vectorOptions.snapDotsToGrid}
                            onChange={(e) =>
                              setVectorOptions((prev) => ({
                                ...prev,
                                snapDotsToGrid: e.target.checked,
                              }))
                            }
                            className="rounded accent-amber-500"
                          />
                          <span>Align Dots to Grid</span>
                        </label>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* PRESETS WORKFLOW */}
            {mode === 'preset' && (
              <div className="space-y-2">
                {Object.entries(MUGGU_PRESETS).map(([key, preset]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setSelectedPresetKey(key);
                      setDots(preset.dots);
                      setStrokes(preset.strokes);
                      setCanvasTool('preview');
                      setProgress(0);
                      progressRef.current = 0;
                      setIsPlaying(true);
                    }}
                    className={`w-full min-h-[44px] text-left px-3.5 py-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                      selectedPresetKey === key
                        ? 'bg-amber-500/15 border-amber-500 text-amber-200'
                        : 'bg-[#12100E] border-stone-800 text-stone-300 hover:border-stone-600'
                    }`}
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <hr className="border-stone-800" />

          {/* Hand, Floor & Channel Branding */}
          <div className="space-y-3.5">
            <h2 className="text-sm font-semibold text-stone-100">2. Hand, Floor &amp; Branding</h2>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="floor-select" className="block text-xs text-stone-400 mb-1">
                  Background
                </label>
                <select
                  id="floor-select"
                  value={floorTheme}
                  onChange={(e) => setFloorTheme(e.target.value as FloorTheme)}
                  className="w-full bg-[#12100E] border border-stone-700 rounded-lg px-2.5 py-2 text-xs text-stone-200"
                >
                  <option value="terracotta">Terracotta Clay</option>
                  <option value="slate">Dark Slate</option>
                  <option value="charcoal">Matte Charcoal</option>
                  <option value="paper">Cream Paper</option>
                  <option value="custom">Custom Photo</option>
                </select>
              </div>

              <div>
                <label htmlFor="aspect-select" className="block text-xs text-stone-400 mb-1">
                  Video Size
                </label>
                <select
                  id="aspect-select"
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                  className="w-full bg-[#12100E] border border-stone-700 rounded-lg px-2.5 py-2 text-xs text-stone-200"
                >
                  <option value="16:9">16:9 YouTube</option>
                  <option value="9:16">9:16 Shorts / Reels</option>
                </select>
              </div>
            </div>

            {floorTheme === 'custom' && (
              <div className="bg-[#12100E] border border-stone-800 rounded-lg p-3 space-y-2.5">
                <input
                  ref={bgFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleCustomBgFile(f);
                    e.target.value = '';
                  }}
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-stone-300 truncate">
                    {customBgName || 'Choose any floor or photo'}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => bgFileInputRef.current?.click()}
                      className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-semibold cursor-pointer"
                    >
                      {customBgImage ? 'Change' : 'Upload Photo'}
                    </button>
                    {customBgImage && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomBgImage(null);
                          setCustomBgName('');
                          setFloorTheme('terracotta');
                        }}
                        className="px-2 py-1 rounded bg-stone-800 hover:bg-stone-700 text-stone-300 text-xs cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {customBgImage && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="grid grid-cols-2 gap-1 p-0.5 bg-[#191614] border border-stone-800 rounded-md">
                        <button
                          type="button"
                          onClick={() => setCustomBgFit('cover')}
                          className={`py-1 rounded text-[11px] font-medium cursor-pointer ${
                            customBgFit === 'cover'
                              ? 'bg-amber-500 text-stone-950 font-semibold'
                              : 'text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          Fill Frame
                        </button>
                        <button
                          type="button"
                          onClick={() => setCustomBgFit('contain')}
                          className={`py-1 rounded text-[11px] font-medium cursor-pointer ${
                            customBgFit === 'contain'
                              ? 'bg-amber-500 text-stone-950 font-semibold'
                              : 'text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          Fit Photo
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1 p-0.5 bg-[#191614] border border-stone-800 rounded-md">
                        <button
                          type="button"
                          onClick={() => setCustomBgLightText(false)}
                          className={`py-1 rounded text-[11px] font-medium cursor-pointer ${
                            !customBgLightText
                              ? 'bg-amber-500 text-stone-950 font-semibold'
                              : 'text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          White Chalk
                        </button>
                        <button
                          type="button"
                          onClick={() => setCustomBgLightText(true)}
                          className={`py-1 rounded text-[11px] font-medium cursor-pointer ${
                            customBgLightText
                              ? 'bg-amber-500 text-stone-950 font-semibold'
                              : 'text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          Dark Ink
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] mb-1">
                        <label htmlFor="bg-dim-range" className="text-stone-400">
                          Background Dim (for line clarity)
                        </label>
                        <span className="font-mono-tabular text-amber-400">
                          {Math.round(customBgDim * 100)}%
                        </span>
                      </div>
                      <input
                        id="bg-dim-range"
                        type="range"
                        min={0}
                        max={70}
                        step={5}
                        value={Math.round(customBgDim * 100)}
                        onChange={(e) => setCustomBgDim(Number(e.target.value) / 100)}
                        className="w-full cursor-pointer"
                      />
                    </div>
                  </>
                )}
              </div>
            )}

            <div>
              <label htmlFor="hand-select" className="block text-xs text-stone-400 mb-1">
                Drawing Hand
              </label>
              <select
                id="hand-select"
                value={handStyle}
                onChange={(e) => setHandStyle(e.target.value as HandStyle)}
                className="w-full bg-[#12100E] border border-stone-700 rounded-lg px-2.5 py-2 text-xs text-stone-200"
              >
                <option value="pencil">Hand with Pencil</option>
                <option value="powder">Rice Flour Pinch</option>
                <option value="custom">Custom Hand PNG</option>
                <option value="none">No Hand</option>
              </select>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="dur-input" className="text-stone-400">
                  Video Length (4s – 10m)
                </label>
                <span className="font-mono-tabular text-amber-300 font-medium">
                  {formatTime(durationSec)}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isBusyExport}
                  onClick={() => updateDurationSec(durationSec - 5)}
                  className="px-2.5 py-2 rounded-lg bg-[#12100E] hover:bg-stone-800 border border-stone-700 disabled:opacity-50 text-xs font-mono-tabular text-stone-200 cursor-pointer"
                  aria-label="Decrease video length by 5 seconds"
                >
                  -5s
                </button>
                <div className="relative flex-1">
                  <input
                    id="dur-input"
                    type="number"
                    min={4}
                    max={600}
                    step={1}
                    disabled={isBusyExport}
                    value={durationDraft}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setDurationDraft(raw);
                      const parsed = Number(raw);
                      if (Number.isFinite(parsed) && parsed >= 4 && parsed <= 600) {
                        setDurationSec(Math.round(parsed));
                      }
                    }}
                    onBlur={() => {
                      const parsed = Number(durationDraft);
                      if (Number.isFinite(parsed) && parsed > 0) {
                        updateDurationSec(parsed);
                      } else {
                        setDurationDraft(String(durationSec));
                      }
                    }}
                    className="w-full bg-[#12100E] border border-stone-700 rounded-lg pl-3 pr-10 py-2 text-xs font-mono-tabular text-stone-100 disabled:opacity-50"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-stone-400">
                    sec
                  </span>
                </div>
                <button
                  type="button"
                  disabled={isBusyExport}
                  onClick={() => updateDurationSec(durationSec + 5)}
                  className="px-2.5 py-2 rounded-lg bg-[#12100E] hover:bg-stone-800 border border-stone-700 disabled:opacity-50 text-xs font-mono-tabular text-stone-200 cursor-pointer"
                  aria-label="Increase video length by 5 seconds"
                >
                  +5s
                </button>
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {[
                  {label: '15s', sec: 15},
                  {label: '30s', sec: 30},
                  {label: '60s', sec: 60},
                  {label: '2m', sec: 120},
                  {label: '3m', sec: 180},
                ].map((preset) => (
                  <button
                    key={preset.sec}
                    type="button"
                    disabled={isBusyExport}
                    onClick={() => updateDurationSec(preset.sec)}
                    className={`py-1.5 rounded-md border text-[11px] font-mono-tabular font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                      durationSec === preset.sec
                        ? 'bg-amber-500 border-amber-400 text-stone-950 font-semibold'
                        : 'bg-[#12100E] border-stone-700 text-stone-300 hover:border-stone-500'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {handStyle === 'custom' && (
              <div className="flex items-center justify-between gap-2 bg-[#12100E] border border-stone-800 rounded-lg px-3 py-2">
                <input
                  ref={handFileInputRef}
                  type="file"
                  accept="image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleCustomHandFile(f);
                    e.target.value = '';
                  }}
                />
                <span className="text-xs text-stone-300 truncate">
                  {customHandName || 'Upload transparent hand PNG'}
                </span>
                <button
                  type="button"
                  onClick={() => handFileInputRef.current?.click()}
                  className="px-2.5 py-1 rounded bg-stone-800 hover:bg-stone-700 text-xs text-amber-300 shrink-0 cursor-pointer"
                >
                  Browse
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label htmlFor="stroke-w" className="text-stone-400">
                    Line Width
                  </label>
                  <span className="font-mono-tabular text-amber-400">{strokeWidth.toFixed(1)}px</span>
                </div>
                <input
                  id="stroke-w"
                  type="range"
                  min={2.5}
                  max={10}
                  step={0.5}
                  value={strokeWidth}
                  onChange={(e) => setStrokeWidth(Number(e.target.value))}
                  className="w-full cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label htmlFor="dot-r" className="text-stone-400">
                    Dot Size
                  </label>
                  <span className="font-mono-tabular text-amber-400">{dotRadius.toFixed(1)}px</span>
                </div>
                <input
                  id="dot-r"
                  type="range"
                  min={3}
                  max={11}
                  step={0.5}
                  value={dotRadius}
                  onChange={(e) => setDotRadius(Number(e.target.value))}
                  className="w-full cursor-pointer"
                />
              </div>
            </div>

            {handStyle !== 'none' && (
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label htmlFor="hand-s" className="text-stone-400">
                    Hand Size
                  </label>
                  <span className="font-mono-tabular text-amber-400">
                    {Math.round(handScale * 100)}%
                  </span>
                </div>
                <input
                  id="hand-s"
                  type="range"
                  min={0.65}
                  max={1.35}
                  step={0.05}
                  value={handScale}
                  onChange={(e) => setHandScale(Number(e.target.value))}
                  className="w-full cursor-pointer"
                />
              </div>
            )}

            <div>
              <label htmlFor="channel-name" className="block text-xs text-stone-400 mb-1">
                Channel Name (Watermark &amp; Pencil)
              </label>
              <input
                id="channel-name"
                type="text"
                value={channelName}
                onChange={(e) => setChannelName(e.target.value)}
                placeholder="e.g. Lakshmi Rangoli"
                className="w-full bg-[#12100E] border border-stone-700 rounded-lg px-3 py-2 text-xs text-stone-100 focus:outline-none focus:border-amber-500"
              />
              <div className="flex items-center gap-4 mt-2">
                <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showWatermark}
                    onChange={(e) => setShowWatermark(e.target.checked)}
                    className="rounded accent-amber-500"
                  />
                  <span>Corner Title</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPencilBrand}
                    onChange={(e) => setShowPencilBrand(e.target.checked)}
                    className="rounded accent-amber-500"
                  />
                  <span>Pencil Text</span>
                </label>
              </div>
            </div>
          </div>

          <hr className="border-stone-800" />

          {/* Background Music */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-stone-100">3. Background Music</h2>
              <button
                type="button"
                onClick={() => setPreviewAudioEnabled((v) => !v)}
                className="text-xs text-stone-300 hover:text-amber-300 flex items-center gap-1 cursor-pointer"
              >
                {previewAudioEnabled ? (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                    <span>Preview On</span>
                  </>
                ) : (
                  <>
                    <VolumeX className="w-3.5 h-3.5 text-stone-500" />
                    <span>Preview Muted</span>
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 bg-[#12100E] border border-stone-800 rounded-lg">
              <button
                type="button"
                onClick={() => setAudioMode('builtin')}
                className={`min-h-[38px] py-1.5 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  audioMode === 'builtin'
                    ? 'bg-stone-800 text-amber-300'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                Soft Piano
              </button>
              <button
                type="button"
                onClick={() => audioFileInputRef.current?.click()}
                className={`min-h-[38px] py-1.5 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  audioMode === 'custom'
                    ? 'bg-stone-800 text-amber-300'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                My MP3
              </button>
              <button
                type="button"
                onClick={() => setAudioMode('none')}
                className={`min-h-[38px] py-1.5 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  audioMode === 'none'
                    ? 'bg-stone-800 text-amber-300'
                    : 'text-stone-400 hover:text-stone-200'
                }`}
              >
                Silent
              </button>
            </div>

            <input
              ref={audioFileInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleCustomAudioFile(f);
                e.target.value = '';
              }}
            />
            {audioMode === 'custom' && customAudioName && (
              <p className="text-xs text-stone-400 flex items-center gap-1.5 truncate">
                <Music className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate">{customAudioName}</span>
              </p>
            )}
          </div>
        </aside>
      </main>

      {isCropModalOpen && uploadedDataUrl && (
        <PhotoCropModal
          imageSrc={uploadedDataUrl}
          initialCrop={vectorOptions.crop}
          onApply={(crop) => {
            setVectorOptions((prev) => ({...prev, crop}));
            setIsCropModalOpen(false);
          }}
          onClose={() => setIsCropModalOpen(false)}
        />
      )}

      {isGridPickerOpen && (
        <DotGridModal
          initialSpacing={dotGridSpacing}
          onSelectGrid={(newDots, label, spacing) => {
            applyDotGrid(newDots, label, spacing);
            setIsGridPickerOpen(false);
          }}
          onClose={() => setIsGridPickerOpen(false)}
        />
      )}
    </div>
  );
}
