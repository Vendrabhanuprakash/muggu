import {
  ArrayBufferTarget as Mp4ArrayBufferTarget,
  Muxer as Mp4Muxer,
} from 'mp4-muxer';
import {
  ArrayBufferTarget as WebmArrayBufferTarget,
  Muxer as WebmMuxer,
} from 'webm-muxer';
import {Point, Stroke} from '../types/muggu';
import {BuiltTimeline, RenderConfig, renderMugguFrame} from './mugguRenderer';

export interface FastExportOptions {
  width: number;
  height: number;
  durationSec: number;
  fps?: number;
  dots: Point[];
  strokes: Stroke[];
  timeline: BuiltTimeline;
  floorCanvas: HTMLCanvasElement;
  renderConfig: RenderConfig;
  audioBuffer: AudioBuffer | null;
  onProgress?: (ratio: number, statusText: string) => void;
  signal?: AbortSignal;
}

export interface FastExportResult {
  blob: Blob;
  ext: 'mp4' | 'webm';
  mimeType: string;
}

interface SelectedPipeline {
  container: 'mp4' | 'webm';
  videoCodec: string;
  muxerVideoCodec: string;
  audioCodec: string | null;
  muxerAudioCodec: string | null;
}

async function detectSupportedPipeline(
  width: number,
  height: number,
  fps: number,
  audioBuffer: AudioBuffer | null
): Promise<SelectedPipeline | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }

  const videoBitrate = 5_500_000;
  const audioSupportedFor = async (codec: string): Promise<boolean> => {
    if (!audioBuffer) return true;
    if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return false;
    try {
      const res = await AudioEncoder.isConfigSupported({
        codec,
        sampleRate: audioBuffer.sampleRate,
        numberOfChannels: audioBuffer.numberOfChannels,
        bitrate: 128_000,
      });
      return Boolean(res.supported);
    } catch {
      return false;
    }
  };

  // 1. Prefer MP4 (H.264 + AAC) so videos share smoothly on WhatsApp, Instagram, YouTube, iOS & Windows
  const h264Candidates = [
    'avc1.640028',
    'avc1.4d002a',
    'avc1.4d0028',
    'avc1.420028',
    'avc1.42001f',
  ];
  const hasAac = await audioSupportedFor('mp4a.40.2');
  if (hasAac || !audioBuffer) {
    for (const vc of h264Candidates) {
      try {
        const res = await VideoEncoder.isConfigSupported({
          codec: vc,
          width,
          height,
          bitrate: videoBitrate,
          framerate: fps,
        });
        if (res.supported) {
          return {
            container: 'mp4',
            videoCodec: vc,
            muxerVideoCodec: 'avc',
            audioCodec: audioBuffer ? 'mp4a.40.2' : null,
            muxerAudioCodec: audioBuffer ? 'aac' : null,
          };
        }
      } catch {
        // Try next profile
      }
    }
  }

  // 2. WebM (VP9 / VP8 + Opus) - universally supported across Chrome, Edge, Android, and Firefox
  const webmVideoCandidates: Array<{webcodec: string; muxer: string}> = [
    {webcodec: 'vp09.00.10.08', muxer: 'V_VP9'},
    {webcodec: 'vp8', muxer: 'V_VP8'},
  ];
  const hasOpus = await audioSupportedFor('opus');
  if (hasOpus || !audioBuffer) {
    for (const vc of webmVideoCandidates) {
      try {
        const res = await VideoEncoder.isConfigSupported({
          codec: vc.webcodec,
          width,
          height,
          bitrate: videoBitrate,
          framerate: fps,
        });
        if (res.supported) {
          return {
            container: 'webm',
            videoCodec: vc.webcodec,
            muxerVideoCodec: vc.muxer,
            audioCodec: audioBuffer ? 'opus' : null,
            muxerAudioCodec: audioBuffer ? 'A_OPUS' : null,
          };
        }
      } catch {
        // Try next codec
      }
    }
  }

  // 3. Fallback without audio track if video codec works cleanly but AudioEncoder lacks AAC/Opus
  for (const vc of h264Candidates) {
    try {
      const res = await VideoEncoder.isConfigSupported({
        codec: vc,
        width,
        height,
        bitrate: videoBitrate,
        framerate: fps,
      });
      if (res.supported) {
        return {
          container: 'mp4',
          videoCodec: vc,
          muxerVideoCodec: 'avc',
          audioCodec: null,
          muxerAudioCodec: null,
        };
      }
    } catch {
      // Ignore
    }
  }

  return null;
}

const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Render and encode the complete Muggu tutorial video offscreen as fast as the CPU allows,
 * instead of making the user wait through real-time 1x playback.
 * Returns null if the browser lacks WebCodecs support (caller falls back to MediaRecorder).
 */
