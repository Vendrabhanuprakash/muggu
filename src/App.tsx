import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Crop,
  Download,
  Eraser,
  Eye,
  Image as ImageIcon,
  Music,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {PhotoCropModal} from './components/PhotoCropModal';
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
import {createDotGrid, createSamplePaperSketchDataUrl, MUGGU_PRESETS, rotatePoint} from './utils/mugguPresets';
import {
  buildAnimationTimeline,
  buildFloorBackground,
  canvasToNorm,
  getCanvasDimensions,
  renderMugguFrame,
} from './utils/mugguRenderer';
import {vectorizeMugguImage} from './utils/mugguVectorizer';

type TouchUpTool = 'none' | 'brush-erase' | 'add-dot' | 'draw-stroke';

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
  const handFileInputRef = useRef<HTMLInputElement | null>(null);
  const audioFileInputRef = useRef<HTMLInputElement | null>(null);

  // Studio mode & active muggu geometry
  const [mode, setMode] = useState<StudioMode>('upload');
  const [selectedPresetKey, setSelectedPresetKey] = useState<string>('sukravaram-diya');

  // Upload & vectorization state
  const [uploadedDataUrl, setUploadedDataUrl] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [vectorOptions, setVectorOptions] = useState<VectorizeOptions>(DEFAULT_VECTOR_OPTIONS);
  const [vectorResult, setVectorResult] = useState<VectorizeResult | null>(null);
  const [isVectorizing, setIsVectorizing] = useState<boolean>(false);
  const [vectorError, setVectorError] = useState<string | null>(null);
  const [touchUpTool, setTouchUpTool] = useState<TouchUpTool>('none');
  const [isCropModalOpen, setIsCropModalOpen] = useState<boolean>(false);
  const [showOriginalOverlay, setShowOriginalOverlay] = useState<boolean>(false);
  const [referenceImageEl, setReferenceImageEl] = useState<HTMLImageElement | null>(null);
  const isFreshUploadRef = useRef<boolean>(false);

  // Active dots & strokes used for animation
  const [dots, setDots] = useState<Point[]>(() => MUGGU_PRESETS['sukravaram-diya'].dots);
  const [strokes, setStrokes] = useState<Stroke[]>(() => MUGGU_PRESETS['sukravaram-diya'].strokes);
  const undoStackRef = useRef<Array<{dots: Point[]; strokes: Stroke[]}>>([]);

  // Draw / Touch-up pointer state
  const [drawGridSize, setDrawGridSize] = useState<number>(5);
  const [drawSymmetry, setDrawSymmetry] = useState<number>(4);
  const activeDrawStrokeRef = useRef<Point[] | null>(null);
  const activeStrokePushedRef = useRef<boolean>(false);
  const isBrushingEraseRef = useRef<boolean>(false);

  // Visual & video configuration
  const [floorTheme, setFloorTheme] = useState<FloorTheme>('terracotta');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [handStyle, setHandStyle] = useState<HandStyle>('pencil');
  const [handScale, setHandScale] = useState<number>(1.0);
  const [strokeWidth, setStrokeWidth] = useState<number>(5.5);
  const [dotRadius, setDotRadius] = useState<number>(6.0);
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
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [progress, setProgress] = useState<number>(0);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);

  const progressRef = useRef<number>(progress);
  progressRef.current = progress;

  const {width: canvasW, height: canvasH} = useMemo(
    () => getCanvasDimensions(aspectRatio),
    [aspectRatio]
  );

  const timeline = useMemo(() => buildAnimationTimeline(dots, strokes), [dots, strokes]);

  const pushUndoSnapshot = useCallback((d: Point[], s: Stroke[]) => {
    undoStackRef.current.push({
      dots: d.map((p) => ({...p})),
      strokes: s.map((st) => st.map((p) => ({...p}))),
    });
    if (undoStackRef.current.length > 25) {
      undoStackRef.current.shift();
    }
  }, []);

  const handleUndoEdit = () => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    setDots(prev.dots);
    setStrokes(prev.strokes);
  };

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

        const refImg = new Image();
        refImg.onload = () => {
          if (!cancelled) setReferenceImageEl(refImg);
        };
        refImg.src = res.croppedDataUrl;

        if (isFreshUploadRef.current) {
          isFreshUploadRef.current = false;
          setProgress(0);
          progressRef.current = 0;
          setIsPlaying(true);
        } else {
          // When adjusting trace sliders, show the complete traced design immediately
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

  const getFloorCanvas = useCallback((): HTMLCanvasElement => {
    const key = `${canvasW}x${canvasH}-${floorTheme}`;
    if (floorCacheRef.current && floorCacheRef.current.key === key) {
      return floorCacheRef.current.canvas;
    }
    const floor = buildFloorBackground(canvasW, canvasH, floorTheme);
    floorCacheRef.current = {key, canvas: floor};
    return floor;
  }, [canvasW, canvasH, floorTheme]);

  // Draw single frame helper
  const drawFrameAt = useCallback(
    (p: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const floorCanvas = getFloorCanvas();
      const shouldShowRef =
        !isRecording && mode === 'upload' && showOriginalOverlay && referenceImageEl;

      renderMugguFrame(ctx, floorCanvas, dots, strokes, timeline, p, {
        floorTheme,
        aspectRatio,
        handStyle: touchUpTool !== 'none' || activeDrawStrokeRef.current ? 'none' : handStyle,
        handScale,
        channelName,
        showWatermark,
        showPencilBrand,
        strokeWidth,
        dotRadius,
        customHandImage,
        referenceImage: shouldShowRef ? referenceImageEl : null,
        referenceOpacity: shouldShowRef ? 0.34 : 0,
      });
    },
    [
      getFloorCanvas,
      isRecording,
      mode,
      showOriginalOverlay,
      referenceImageEl,
      dots,
      strokes,
      timeline,
      floorTheme,
      aspectRatio,
      touchUpTool,
      handStyle,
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
        setMode('upload');
        setTouchUpTool('none');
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
    setMode('upload');
    setTouchUpTool('none');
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
    setTouchUpTool('none');
    undoStackRef.current = [];
    if (nextMode === 'preset') {
      const p = MUGGU_PRESETS[selectedPresetKey] ?? MUGGU_PRESETS['sukravaram-diya'];
      setDots(p.dots);
      setStrokes(p.strokes);
      setProgress(0);
      setIsPlaying(true);
    } else if (nextMode === 'draw') {
      setDots(createDotGrid(drawGridSize));
      setStrokes([]);
      setProgress(1);
      setIsPlaying(false);
    } else if (nextMode === 'upload') {
      if (vectorResult) {
        setDots(vectorResult.dots);
        setStrokes(vectorResult.strokes);
        setProgress(0);
        setIsPlaying(true);
      }
    }
  };

  // Pointer helpers for Draw Mode and Upload Touch-Up Tools
  const getPointerNorm = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const canvas = canvasRef.current;
    if (!canvas) return {x: 0, y: 0};
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const py = ((e.clientY - rect.top) / rect.height) * canvas.height;
    return canvasToNorm(px, py, canvas.width, canvas.height);
  };

  const eraseAtPoint = (pt: Point) => {
    const brushRadius = 0.085;
    setDots((prev) => prev.filter((d) => Math.hypot(d.x - pt.x, d.y - pt.y) > brushRadius));
    setStrokes((prev) => {
      const next: Stroke[] = [];
      for (const stroke of prev) {
        // Split stroke around erased points so wiping a stray tail doesn't delete a connected curve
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
    if (isRecording) return;
    const pt = getPointerNorm(e);

    if (mode === 'upload' && touchUpTool !== 'none') {
      setIsPlaying(false);
      setProgress(1);
      progressRef.current = 1;
      pushUndoSnapshot(dots, strokes);

      if (touchUpTool === 'add-dot') {
        setDots((prev) => [...prev, pt]);
      } else if (touchUpTool === 'brush-erase') {
        isBrushingEraseRef.current = true;
        eraseAtPoint(pt);
      } else if (touchUpTool === 'draw-stroke') {
        activeDrawStrokeRef.current = [pt];
        activeStrokePushedRef.current = false;
      }
      return;
    }

    if (mode === 'draw') {
      setIsPlaying(false);
      setProgress(1);
      progressRef.current = 1;
      activeDrawStrokeRef.current = [pt];
      activeStrokePushedRef.current = false;
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isBrushingEraseRef.current && mode === 'upload' && touchUpTool === 'brush-erase') {
      eraseAtPoint(getPointerNorm(e));
      return;
    }

    const active = activeDrawStrokeRef.current;
    if (!active) return;
    const pt = getPointerNorm(e);
    const last = active[active.length - 1];
    if (Math.hypot(pt.x - last.x, pt.y - last.y) < 0.012) return;

    active.push(pt);
    const sym = mode === 'draw' ? drawSymmetry : 1;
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
    activeDrawStrokeRef.current = null;
    activeStrokePushedRef.current = false;
    isBrushingEraseRef.current = false;
  };

  // Export clean video (100% browser-native MediaRecorder)
  const handleExportVideo = () => {
    if (isRecording) return;
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      setExportStatus('Video recording requires a modern browser like Chrome, Edge, or Firefox.');
      return;
    }

    setExportStatus(null);
    setTouchUpTool('none');
    setShowOriginalOverlay(false);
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
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = (channelName.trim() || 'muggu').toLowerCase().replace(/[^a-z0-9]+/g, '_');
      a.href = url;
      a.download = `${slug}_tutorial_${Date.now()}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
      setExportStatus(
        `Saved ${ext.toUpperCase()} video (${(blob.size / (1024 * 1024)).toFixed(1)} MB)`
      );
    };

    recorder.start(250);
  };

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

  return (
    <div className="min-h-screen flex flex-col bg-[#12100E] text-[#F5F0E8]">
      {/* Top Bar Contract: 3 zones — Wordmark · Nav Links · 1 Primary Action */}
      <header className="border-b border-stone-800/90 bg-[#161310] px-6 py-3.5 flex items-center justify-between gap-8">
        <a
          href="#top"
          className="font-display text-xl font-bold tracking-tight text-stone-100 whitespace-nowrap shrink-0"
        >
          Muggu Studio
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-stone-400">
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
            onClick={() => switchToMode('draw')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
              mode === 'draw'
                ? 'text-amber-400 border-b border-amber-400'
                : 'hover:text-stone-100'
            }`}
          >
            Draw &amp; Symmetry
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

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleExportVideo}
            disabled={isRecording || (dots.length === 0 && strokes.length === 0)}
            className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed text-stone-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 cursor-pointer"
          >
            <Video className="w-4 h-4" />
            <span>{isRecording ? 'Recording Video...' : 'Export Video'}</span>
          </button>
        </div>
      </header>

      {/* Main Two-Zone Studio Workspace */}
      <main
        id="top"
        className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
      >
        {/* Left Control Panel */}
        <aside className="lg:col-span-4 bg-[#191614] border border-stone-800 rounded-xl p-5 flex flex-col gap-5">
          {/* Source Mode Selector */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-stone-100">1. Muggu Source</h2>
              <span className="text-xs text-stone-400 font-mono-tabular">
                {dots.length} dots · {strokes.length} strokes
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 bg-[#12100E] border border-stone-800 rounded-lg mb-4">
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
                    className="w-full py-2 px-4 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-medium text-amber-200 border border-stone-700 transition-colors flex items-center justify-center gap-2 cursor-pointer"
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
                            ? `${vectorResult.detectedPolarity === 'dark-on-light' ? 'Dark ink on paper' : 'White chalk on dark'} · ${vectorResult.stats.dotCount} dots · ${vectorResult.stats.strokeCount} strokes`
                            : 'Ready'}
                        </p>
                        <div className="flex items-center gap-2 mt-2">
                          <button
                            type="button"
                            onClick={() => setIsCropModalOpen(true)}
                            className="py-1 px-2.5 rounded-md bg-stone-800 hover:bg-stone-700 text-xs font-medium text-amber-300 border border-stone-700 flex items-center gap-1 cursor-pointer"
                          >
                            <Crop className="w-3 h-3" />
                            <span>Crop Area</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowOriginalOverlay((v) => !v)}
                            className={`py-1 px-2.5 rounded-md text-xs font-medium border flex items-center gap-1 cursor-pointer ${
                              showOriginalOverlay
                                ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                                : 'bg-stone-800 border-stone-700 text-stone-300 hover:bg-stone-700'
                            }`}
                          >
                            <Eye className="w-3 h-3" />
                            <span>Compare Photo</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Trace Sensitivity & Cleanup Controls */}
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

                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={vectorOptions.ignoreEdgeBars}
                            onChange={(e) =>
                              setVectorOptions((prev) => ({
                                ...prev,
                                ignoreEdgeBars: e.target.checked,
                              }))
                            }
                            className="rounded accent-amber-500"
                          />
                          <span>Ignore Edge Borders</span>
                        </label>
                      </div>
                    </div>

                    {/* Touch-Up & Cleanup Tools */}
                    <div className="pt-2 border-t border-stone-800/80 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-stone-300">
                          Clean Up / Touch-Up
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleUndoEdit}
                            className="text-xs text-stone-400 hover:text-amber-300 flex items-center gap-1 cursor-pointer"
                          >
                            <Undo2 className="w-3 h-3" />
                            <span>Undo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              pushUndoSnapshot(dots, strokes);
                              setDots([]);
                            }}
                            className="text-xs text-stone-400 hover:text-red-300 flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Clear Dots</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setTouchUpTool((t) => (t === 'brush-erase' ? 'none' : 'brush-erase'))
                          }
                          className={`py-1.5 px-2 rounded-lg text-xs font-medium border transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                            touchUpTool === 'brush-erase'
                              ? 'bg-amber-500 text-stone-950 border-amber-500'
                              : 'bg-[#12100E] text-stone-300 border-stone-700 hover:border-stone-500'
                          }`}
                        >
                          <Eraser className="w-3.5 h-3.5" />
                          <span>Erase</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setTouchUpTool((t) => (t === 'add-dot' ? 'none' : 'add-dot'))
                          }
                          className={`py-1.5 px-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                            touchUpTool === 'add-dot'
                              ? 'bg-amber-500 text-stone-950 border-amber-500'
                              : 'bg-[#12100E] text-stone-300 border-stone-700 hover:border-stone-500'
                          }`}
                        >
                          + Dot
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setTouchUpTool((t) => (t === 'draw-stroke' ? 'none' : 'draw-stroke'))
                          }
                          className={`py-1.5 px-2 rounded-lg text-xs font-medium border transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                            touchUpTool === 'draw-stroke'
                              ? 'bg-amber-500 text-stone-950 border-amber-500'
                              : 'bg-[#12100E] text-stone-300 border-stone-700 hover:border-stone-500'
                          }`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Draw</span>
                        </button>
                      </div>

                      {touchUpTool !== 'none' && (
                        <p className="text-xs text-amber-300">
                          {touchUpTool === 'brush-erase'
                            ? 'Drag over any stray dots or marks on the stage to wipe them clean. Click Erase again when done.'
                            : touchUpTool === 'add-dot'
                            ? 'Click anywhere on the stage to place a dot. Click + Dot again when done.'
                            : 'Draw missing lines directly on the stage. Click Draw again when done.'}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* DRAW MODE WORKFLOW */}
            {mode === 'draw' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="sym-select" className="text-xs text-stone-300">
                    Radial Symmetry
                  </label>
                  <select
                    id="sym-select"
                    value={drawSymmetry}
                    onChange={(e) => setDrawSymmetry(Number(e.target.value))}
                    className="bg-[#12100E] border border-stone-700 rounded-lg px-2.5 py-1.5 text-xs text-stone-200"
                  >
                    <option value={1}>1× Freehand</option>
                    <option value={4}>4-Way Muggu</option>
                    <option value={8}>8-Way Mandala</option>
                  </select>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="grid-select" className="text-xs text-stone-300">
                    Dot Grid (Chukkalu)
                  </label>
                  <select
                    id="grid-select"
                    value={drawGridSize}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      setDrawGridSize(n);
                      setDots(createDotGrid(n));
                    }}
                    className="bg-[#12100E] border border-stone-700 rounded-lg px-2.5 py-1.5 text-xs text-stone-200"
                  >
                    <option value={0}>No Dots</option>
                    <option value={4}>4 × 4 Dots</option>
                    <option value={5}>5 × 5 Dots</option>
                    <option value={7}>7 × 7 Dots</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setStrokes((prev) =>
                        prev.length >= drawSymmetry
                          ? prev.slice(0, prev.length - drawSymmetry)
                          : prev.slice(0, -1)
                      )
                    }
                    className="py-2 px-3 rounded-lg bg-stone-800 hover:bg-stone-700 text-xs font-medium text-stone-200 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span>Undo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStrokes([])}
                    className="py-2 px-3 rounded-lg bg-red-950/50 hover:bg-red-900/60 border border-red-900/50 text-xs font-medium text-red-200 cursor-pointer"
                  >
                    Clear Lines
                  </button>
                </div>
                <p className="text-xs text-stone-400">
                  Draw directly on the terracotta stage, then press Play or Export Video.
                </p>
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
                      setProgress(0);
                      setIsPlaying(true);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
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

            <div className="grid grid-cols-2 gap-2.5">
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

              <div>
                <label htmlFor="dur-select" className="block text-xs text-stone-400 mb-1">
                  Video Length
                </label>
                <select
                  id="dur-select"
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value))}
                  className="w-full bg-[#12100E] border border-stone-700 rounded-lg px-2.5 py-2 text-xs text-stone-200"
                >
                  <option value={12}>12 seconds</option>
                  <option value={22}>22 seconds</option>
                  <option value={35}>35 seconds</option>
                  <option value={60}>60 seconds</option>
                </select>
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
                className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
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
                className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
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
                className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer ${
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

        {/* Right Video Preview & Export Stage */}
        <section className="lg:col-span-8 flex flex-col gap-4">
          <div className="bg-[#191614] border border-stone-800 rounded-xl p-4 sm:p-5 flex flex-col items-center justify-center relative">
            {isRecording && (
              <div className="mb-3 px-4 py-1.5 rounded-lg bg-red-950/80 border border-red-700/80 text-xs font-medium text-red-100">
                Recording full {durationSec}s hand-drawn video… please keep this tab open
              </div>
            )}

            <div className="w-full flex items-center justify-center">
              <canvas
                ref={canvasRef}
                width={canvasW}
                height={canvasH}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerLeave={handleCanvasPointerUp}
                className={`rounded-lg max-w-full max-h-[68vh] w-auto h-auto border border-stone-700/80 shadow-2xl ${
                  mode === 'draw' || touchUpTool !== 'none' ? 'cursor-crosshair' : 'cursor-default'
                }`}
              />
            </div>

            {/* Playback & Export Transport Bar */}
            <div className="w-full mt-4 pt-4 border-t border-stone-800 flex flex-col gap-3">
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
                    if (isRecording) return;
                    const p = Number(e.target.value) / 1000;
                    setIsPlaying(false);
                    progressRef.current = p;
                    setProgress(p);
                  }}
                  className="flex-1 cursor-pointer"
                />
                <span className="text-xs font-mono-tabular text-stone-400 w-12 text-right shrink-0">
                  {formatTime(durationSec)}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isRecording}
                    onClick={() => {
                      if (progress >= 1) {
                        progressRef.current = 0;
                        setProgress(0);
                      }
                      setTouchUpTool('none');
                      setIsPlaying((p) => !p);
                    }}
                    className="py-2 px-4 rounded-lg bg-stone-100 hover:bg-white disabled:opacity-50 text-stone-950 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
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
                    disabled={isRecording}
                    onClick={() => {
                      setTouchUpTool('none');
                      progressRef.current = 0;
                      setProgress(0);
                      setIsPlaying(true);
                    }}
                    className="py-2 px-3.5 rounded-lg bg-stone-800 hover:bg-stone-700 disabled:opacity-50 text-stone-200 text-xs font-medium border border-stone-700 transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restart</span>
                  </button>

                  <select
                    aria-label="Preview playback speed"
                    value={playbackSpeed}
                    disabled={isRecording}
                    onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                    className="bg-[#12100E] border border-stone-700 rounded-lg px-2.5 py-2 text-xs text-stone-200 font-mono-tabular"
                  >
                    <option value={1}>1× Speed</option>
                    <option value={2}>2× Preview</option>
                    <option value={4}>4× Preview</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSavePng}
                    className="py-2 px-3.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-medium border border-stone-700 transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Save PNG</span>
                  </button>

                  <button
                    type="button"
                    disabled={isRecording || (dots.length === 0 && strokes.length === 0)}
                    onClick={handleExportVideo}
                    className="py-2 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isRecording ? 'Recording...' : 'Download Video'}</span>
                  </button>
                </div>
              </div>

              {exportStatus && (
                <p className="text-xs text-amber-300 font-medium">{exportStatus}</p>
              )}
            </div>
          </div>
        </section>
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
    </div>
  );
}
