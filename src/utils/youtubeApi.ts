export type YouTubePrivacy = 'public' | 'unlisted' | 'private';

export interface YouTubeChannelInfo {
  id: string;
  title: string;
  customUrl?: string;
  thumbnailUrl?: string;
  subscriberCount?: string;
}

export interface UploadToYouTubeParams {
  accessToken: string;
  videoBlob: Blob;
  title: string;
  description: string;
  tags: string[];
  privacyStatus: YouTubePrivacy;
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

export interface UploadedYouTubeVideo {
  videoId: string;
  watchUrl: string;
  studioUrl: string;
  privacyStatus: YouTubePrivacy;
}

export class YouTubeApiError extends Error {
  public reason?: string;
  constructor(message: string, reason?: string) {
    super(message);
    this.reason = reason;
  }
}

function parseYouTubeApiError(
  status: number,
  rawBody: string,
  fallback: string
): YouTubeApiError {
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: {
        message?: string;
        errors?: Array<{reason?: string; message?: string}>;
      };
    };
    const msg = parsed.error?.message;
    const reason = parsed.error?.errors?.[0]?.reason;
    if (reason === 'youtubeSignupRequired') {
      return new YouTubeApiError(
        'This Google account does not have a YouTube channel yet. Please sign in with the Google account for DD series.',
        reason
      );
    }
    if (reason === 'accessNotConfigured') {
      return new YouTubeApiError(
        'YouTube Data API v3 needs to be enabled once in Google Cloud Console for this project.',
        reason
      );
    }
    if (status === 401) {
      return new YouTubeApiError(
        'Google sign-in session expired. Please click Sign in with Google again.',
        'authError'
      );
    }
    if (msg) {
      return new YouTubeApiError(msg, reason);
    }
  } catch {
    // Fallback below
  }
  return new YouTubeApiError(`${fallback} (HTTP ${status})`);
}

export async function fetchMyYouTubeChannel(
  accessToken: string
): Promise<YouTubeChannelInfo> {
  const res = await fetch(
    'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  const text = await res.text();
  if (!res.ok) {
    throw parseYouTubeApiError(res.status, text, 'Could not load YouTube channel info.');
  }

  const data = JSON.parse(text) as {
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        customUrl?: string;
        thumbnails?: {default?: {url?: string}; medium?: {url?: string}};
      };
      statistics?: {subscriberCount?: string};
    }>;
  };

  const ch = data.items?.[0];
  if (!ch) {
    throw new YouTubeApiError(
      'No YouTube channel found on this Google account. Please choose the account linked to DD series.'
    );
  }

  return {
    id: ch.id,
    title: ch.snippet?.title ?? 'My YouTube Channel',
    customUrl: ch.snippet?.customUrl,
    thumbnailUrl: ch.snippet?.thumbnails?.medium?.url ?? ch.snippet?.thumbnails?.default?.url,
    subscriberCount: ch.statistics?.subscriberCount,
  };
}

