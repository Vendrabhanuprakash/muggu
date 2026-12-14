import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
  Upload,
  Video,
  X,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import {AspectRatio} from '../types/muggu';
import {composeStudioThumbnail} from '../utils/thumbnailGenerator';
import {
  fetchMyYouTubeChannel,
  updateYouTubeVideoMetadata,
  UploadedYouTubeVideo,
  uploadVideoToYouTube,
  uploadYouTubeThumbnail,
  YouTubeApiError,
  YouTubeChannelInfo,
  YouTubePrivacy,
} from '../utils/youtubeApi';
import {
  getYouTubeAccessToken,
  initYouTubeAuth,
  signInWithYouTube,
  signOutYouTube,
} from '../utils/youtubeAuth';

export interface YouTubeUploadPageProps {
  onBack: () => void;
  aspectRatio: AspectRatio;
  durationSec: number;
  channelHint: string;
  dotCount: number;
  strokeCount: number;
  renderFinishedSnapshotCanvas: () => HTMLCanvasElement | null;
  renderVideoForUpload: (
    onProgress: (ratio: number, status: string) => void,
    signal: AbortSignal
  ) => Promise<{blob: Blob; ext: 'mp4' | 'webm'; mimeType: string} | null>;
}

interface GeminiMetaResponse {
  title: string;
  description: string;
  tags: string[];
  thumbnailHeadline: string;
  thumbnailSubtext: string;
  accentColor: string;
}

