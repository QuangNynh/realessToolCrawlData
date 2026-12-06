import fs from 'node:fs';
import path from 'node:path';

export interface FacebookConfigStatus {
  appId: string;
  hasAppId: boolean;
  hasAppSecret: boolean;
  hasPageId: boolean;
  hasPageToken: boolean;
  configured: boolean;
  graphVersion: string;
  redirectUri: string;
  pageIdPreview: string;
  pages: Array<{ id: string; name: string; category?: string }>;
}

export interface FacebookPageInfo {
  id: string;
  name: string;
  access_token: string;
  category?: string;
}

export interface ScheduleVideoParams {
  filePath: string;
  originalName?: string;
  thumbPath?: string;
  thumbOriginalName?: string;
  isAiGenerated?: boolean;
  pageId?: string;
  title?: string;
  description?: string;
  published: boolean;
  mode?: 'publish' | 'schedule' | 'draft';
  scheduledPublishTime?: number; // Unix timestamp in seconds
  onProgress?: (info: { phase: string; percent: number; message: string }) => void;
}

const AUTH_STORE_PATH = path.join(process.cwd(), 'data', 'facebook-auth.json');

let savedAppId = '';
let savedAppSecret = '';
let connectedPages: FacebookPageInfo[] = [];
let activePageId = '';

function getEnvConfig() {
  return {
    appId: (savedAppId || process.env.FACEBOOK_APP_ID || '').trim(),
    appSecret: (savedAppSecret || process.env.FACEBOOK_APP_SECRET || '').trim(),
    pageId: (process.env.FACEBOOK_PAGE_ID || '').trim(),
    pageToken: (process.env.FACEBOOK_PAGE_ACCESS_TOKEN || '').trim(),
    graphVersion: (process.env.FACEBOOK_GRAPH_VERSION || 'v27.0').trim(),
    redirectUri: (
      process.env.FACEBOOK_REDIRECT_URI || 'http://localhost:8695/api/v1/facebook/callback'
    ).trim(),
  };
}

function loadAuthStore() {
  try {
    if (fs.existsSync(AUTH_STORE_PATH)) {
      const raw = fs.readFileSync(AUTH_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (typeof parsed?.appId === 'string') {
        savedAppId = parsed.appId.trim();
      }
      if (typeof parsed?.appSecret === 'string') {
        savedAppSecret = parsed.appSecret.trim();
      }
      if (Array.isArray(parsed?.pages)) {
        connectedPages = parsed.pages;
      }
      if (typeof parsed?.activePageId === 'string') {
        activePageId = parsed.activePageId;
      }
      const active =
        connectedPages.find((p) => p.id === activePageId) || connectedPages[0];
      if (active) {
        activePageId = active.id;
        if (!process.env.FACEBOOK_PAGE_ID) process.env.FACEBOOK_PAGE_ID = active.id;
        if (!process.env.FACEBOOK_PAGE_ACCESS_TOKEN) {
          process.env.FACEBOOK_PAGE_ACCESS_TOKEN = active.access_token;
        }
      }
    }
  } catch {
    // Ignore corrupted auth store
  }
}

function saveAuthStore() {
  try {
    fs.mkdirSync(path.dirname(AUTH_STORE_PATH), { recursive: true });
    fs.writeFileSync(
      AUTH_STORE_PATH,
      JSON.stringify(
        {
          appId: savedAppId,
          appSecret: savedAppSecret,
          activePageId,
          pages: connectedPages,
        },
        null,
        2
      ),
      'utf8'
    );
  } catch {
    // Ignore write errors
  }
}

loadAuthStore();

async function parseGraphResponse(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) {
    const errMsg = data?.error?.message || `Facebook API error (HTTP ${res.status})`;
    throw new Error(errMsg);
  }
  return data;
}