export async function uploadVideoToYouTube(
  params: UploadToYouTubeParams
): Promise<UploadedYouTubeVideo> {
  const {
    accessToken,
    videoBlob,
    title,
    description,
    tags,
    privacyStatus,
    onProgress,
    signal,
  } = params;

  const metadata = {
    snippet: {
      title: title.trim() || 'Easy Muggu Tutorial',
      description: description.trim(),
      tags: tags.slice(0, 15),
      categoryId: '26', // Howto & Style
    },
    status: {
      privacyStatus,
      selfDeclaredMadeForKids: false,
    },
  };

  // Step 1: Initiate YouTube Resumable Upload directly from browser
  let initRes: Response;
  try {
    initRes = await fetch(
      'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Length': String(videoBlob.size),
          'X-Upload-Content-Type': videoBlob.type || 'video/mp4',
        },
        body: JSON.stringify(metadata),
        signal,
      }
    );
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    const detail = err instanceof Error ? ` (${err.message})` : '';
    throw new YouTubeApiError(
      `Could not reach YouTube upload service${detail}. Please check your internet connection and try again.`
    );
  }

  if (!initRes.ok) {
    const errText = await initRes.text();
    throw parseYouTubeApiError(initRes.status, errText, 'Failed to start YouTube upload.');
  }

  const uploadUrl = initRes.headers.get('Location');

  const sendXhr = (
    method: 'PUT' | 'POST',
    url: string,
    headers: Record<string, string>,
    body: Blob
  ) =>
    new Promise<{
      id?: string;
      status?: {privacyStatus?: YouTubePrivacy};
    }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      for (const [key, val] of Object.entries(headers)) {
        xhr.setRequestHeader(key, val);
      }

      const onAbort = () => {
        xhr.abort();
        reject(new DOMException('Upload cancelled', 'AbortError'));
      };

      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, {once: true});
      }

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress?.(Math.min(1, ev.loaded / ev.total));
        }
      };

      xhr.onload = () => {
        signal?.removeEventListener('abort', onAbort);
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch {
            reject(new Error('Invalid response from YouTube after upload.'));
          }
        } else {
          reject(
            parseYouTubeApiError(
              xhr.status,
              xhr.responseText,
              'Failed while uploading video to YouTube.'
            )
          );
        }
      };

      xhr.onerror = () => {
        signal?.removeEventListener('abort', onAbort);
        reject(new Error('Network error while uploading video to YouTube.'));
      };

      xhr.send(body);
    });

  let uploadedData: {
    id?: string;
    status?: {privacyStatus?: YouTubePrivacy};
  };

  if (uploadUrl) {
    // Step 2a: Resumable PUT to session URI with real upload progress
    uploadedData = await sendXhr(
      'PUT',
      uploadUrl,
      {'Content-Type': videoBlob.type || 'video/mp4'},
      videoBlob
    );
  } else {
    // Step 2b: Fallback to single multipart upload if browser did not expose Location header
    const boundary = `muggu_yt_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const metaPart =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${videoBlob.type || 'video/mp4'}\r\n\r\n`;
    const closingPart = `\r\n--${boundary}--`;
    const multipartBody = new Blob([metaPart, videoBlob, closingPart], {
      type: `multipart/related; boundary=${boundary}`,
    });

    uploadedData = await sendXhr(
      'POST',
      'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status',
      {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      multipartBody
    );
  }

  if (!uploadedData.id) {
    throw new Error('YouTube upload finished without returning a video ID.');
  }

  const actualPrivacy = uploadedData.status?.privacyStatus ?? privacyStatus;
  return {
    videoId: uploadedData.id,
    watchUrl: `https://www.youtube.com/watch?v=${uploadedData.id}`,
    studioUrl: `https://studio.youtube.com/video/${uploadedData.id}/edit`,
    privacyStatus: actualPrivacy,
  };
}

export async function uploadYouTubeThumbnail(
  accessToken: string,
  videoId: string,
  thumbnailBlob: Blob
): Promise<{ok: boolean; warning?: string}> {
  const res = await fetch(
    `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?uploadType=media&videoId=${encodeURIComponent(
      videoId
    )}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': thumbnailBlob.type || 'image/jpeg',
      },
      body: thumbnailBlob,
    }
  );

  if (res.ok) {
    return {ok: true};
  }

  const text = await res.text();
  const err = parseYouTubeApiError(
    res.status,
    text,
    'Custom thumbnail could not be attached automatically.'
  );
  return {ok: false, warning: err.message};
}

export async function updateYouTubeVideoMetadata(params: {
  accessToken: string;
  videoId: string;
  title: string;
  description: string;
  tags: string[];
  privacyStatus: YouTubePrivacy;
}): Promise<YouTubePrivacy> {
  const {accessToken, videoId, title, description, tags, privacyStatus} = params;

  const res = await fetch(
    'https://www.googleapis.com/youtube/v3/videos?part=snippet,status',
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({
        id: videoId,
        snippet: {
          title: title.trim() || 'Easy Muggu Tutorial',
          description: description.trim(),
          tags: tags.slice(0, 15),
          categoryId: '26',
        },
        status: {
          privacyStatus,
          selfDeclaredMadeForKids: false,
        },
      }),
    }
  );

  const text = await res.text();
  if (!res.ok) {
    throw parseYouTubeApiError(res.status, text, 'Could not update video details on YouTube.');
  }

  const data = JSON.parse(text) as {status?: {privacyStatus?: YouTubePrivacy}};
  return data.status?.privacyStatus ?? privacyStatus;
}