export const YouTubeUploadPage: React.FC<YouTubeUploadPageProps> = ({
  onBack,
  aspectRatio,
  durationSec,
  channelHint,
  dotCount,
  strokeCount,
  renderFinishedSnapshotCanvas,
  renderVideoForUpload,
}) => {
  const isShort = aspectRatio === '9:16' && durationSec <= 180;
  const thumbFileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const snapshotCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Auth & Channel state
  const [accessToken, setAccessToken] = useState<string | null>(() => getYouTubeAccessToken());
  const [channelInfo, setChannelInfo] = useState<YouTubeChannelInfo | null>(null);
  const [isSigningIn, setIsSigningIn] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [needsYouTubeApiEnable, setNeedsYouTubeApiEnable] = useState<boolean>(false);

  // AI-generated & editable form fields
  const [title, setTitle] = useState<string>(
    isShort ? 'Easy Muggu Tutorial #Shorts' : 'Easy Traditional Muggu Step-by-Step Tutorial'
  );
  const [description, setDescription] = useState<string>(
    `Learn this simple Muggu design step by step!\n\n#muggu #muggulu #kolam #rangoli${
      isShort ? ' #shorts' : ''
    }`
  );
  const [tags, setTags] = useState<string[]>(['muggu', 'muggulu', 'kolam', 'rangoli']);
  const [privacyStatus, setPrivacyStatus] = useState<YouTubePrivacy>('public');

  // Thumbnail state
  const [thumbHeadline, setThumbHeadline] = useState<string>('EASY MUGGU');
  const [thumbSubtext, setThumbSubtext] = useState<string>('STEP BY STEP');
  const [thumbAccent, setThumbAccent] = useState<string>('#F59E0B');
  const [thumbnailDataUrl, setThumbnailDataUrl] = useState<string | null>(null);
  const [thumbnailBlob, setThumbnailBlob] = useState<Blob | null>(null);
  const [isCustomManualThumb, setIsCustomManualThumb] = useState<boolean>(false);

  // Gemini generation state
  const [isGeneratingAi, setIsGeneratingAi] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Upload & post-upload edit state
  const [confirmAction, setConfirmAction] = useState<'publish' | 'update' | null>(null);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadStatusText, setUploadStatusText] = useState<string>('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadedVideo, setUploadedVideo] = useState<UploadedYouTubeVideo | null>(null);
  const [thumbNote, setThumbNote] = useState<string | null>(null);
  const [isSavingChanges, setIsSavingChanges] = useState<boolean>(false);

  const loadChannel = useCallback(async (token: string) => {
    try {
      setAuthError(null);
      setNeedsYouTubeApiEnable(false);
      const info = await fetchMyYouTubeChannel(token);
      setChannelInfo(info);
    } catch (err: unknown) {
      if (err instanceof YouTubeApiError && err.reason === 'accessNotConfigured') {
        setNeedsYouTubeApiEnable(true);
      }
      setAuthError(err instanceof Error ? err.message : 'Failed to load YouTube channel.');
      setChannelInfo(null);
    }
  }, []);

  useEffect(() => {
    const unsub = initYouTubeAuth(
      (_user, token) => {
        setAccessToken(token);
        void loadChannel(token);
      },
      () => {
        setAccessToken(null);
        setChannelInfo(null);
      }
    );
    const existing = getYouTubeAccessToken();
    if (existing) {
      setAccessToken(existing);
      void loadChannel(existing);
    }
    return () => unsub();
  }, [loadChannel]);

  const rebuildAutoThumbnail = useCallback(
    async (headline: string, subtext: string, accent: string, chName: string) => {
      const snap = snapshotCanvasRef.current ?? renderFinishedSnapshotCanvas();
      if (!snap) return;
      snapshotCanvasRef.current = snap;
      try {
        const res = await composeStudioThumbnail({
          mugguImage: snap,
          headline,
          subtext,
          accentColor: accent,
          channelName: chName,
        });
        setThumbnailDataUrl(res.dataUrl);
        setThumbnailBlob(res.blob);
        setIsCustomManualThumb(false);
      } catch {
        // Keep previous thumbnail if canvas encode fails
      }
    },
    [renderFinishedSnapshotCanvas]
  );

  const generateWithGemini = useCallback(async () => {
    const snap = snapshotCanvasRef.current ?? renderFinishedSnapshotCanvas();
    if (!snap) return;
    snapshotCanvasRef.current = snap;

    setIsGeneratingAi(true);
    setAiError(null);
    try {
      const imageDataUrl = snap.toDataURL('image/png');
      const res = await fetch('/api/gemini/youtube-metadata', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          imageDataUrl,
          aspectRatio,
          durationSec,
          channelName: channelInfo?.title || channelHint || 'DD series',
          dotCount,
          strokeCount,
        }),
      });
      const payload = (await res.json()) as Partial<GeminiMetaResponse> & {error?: string};
      if (!res.ok) {
        throw new Error(payload.error || 'Gemini generation failed.');
      }

      if (payload.title) setTitle(payload.title);
      if (payload.description) setDescription(payload.description);
      if (Array.isArray(payload.tags) && payload.tags.length > 0) setTags(payload.tags);

      const nextHeadline = payload.thumbnailHeadline || 'EASY FRIDAY MUGGU';
      const nextSub = payload.thumbnailSubtext || 'STEP BY STEP';
      const nextAccent = payload.accentColor || '#F59E0B';
      setThumbHeadline(nextHeadline);
      setThumbSubtext(nextSub);
      setThumbAccent(nextAccent);

      await rebuildAutoThumbnail(
        nextHeadline,
        nextSub,
        nextAccent,
        channelInfo?.title || channelHint
      );
    } catch (err: unknown) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Could not generate details automatically. You can still type them below.'
      );
      await rebuildAutoThumbnail(
        thumbHeadline,
        thumbSubtext,
        thumbAccent,
        channelInfo?.title || channelHint
      );
    } finally {
      setIsGeneratingAi(false);
    }
  }, [
    aspectRatio,
    channelHint,
    channelInfo?.title,
    dotCount,
    durationSec,
    rebuildAutoThumbnail,
    renderFinishedSnapshotCanvas,
    strokeCount,
    thumbAccent,
    thumbHeadline,
    thumbSubtext,
  ]);

  // Auto-generate Title, Description, and Thumbnail once as soon as page opens
  useEffect(() => {
    snapshotCanvasRef.current = renderFinishedSnapshotCanvas();
    void generateWithGemini();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const {accessToken: token} = await signInWithYouTube();
      setAccessToken(token);
      await loadChannel(token);
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.'
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSwitchAccount = async () => {
    await signOutYouTube();
    await handleGoogleSignIn();
  };

  const handleManualThumbnailUpload = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setUploadError('Please select a PNG or JPG image for the thumbnail.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setThumbnailDataUrl(reader.result);
        setThumbnailBlob(file);
        setIsCustomManualThumb(true);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleConfirmPublish = async () => {
    setConfirmAction(null);
    if (!accessToken) {
      setUploadError('Please sign in with Google first.');
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);
    setUploadError(null);
    setThumbNote(null);

    const controller = new AbortController();
    uploadAbortRef.current = controller;

    try {
      setUploadStatusText('Preparing video…');
      const rendered = await renderVideoForUpload((ratio, label) => {
        setUploadProgress(ratio * 0.48);
        setUploadStatusText(label);
      }, controller.signal);

      if (!rendered) {
        throw new Error(
          'Fast background video rendering is not supported in this browser. Try Chrome or Edge.'
        );
      }

      if (controller.signal.aborted) {
        throw new DOMException('Cancelled', 'AbortError');
      }

      setUploadStatusText('Uploading to YouTube…');
      const uploaded = await uploadVideoToYouTube({
        accessToken,
        videoBlob: rendered.blob,
        title,
        description,
        tags,
        privacyStatus,
        signal: controller.signal,
        onProgress: (ratio) => {
          const pct = Math.round(48 + ratio * 46);
          setUploadProgress(pct / 100);
          setUploadStatusText(`Uploading to YouTube… ${Math.round(ratio * 100)}%`);
        },
      });

      if (thumbnailBlob && !isShort) {
        setUploadProgress(0.96);
        setUploadStatusText('Setting thumbnail…');
        const thumbRes = await uploadYouTubeThumbnail(
          accessToken,
          uploaded.videoId,
          thumbnailBlob
        );
        if (!thumbRes.ok && thumbRes.warning) {
          setThumbNote(thumbRes.warning);
        }
      } else if (isShort && thumbnailBlob) {
        // Attempt thumbnail attach silently for Shorts too if YouTube accepts it, otherwise friendly info
        const thumbRes = await uploadYouTubeThumbnail(
          accessToken,
          uploaded.videoId,
          thumbnailBlob
        );
        if (!thumbRes.ok) {
          setThumbNote(
            'Your YouTube Short is uploaded! (Note: YouTube lets you pick a Short cover frame inside the YouTube mobile app.)'
          );
        }
      }

      setUploadProgress(1);
      setUploadStatusText('Published to YouTube!');
      setUploadedVideo(uploaded);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setUploadError('Upload cancelled.');
      } else {
        setUploadError(err instanceof Error ? err.message : 'Failed to upload video to YouTube.');
      }
    } finally {
      setIsUploading(false);
      uploadAbortRef.current = null;
    }
  };

  const handleConfirmUpdateMetadata = async () => {
    setConfirmAction(null);
    if (!accessToken || !uploadedVideo) return;

    setIsSavingChanges(true);
    setUploadError(null);
    setThumbNote(null);
    try {
      const updatedPrivacy = await updateYouTubeVideoMetadata({
        accessToken,
        videoId: uploadedVideo.videoId,
        title,
        description,
        tags,
        privacyStatus,
      });

      if (thumbnailBlob) {
        const thumbRes = await uploadYouTubeThumbnail(
          accessToken,
          uploadedVideo.videoId,
          thumbnailBlob
        );
        if (!thumbRes.ok && thumbRes.warning) {
          setThumbNote(thumbRes.warning);
        }
      }

      setUploadedVideo((prev) => (prev ? {...prev, privacyStatus: updatedPrivacy} : prev));
      setUploadStatusText('Updated details on YouTube!');
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : 'Could not save changes to YouTube.');
    } finally {
      setIsSavingChanges(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#12100E] text-[#F5F0E8] flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-stone-800 bg-[#161310] px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          disabled={isUploading}
          className="min-h-[40px] px-3 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 disabled:opacity-50 border border-stone-700 text-xs font-semibold text-stone-100 flex items-center gap-2 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Studio</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="px-2.5 py-1 rounded-md bg-stone-900 border border-stone-700 text-xs font-medium text-amber-300">
            {isShort ? 'YouTube Short (9:16)' : 'YouTube Video (16:9)'} · {durationSec}s
          </span>
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* 1. Google / YouTube Channel Connection Card */}
        <section className="bg-[#191614] border border-stone-800 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          {channelInfo && accessToken ? (
            <>
              <div className="flex items-center gap-3.5 min-w-0">
                {channelInfo.thumbnailUrl ? (
                  <img
                    src={channelInfo.thumbnailUrl}
                    alt={channelInfo.title}
                    className="w-12 h-12 rounded-lg border border-stone-700 object-cover shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-lg bg-red-950/60 border border-red-800 flex items-center justify-center shrink-0">
                    <Video className="w-6 h-6 text-red-400" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs text-emerald-400 font-medium">Connected YouTube Channel</p>
                  <h1 className="text-base font-bold text-stone-100 truncate">
                    {channelInfo.title}{' '}
                    {channelInfo.customUrl && (
                      <span className="text-xs font-normal text-stone-400">
                        ({channelInfo.customUrl})
                      </span>
                    )}
                  </h1>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSwitchAccount}
                disabled={isSigningIn || isUploading}
                className="px-3.5 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-700 text-xs font-medium text-stone-200 cursor-pointer disabled:opacity-50"
              >
                Switch Account
              </button>
            </>
          ) : (
            <>
              <div>
                <h1 className="text-base font-bold text-stone-100">
                  Connect Mom&apos;s YouTube Channel
                </h1>
                <p className="text-xs text-stone-400 mt-0.5">
                  Sign in once with the Google account linked to her YouTube channel (for example,
                  DD series).
                </p>
              </div>

              {/* Official Sign in with Google button style */}
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isSigningIn}
                className="gsi-material-button inline-flex items-center gap-2.5 bg-white hover:bg-stone-100 text-[#1f1f1f] border border-[#747775] rounded-md px-4 py-2.5 text-sm font-medium shadow-sm transition-colors cursor-pointer disabled:opacity-60"
              >
                <span className="gsi-material-button-icon w-[18px] h-[18px] shrink-0">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    className="block w-full h-full"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                </span>
                <span className="gsi-material-button-contents">
                  {isSigningIn ? 'Signing in…' : 'Sign in with Google'}
                </span>
              </button>
            </>
          )}

          {authError && (
            <div className="w-full text-xs text-red-200 bg-red-950/50 border border-red-800/70 rounded-lg px-3.5 py-3 space-y-2.5">
              <p>{authError}</p>
              {needsYouTubeApiEnable && (
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`https://console.cloud.google.com/apis/library/youtube.googleapis.com?project=${encodeURIComponent(
                      firebaseConfig.projectId
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold inline-flex items-center gap-1.5"
                  >
                    <span>Enable YouTube Data API v3</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  {accessToken && (
                    <button
                      type="button"
                      onClick={() => void loadChannel(accessToken)}
                      className="px-3 py-1.5 rounded-md bg-stone-800 hover:bg-stone-700 border border-stone-600 text-stone-100 font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>I Enabled It — Retry</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Published Success Banner */}
        {uploadedVideo && (
          <section className="bg-emerald-950/50 border border-emerald-700/70 rounded-xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <h2 className="text-sm font-bold text-emerald-100">
                    Video Published on {channelInfo?.title || 'YouTube'}!
                  </h2>
                  <p className="text-xs text-emerald-300/90">
                    Status: <span className="uppercase font-semibold">{uploadedVideo.privacyStatus}</span>{' '}
                    · You can still edit Title, Description, Visibility, or Thumbnail below anytime.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={uploadedVideo.watchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-stone-950 text-xs font-semibold flex items-center gap-1.5"
                >
                  <span>Watch Video</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <a
                  href={uploadedVideo.studioUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-700 text-stone-100 text-xs font-medium flex items-center gap-1.5"
                >
                  <span>YouTube Studio</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {thumbNote && (
              <p className="text-xs text-amber-300 bg-amber-950/50 border border-amber-800/60 rounded-lg px-3 py-2">
                {thumbNote}
              </p>
            )}
          </section>
        )}

        {/* 2. Title, Description & Thumbnail (Auto-generated by Gemini + Fully Editable) */}
        <section className="bg-[#191614] border border-stone-800 rounded-xl p-4 sm:p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-stone-100">
                Video Title, Description &amp; Thumbnail
              </h2>
              <p className="text-xs text-stone-400">
                Automatically written for your Muggu—edit anything or publish right away.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void generateWithGemini()}
              disabled={isGeneratingAi || isUploading}
              className="px-3 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 disabled:opacity-50 border border-stone-700 text-xs font-medium text-amber-300 flex items-center gap-1.5 cursor-pointer"
            >
              {isGeneratingAi ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{isGeneratingAi ? 'Generating…' : 'Regenerate with Gemini'}</span>
            </button>
          </div>

          {aiError && (
            <p className="text-xs text-amber-300 bg-amber-950/40 border border-amber-800/60 rounded-lg px-3 py-2">
              {aiError}
            </p>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Title, Description & Visibility */}
            <div className="lg:col-span-7 space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="yt-title" className="text-stone-300 font-medium">
                    1. Video Title
                  </label>
                  <span className="font-mono-tabular text-stone-500">{title.length}/100</span>
                </div>
                <input
                  id="yt-title"
                  type="text"
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Enter video title"
                  className="w-full bg-[#12100E] border border-stone-700 focus:border-amber-500 outline-none rounded-lg px-3 py-2.5 text-sm text-stone-100"
                />
              </div>

              <div>
                <label htmlFor="yt-desc" className="block text-xs text-stone-300 font-medium mb-1.5">
                  2. Description
                </label>
                <textarea
                  id="yt-desc"
                  rows={6}
                  maxLength={4800}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Enter video description and hashtags"
                  className="w-full bg-[#12100E] border border-stone-700 focus:border-amber-500 outline-none rounded-lg px-3 py-2.5 text-xs leading-relaxed text-stone-100 resize-y"
                />
              </div>

              <div>
                <span className="block text-xs text-stone-300 font-medium mb-1.5">
                  Visibility
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(['public', 'unlisted', 'private'] as YouTubePrivacy[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setPrivacyStatus(mode)}
                      className={`py-2 px-3 rounded-lg border text-xs font-semibold capitalize transition-colors cursor-pointer ${
                        privacyStatus === mode
                          ? 'bg-amber-500 border-amber-400 text-stone-950'
                          : 'bg-[#12100E] border-stone-700 text-stone-300 hover:border-stone-500'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Thumbnail Preview + Headline/Manual Upload */}
            <div className="lg:col-span-5 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-stone-300 font-medium">3. Thumbnail</span>
                <button
                  type="button"
                  onClick={() => thumbFileInputRef.current?.click()}
                  className="text-amber-300 hover:text-amber-200 font-medium flex items-center gap-1 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Upload My Own Image</span>
                </button>
                <input
                  ref={thumbFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleManualThumbnailUpload(f);
                    e.target.value = '';
                  }}
                />
              </div>

              <div className="aspect-video w-full rounded-lg overflow-hidden border border-stone-700 bg-[#12100E] flex items-center justify-center">
                {thumbnailDataUrl ? (
                  <img
                    src={thumbnailDataUrl}
                    alt="YouTube thumbnail preview"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-xs text-stone-500">Generating thumbnail…</span>
                )}
              </div>

              {!isCustomManualThumb && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={thumbHeadline}
                      onChange={(e) => setThumbHeadline(e.target.value)}
                      placeholder="Thumbnail cover text"
                      className="flex-1 bg-[#12100E] border border-stone-700 rounded-lg px-2.5 py-1.5 text-xs text-stone-100"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void rebuildAutoThumbnail(
                          thumbHeadline,
                          thumbSubtext,
                          thumbAccent,
                          channelInfo?.title || channelHint
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-700 text-xs text-stone-200 flex items-center gap-1 cursor-pointer"
                      title="Refresh thumbnail with edited cover text"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Apply</span>
                    </button>
                  </div>
                </div>
              )}

              {isCustomManualThumb && (
                <button
                  type="button"
                  onClick={() =>
                    void rebuildAutoThumbnail(
                      thumbHeadline,
                      thumbSubtext,
                      thumbAccent,
                      channelInfo?.title || channelHint
                    )
                  }
                  className="w-full py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-700 text-xs text-stone-300 cursor-pointer"
                >
                  Switch back to auto Muggu thumbnail
                </button>
              )}

              {isShort && (
                <p className="text-[11px] text-stone-400 leading-relaxed">
                  For YouTube Shorts, YouTube uses the video itself as the Short feed cover and lets
                  you choose a frame inside the YouTube mobile app.
                </p>
              )}
            </div>
          </div>

          {/* Upload Progress / Errors / Confirmation */}
          {uploadError && (
            <p className="text-xs text-red-300 bg-red-950/50 border border-red-800/70 rounded-lg px-3 py-2.5">
              {uploadError}
            </p>
          )}

          {isUploading && (
            <div className="bg-[#12100E] border border-amber-700/60 rounded-lg p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-amber-200">
                <span>{uploadStatusText || 'Publishing to YouTube…'}</span>
                <span className="font-mono-tabular">{Math.round(uploadProgress * 100)}%</span>
              </div>
              <div className="w-full h-2 bg-stone-800 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-[width] duration-150"
                  style={{width: `${Math.min(100, Math.round(uploadProgress * 100))}%`}}
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => uploadAbortRef.current?.abort()}
                  className="px-3 py-1 rounded bg-stone-800 hover:bg-stone-700 border border-stone-700 text-xs text-stone-200 flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel Upload</span>
                </button>
              </div>
            </div>
          )}

          {/* Explicit confirmation before mutating YouTube channel */}
          {confirmAction && !isUploading && (
            <div className="bg-amber-950/40 border border-amber-600/70 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs space-y-0.5">
                <p className="font-semibold text-amber-200">
                  {confirmAction === 'publish'
                    ? `Publish this ${isShort ? 'Short' : 'video'} to "${
                        channelInfo?.title || 'YouTube'
                      }"?`
                    : `Save updated title, description, visibility, and thumbnail to YouTube?`}
                </p>
                <p className="text-stone-300">
                  Title: &ldquo;{title.trim() || 'Easy Muggu Tutorial'}&rdquo; · Visibility:{' '}
                  <span className="uppercase font-semibold">{privacyStatus}</span>
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  className="px-3.5 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 border border-stone-700 text-xs font-medium text-stone-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() =>
                    confirmAction === 'publish'
                      ? void handleConfirmPublish()
                      : void handleConfirmUpdateMetadata()
                  }
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer"
                >
                  {confirmAction === 'publish' ? 'Confirm & Publish' : 'Confirm & Save'}
                </button>
              </div>
            </div>
          )}

          {/* Primary Action Footer */}
          <div className="pt-2 border-t border-stone-800 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-stone-400">
              {!accessToken || !channelInfo
                ? needsYouTubeApiEnable
                  ? 'Enable YouTube Data API v3 above and click Retry before publishing.'
                  : 'Sign in with Google above to publish directly to your channel.'
                : uploadedVideo
                ? 'Already uploaded! Edit any field above and click Save Changes.'
                : `Ready to publish directly to ${channelInfo.title}.`}
            </p>

            <div className="flex items-center gap-2.5">
              {uploadedVideo ? (
                <button
                  type="button"
                  disabled={!accessToken || isSavingChanges || isUploading}
                  onClick={() => setConfirmAction('update')}
                  className="min-h-[44px] px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 text-xs font-bold flex items-center gap-2 cursor-pointer"
                >
                  {isSavingChanges ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>{isSavingChanges ? 'Saving…' : 'Save Changes to YouTube'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!accessToken || !channelInfo || isUploading || !title.trim()}
                  onClick={() => setConfirmAction('publish')}
                  className="min-h-[44px] px-5 py-2.5 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>Publish to YouTube</span>
                </button>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