export async function exportMugguVideoFast(
  options: FastExportOptions
): Promise<FastExportResult | null> {
  const {
    width,
    height,
    durationSec,
    fps = 30,
    dots,
    strokes,
    timeline,
    floorCanvas,
    renderConfig,
    audioBuffer,
    onProgress,
    signal,
  } = options;

  const pipeline = await detectSupportedPipeline(width, height, fps, audioBuffer);
  if (!pipeline) return null;

  const offCanvas = document.createElement('canvas');
  offCanvas.width = width;
  offCanvas.height = height;
  const offCtx = offCanvas.getContext('2d');
  if (!offCtx) return null;

  const useAudio = Boolean(audioBuffer && pipeline.audioCodec && pipeline.muxerAudioCodec);

  let encoderError: Error | null = null;
  let muxedAddVideo: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => void;
  let muxedAddAudio: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void;
  let finalizeBuffer: () => ArrayBuffer;

  if (pipeline.container === 'mp4') {
    const target = new Mp4ArrayBufferTarget();
    const muxer = new Mp4Muxer({
      target,
      video: {
        codec: pipeline.muxerVideoCodec as 'avc',
        width,
        height,
        frameRate: fps,
      },
      audio: useAudio && audioBuffer
        ? {
            codec: 'aac',
            numberOfChannels: audioBuffer.numberOfChannels,
            sampleRate: audioBuffer.sampleRate,
          }
        : undefined,
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });
    muxedAddVideo = (chunk, meta) => muxer.addVideoChunk(chunk, meta);
    muxedAddAudio = (chunk, meta) => muxer.addAudioChunk(chunk, meta);
    finalizeBuffer = () => {
      muxer.finalize();
      return target.buffer;
    };
  } else {
    const target = new WebmArrayBufferTarget();
    const muxer = new WebmMuxer({
      target,
      video: {
        codec: pipeline.muxerVideoCodec,
        width,
        height,
        frameRate: fps,
      },
      audio: useAudio && audioBuffer
        ? {
            codec: 'A_OPUS',
            numberOfChannels: audioBuffer.numberOfChannels,
            sampleRate: audioBuffer.sampleRate,
          }
        : undefined,
      firstTimestampBehavior: 'offset',
    });
    muxedAddVideo = (chunk, meta) => muxer.addVideoChunk(chunk, meta);
    muxedAddAudio = (chunk, meta) => muxer.addAudioChunk(chunk, meta);
    finalizeBuffer = () => {
      muxer.finalize();
      return target.buffer;
    };
  }

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxedAddVideo(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  videoEncoder.configure({
    codec: pipeline.videoCodec,
    width,
    height,
    bitrate: 5_500_000,
    framerate: fps,
  });

  let audioEncoder: AudioEncoder | null = null;
  if (useAudio && audioBuffer && pipeline.audioCodec) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxedAddAudio(chunk, meta),
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    audioEncoder.configure({
      codec: pipeline.audioCodec,
      sampleRate: audioBuffer.sampleRate,
      numberOfChannels: audioBuffer.numberOfChannels,
      bitrate: 128_000,
    });
  }

  const cleanUpEncoders = () => {
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // Ignore
    }
    try {
      if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {
      // Ignore
    }
  };

  try {
    const safeDur = Math.max(3, durationSec);
    const totalFrames = Math.max(2, Math.round(safeDur * fps));
    const frameDurUs = Math.round(1_000_000 / fps);
    const keyInterval = fps * 2;
    const extLabel = pipeline.container.toUpperCase();

    // 1. Render and encode all video frames offscreen without blocking live preview playback
    let sliceStart = performance.now();
    for (let i = 0; i <= totalFrames; i++) {
      if (signal?.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      if (encoderError) throw encoderError;

      const p = Math.min(1, i / totalFrames);
      renderMugguFrame(offCtx, floorCanvas, dots, strokes, timeline, p, renderConfig);

      const timestampUs = Math.round((i * 1_000_000) / fps);
      const frame = new VideoFrame(offCanvas, {
        timestamp: timestampUs,
        duration: frameDurUs,
      });
      try {
        videoEncoder.encode(frame, {keyFrame: i % keyInterval === 0});
      } finally {
        frame.close();
      }

      if (
        videoEncoder.encodeQueueSize >= 6 ||
        performance.now() - sliceStart >= 8 ||
        i === totalFrames
      ) {
        const pct = Math.round((i / totalFrames) * (useAudio ? 90 : 96));
        onProgress?.(pct / 100, `Preparing download… ${pct}%`);
        await yieldFrame();
        sliceStart = performance.now();
      }
    }

    // 2. Encode pre-rendered audio buffer (almost instantaneous)
    if (audioEncoder && audioBuffer) {
      onProgress?.(0.92, `Adding audio…`);
      const numChannels = audioBuffer.numberOfChannels;
      const sampleRate = audioBuffer.sampleRate;
      const totalSamples = audioBuffer.length;
      const chunkFrames = 4096;

      for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
        if (signal?.aborted) {
          throw new DOMException('Export cancelled', 'AbortError');
        }
        if (encoderError) throw encoderError;

        const len = Math.min(chunkFrames, totalSamples - offset);
        const planar = new Float32Array(len * numChannels);
        for (let ch = 0; ch < numChannels; ch++) {
          const chData = audioBuffer.getChannelData(ch);
          planar.set(chData.subarray(offset, offset + len), ch * len);
        }

        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate,
          numberOfFrames: len,
          numberOfChannels: numChannels,
          timestamp: Math.round((offset / sampleRate) * 1_000_000),
          data: planar,
        });
        try {
          audioEncoder.encode(audioData);
        } finally {
          audioData.close();
        }
      }
    }

    onProgress?.(0.97, `Finalizing ${extLabel}…`);
    await videoEncoder.flush();
    if (audioEncoder) {
      await audioEncoder.flush();
    }
    if (encoderError) throw encoderError;

    const buffer = finalizeBuffer();
    const mimeType = pipeline.container === 'mp4' ? 'video/mp4' : 'video/webm';
    const blob = new Blob([buffer], {type: mimeType});
    onProgress?.(1, `Saved ${extLabel}`);

    return {
      blob,
      ext: pipeline.container,
      mimeType,
    };
  } finally {
    cleanUpEncoders();
  }
}