export const facebookService = {
  getStatus(): FacebookConfigStatus {
    const { appId, appSecret, pageId, pageToken, graphVersion, redirectUri } = getEnvConfig();
    return {
      appId,
      hasAppId: Boolean(appId),
      hasAppSecret: Boolean(appSecret),
      hasPageId: Boolean(pageId),
      hasPageToken: Boolean(pageToken),
      configured: Boolean(pageId && pageToken),
      graphVersion,
      redirectUri,
      pageIdPreview: pageId ? `${pageId.slice(0, 4)}...${pageId.slice(-4)}` : '',
      pages: connectedPages.map(({ id, name, category }) => ({ id, name, category })),
    };
  },

  saveAppCredentials(appId: string, appSecret: string) {
    const nextId = appId.trim();
    const nextSecret = appSecret.trim();
    if (!nextId) {
      throw new Error('Vui lòng nhập FACEBOOK_APP_ID');
    }
    if (!nextSecret && !savedAppSecret && !process.env.FACEBOOK_APP_SECRET) {
      throw new Error('Vui lòng nhập FACEBOOK_APP_SECRET');
    }
    savedAppId = nextId;
    if (nextSecret) {
      savedAppSecret = nextSecret;
    }
    saveAuthStore();
    return this.getStatus();
  },

  getAuthUrl(): string {
    const { appId, graphVersion, redirectUri } = getEnvConfig();
    if (!appId) {
      throw new Error('Thiếu FACEBOOK_APP_ID trong file .env');
    }
    const url = new URL(`https://www.facebook.com/${graphVersion}/dialog/oauth`);
    url.searchParams.set('client_id', appId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('scope', 'pages_show_list,pages_read_engagement,pages_manage_posts');
    url.searchParams.set('response_type', 'code');
    return url.toString();
  },

  async handleOAuthCallback(code: string): Promise<FacebookPageInfo[]> {
    const { appId, appSecret, graphVersion, redirectUri } = getEnvConfig();
    if (!appId || !appSecret) {
      throw new Error('Thiếu FACEBOOK_APP_ID hoặc FACEBOOK_APP_SECRET trong file .env');
    }

    const tokenUrl = new URL(`https://graph.facebook.com/${graphVersion}/oauth/access_token`);
    tokenUrl.searchParams.set('client_id', appId);
    tokenUrl.searchParams.set('redirect_uri', redirectUri);
    tokenUrl.searchParams.set('client_secret', appSecret);
    tokenUrl.searchParams.set('code', code);

    const tokenRes = await fetch(tokenUrl.toString());
    const tokenData = await parseGraphResponse(tokenRes);
    const shortToken = tokenData.access_token as string;
    if (!shortToken) {
      throw new Error('Không nhận được Access Token từ Facebook OAuth');
    }

    const { pages } = await this.exchangeUserToken(shortToken);
    connectedPages = pages;

    if (pages.length > 0) {
      activePageId = pages[0].id;
      process.env.FACEBOOK_PAGE_ID = pages[0].id;
      process.env.FACEBOOK_PAGE_ACCESS_TOKEN = pages[0].access_token;
    }
    saveAuthStore();

    return pages;
  },

  selectPage(pageId: string) {
    const found = connectedPages.find((p) => p.id === pageId);
    if (!found) {
      throw new Error('Không tìm thấy Fanpage trong phiên kết nối hiện tại');
    }
    activePageId = found.id;
    process.env.FACEBOOK_PAGE_ID = found.id;
    process.env.FACEBOOK_PAGE_ACCESS_TOKEN = found.access_token;
    saveAuthStore();
    return { id: found.id, name: found.name };
  },

  async exchangeUserToken(shortLivedUserToken: string): Promise<{
    longLivedUserToken: string;
    pages: FacebookPageInfo[];
  }> {
    const { appId, appSecret, graphVersion } = getEnvConfig();
    if (!appId || !appSecret) {
      throw new Error('Thiếu FACEBOOK_APP_ID hoặc FACEBOOK_APP_SECRET trong file .env');
    }
    if (!shortLivedUserToken.trim()) {
      throw new Error('Vui lòng nhập User Access Token ngắn hạn');
    }

    // 1. Exchange short-lived user token for long-lived user token (60 days)
    const exchangeUrl = new URL(`https://graph.facebook.com/${graphVersion}/oauth/access_token`);
    exchangeUrl.searchParams.set('grant_type', 'fb_exchange_token');
    exchangeUrl.searchParams.set('client_id', appId);
    exchangeUrl.searchParams.set('client_secret', appSecret);
    exchangeUrl.searchParams.set('fb_exchange_token', shortLivedUserToken.trim());

    const exchangeRes = await fetch(exchangeUrl.toString());
    const exchangeData = await parseGraphResponse(exchangeRes);
    const longLivedUserToken = exchangeData.access_token as string;

    if (!longLivedUserToken) {
      throw new Error('Không nhận được Long-lived User Token từ Facebook');
    }

    // 2. Fetch managed pages with permanent Page Access Tokens
    const accountsUrl = new URL(`https://graph.facebook.com/${graphVersion}/me/accounts`);
    accountsUrl.searchParams.set('fields', 'id,name,category,access_token');
    accountsUrl.searchParams.set('access_token', longLivedUserToken);

    const accountsRes = await fetch(accountsUrl.toString());
    const accountsData = await parseGraphResponse(accountsRes);
    const pages: FacebookPageInfo[] = Array.isArray(accountsData.data) ? accountsData.data : [];

    return { longLivedUserToken, pages };
  },

  async scanBatch(params: {
    folderPath: string;
    txtPath: string;
    startNumber: number;
    count: number;
  }) {
    const folderPath = params.folderPath.trim();
    const txtPath = params.txtPath.trim();
    const startNumber = Math.max(1, Math.floor(params.startNumber || 1));
    const count = Math.max(1, Math.min(200, Math.floor(params.count || 10)));

    if (!folderPath || !fs.existsSync(folderPath)) {
      throw new Error(`Không tìm thấy thư mục: ${folderPath}`);
    }
    if (!txtPath || !fs.existsSync(txtPath)) {
      throw new Error(`Không tìm thấy file .txt: ${txtPath}`);
    }

    const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v']);
    const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

    const allFiles: Array<{ fullPath: string; name: string; ext: string; size: number }> = [];
    const walkDir = (dir: string, depth: number) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory() && depth < 2) {
          walkDir(fullPath, depth + 1);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (VIDEO_EXTS.has(ext) || IMAGE_EXTS.has(ext)) {
            const stat = fs.statSync(fullPath);
            allFiles.push({ fullPath, name: entry.name, ext, size: stat.size });
          }
        }
      }
    };
    walkDir(folderPath, 0);

    const videoFiles = allFiles.filter((f) => VIDEO_EXTS.has(f.ext));
    const imageFiles = allFiles.filter((f) => IMAGE_EXTS.has(f.ext));

    const matchByNumber = (
      files: Array<{ fullPath: string; name: string; ext: string; size: number }>,
      num: number
    ) => {
      const regex = new RegExp(`(?<!\\d)${num}(?!\\d)`);
      // Prefer exact number match in filename without extension
      return files.find((f) => regex.test(path.basename(f.name, f.ext)));
    };

    // Parse txt descriptions (supports both "46. text" and "46.\ntext..." multi-line blocks)
    const rawTxt = fs.readFileSync(txtPath, 'utf8').replace(/\r\n/g, '\n');
    const allLines = rawTxt.split('\n');

    const numberedMap = new Map<number, string>();
    let currentNum: number | null = null;
    let currentLines: string[] = [];

    const flushCurrent = () => {
      if (currentNum !== null) {
        const text = currentLines.join('\n').trim();
        if (text) {
          numberedMap.set(currentNum, text);
        }
      }
    };

    for (const rawLine of allLines) {
      const trimmed = rawLine.trim();
      const headerMatch = trimmed.match(/^#?(\d+)\s*[.):\-–]\s*(.*)$/);
      if (headerMatch) {
        flushCurrent();
        currentNum = Number(headerMatch[1]);
        currentLines = headerMatch[2].trim() ? [headerMatch[2].trim()] : [];
      } else if (currentNum !== null) {
        if (trimmed) {
          currentLines.push(trimmed);
        }
      }
    }
    flushCurrent();

    const nonEmptyLines = allLines.map((l) => l.trim()).filter(Boolean);

    const items = [];
    for (let i = 0; i < count; i++) {
      const num = startNumber + i;
      const vid = matchByNumber(videoFiles, num);
      const img = matchByNumber(imageFiles, num);
      const desc = numberedMap.get(num) ?? nonEmptyLines[num - 1] ?? '';

      items.push({
        indexNumber: num,
        videoPath: vid?.fullPath || '',
        videoName: vid?.name || '',
        videoSizeMb: vid ? Number((vid.size / (1024 * 1024)).toFixed(1)) : 0,
        thumbPath: img?.fullPath || '',
        thumbName: img?.name || '',
        description: desc,
      });
    }

    return items;
  },

  async listVideos() {
    const { pageId, pageToken, graphVersion } = getEnvConfig();
    if (!pageId || !pageToken) {
      throw new Error('Chưa cấu hình FACEBOOK_PAGE_ID hoặc FACEBOOK_PAGE_ACCESS_TOKEN trong .env');
    }

    const url = new URL(`https://graph.facebook.com/${graphVersion}/${pageId}/videos`);
    url.searchParams.set(
      'fields',
      'id,title,description,published,scheduled_publish_time,created_time,permalink_url,length'
    );
    url.searchParams.set('limit', '20');
    url.searchParams.set('access_token', pageToken);

    const res = await fetch(url.toString());
    const data = await parseGraphResponse(res);
    return Array.isArray(data.data) ? data.data : [];
  },

  async scheduleVideo(params: ScheduleVideoParams) {
    const envCfg = getEnvConfig();
    const matchedPage = params.pageId
      ? connectedPages.find((p) => p.id === params.pageId)
      : undefined;
    const pageId = matchedPage?.id || envCfg.pageId;
    const pageToken = matchedPage?.access_token || envCfg.pageToken;
    const graphVersion = envCfg.graphVersion;

    if (!pageId || !pageToken) {
      throw new Error('Chưa cấu hình FACEBOOK_PAGE_ID hoặc FACEBOOK_PAGE_ACCESS_TOKEN trong .env');
    }

    const mode = params.mode || (params.published ? 'publish' : 'schedule');

    if (mode === 'schedule') {
      const nowSec = Math.floor(Date.now() / 1000);
      if (!params.scheduledPublishTime || params.scheduledPublishTime < nowSec + 600) {
        throw new Error('Thời gian lên lịch phải cách hiện tại ít nhất 10 phút');
      }
    }

    const stat = await fs.promises.stat(params.filePath);
    const fileSize = stat.size;
    const uploadUrl = `https://graph-video.facebook.com/${graphVersion}/${pageId}/videos`;

    // Use Resumable Upload for files > 50MB to avoid 413 / timeouts (supports up to 10GB)
    if (fileSize > 50 * 1024 * 1024) {
      params.onProgress?.({
        phase: 'start',
        percent: 5,
        message: 'Đang khởi tạo phiên upload với Facebook...',
      });

      // Phase 1: start
      const startForm = new FormData();
      startForm.append('access_token', pageToken);
      startForm.append('upload_phase', 'start');
      startForm.append('file_size', String(fileSize));

      const startRes = await fetch(uploadUrl, { method: 'POST', body: startForm });
      const startData = await parseGraphResponse(startRes);
      const { upload_session_id, video_id } = startData;
      let startOffset = Number(startData.start_offset);
      let endOffset = Number(startData.end_offset);

      // Phase 2: transfer chunks
      const fd = await fs.promises.open(params.filePath, 'r');
      const uploadStartedAt = Date.now();
      let lastEmitAt = 0;
      let lastPercent = 5;
      try {
        while (startOffset < endOffset) {
          const chunkSize = endOffset - startOffset;
          const buffer = Buffer.allocUnsafe(chunkSize);
          const { bytesRead } = await fd.read(buffer, 0, chunkSize, startOffset);
          const chunkBuffer = bytesRead === chunkSize ? buffer : buffer.subarray(0, bytesRead);

          let transferData: any = null;
          let lastErr: any = null;
          for (let attempt = 1; attempt <= 3; attempt++) {
            try {
              const transferForm = new FormData();
              transferForm.append('access_token', pageToken);
              transferForm.append('upload_phase', 'transfer');
              transferForm.append('upload_session_id', String(upload_session_id));
              transferForm.append('start_offset', String(startOffset));
              transferForm.append('video_file_chunk', new Blob([chunkBuffer]), 'chunk.mp4');

              const transferRes = await fetch(uploadUrl, { method: 'POST', body: transferForm });
              transferData = await parseGraphResponse(transferRes);
              lastErr = null;
              break;
            } catch (err: any) {
              lastErr = err;
              if (attempt < 3) {
                await new Promise((r) => setTimeout(r, 1500 * attempt));
              }
            }
          }
          if (lastErr) throw lastErr;

          startOffset = Number(transferData.start_offset);
          endOffset = Number(transferData.end_offset);

          const percent = Math.min(95, Math.round((startOffset / fileSize) * 90) + 5);
          const now = Date.now();
          if (percent !== lastPercent || now - lastEmitAt >= 400 || startOffset >= endOffset) {
            lastPercent = percent;
            lastEmitAt = now;
            const elapsedSec = Math.max(0.1, (now - uploadStartedAt) / 1000);
            const speedMbPerSec = (startOffset / (1024 * 1024) / elapsedSec).toFixed(1);
            const uploadedMb = (startOffset / (1024 * 1024)).toFixed(1);
            const totalMb = (fileSize / (1024 * 1024)).toFixed(1);
            params.onProgress?.({
              phase: 'transfer',
              percent,
              message: `Đang tải lên Facebook (${uploadedMb}/${totalMb} MB • ${speedMbPerSec} MB/s)...`,
            });
          }
        }
      } finally {
        await fd.close();
      }

      params.onProgress?.({
        phase: 'finish',
        percent: 98,
        message: 'Đang hoàn tất & lưu trên Fanpage...',
      });

      // Phase 3: finish
      const finishForm = new FormData();
      finishForm.append('access_token', pageToken);
      finishForm.append('upload_phase', 'finish');
      finishForm.append('upload_session_id', String(upload_session_id));
      if (params.title?.trim()) finishForm.append('title', params.title.trim());
      if (params.description?.trim()) finishForm.append('description', params.description.trim());
      if (params.isAiGenerated) finishForm.append('is_ai_generated', 'true');
      if (params.thumbPath) {
        const thumbBlob = await fs.openAsBlob(params.thumbPath);
        finishForm.append('thumb', thumbBlob, params.thumbOriginalName || 'thumb.jpg');
      }

      if (mode === 'publish') {
        finishForm.append('published', 'true');
      } else if (mode === 'draft') {
        finishForm.append('published', 'false');
        finishForm.append('unpublished_content_type', 'DRAFT');
      } else {
        finishForm.append('published', 'false');
        finishForm.append('scheduled_publish_time', String(params.scheduledPublishTime));
      }

      const finishRes = await fetch(uploadUrl, { method: 'POST', body: finishForm });
      const finishData = await parseGraphResponse(finishRes);
      return { id: video_id, ...finishData };
    }

    const fileBlob = await fs.openAsBlob(params.filePath);
    const fileName = params.originalName || path.basename(params.filePath);

    const formData = new FormData();
    formData.append('access_token', pageToken);
    formData.append('source', fileBlob, fileName);

    if (params.title?.trim()) {
      formData.append('title', params.title.trim());
    }
    if (params.description?.trim()) {
      formData.append('description', params.description.trim());
    }
    if (params.isAiGenerated) {
      formData.append('is_ai_generated', 'true');
    }
    if (params.thumbPath) {
      const thumbBlob = await fs.openAsBlob(params.thumbPath);
      formData.append('thumb', thumbBlob, params.thumbOriginalName || 'thumb.jpg');
    }

    if (mode === 'publish') {
      formData.append('published', 'true');
    } else if (mode === 'draft') {
      formData.append('published', 'false');
      formData.append('unpublished_content_type', 'DRAFT');
    } else {
      formData.append('published', 'false');
      formData.append('scheduled_publish_time', String(params.scheduledPublishTime));
    }

    const res = await fetch(uploadUrl, {
      method: 'POST',
      body: formData,
    });

    return parseGraphResponse(res);
  },
};
