import axios from 'axios';

const fbApi = axios.create({
  baseURL: 'http://localhost:8695/api/v1',
});

export interface FacebookConfigStatus {
  appId?: string;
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

export interface FacebookVideoItem {
  id: string;
  title?: string;
  description?: string;
  published?: boolean;
  scheduled_publish_time?: number;
  created_time?: string;
  permalink_url?: string;
  length?: number;
}

export const facebookApi = {
  async getStatus(): Promise<FacebookConfigStatus> {
    const res = await fbApi.get('/facebook/status');
    return res.data.data;
  },

  async saveAppConfig(appId: string, appSecret: string): Promise<FacebookConfigStatus> {
    const res = await fbApi.post('/facebook/config', { appId, appSecret });
    return res.data.data;
  },

  async getAuthUrl(): Promise<string> {
    const res = await fbApi.get('/facebook/auth-url');
    return res.data.url;
  },

  async selectPage(pageId: string): Promise<{ id: string; name: string }> {
    const res = await fbApi.post('/facebook/select-page', { pageId });
    return res.data.data;
  },

  async exchangeToken(userToken: string): Promise<{
    longLivedUserToken: string;
    pages: FacebookPageInfo[];
  }> {
    const res = await fbApi.post('/facebook/exchange-token', { userToken });
    return res.data.data;
  },

  async scanBatch(payload: {
    folderPath: string;
    txtPath: string;
    startNumber: number;
    count: number;
  }): Promise<
    Array<{
      indexNumber: number;
      videoPath: string;
      videoName: string;
      videoSizeMb: number;
      thumbPath: string;
      thumbName: string;
      description: string;
    }>
  > {
    const res = await fbApi.post('/facebook/scan-batch', payload);
    return res.data.data;
  },

  async listVideos(): Promise<FacebookVideoItem[]> {
    const res = await fbApi.get('/facebook/videos');
    return res.data.data;
  },

  async scheduleVideo(
    formData: FormData,
    onUploadProgress?: (percent: number, message?: string) => void
  ): Promise<{ id: string }> {
    const response = await fetch('http://localhost:8695/api/v1/facebook/schedule-video', {
      method: 'POST',
      body: formData,
    });

    const contentType = response.headers.get('content-type') || '';
    if (!response.ok && !contentType.includes('application/x-ndjson')) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData?.message || `Upload thất bại (HTTP ${response.status})`);
    }

    if (!response.body) {
      throw new Error('Trình duyệt không hỗ trợ đọc stream phản hồi');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalResult: { id: string } | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const evt = JSON.parse(trimmed);
        if (evt.type === 'progress') {
          onUploadProgress?.(evt.percent ?? 0, evt.message);
        } else if (evt.type === 'error') {
          throw new Error(evt.message || 'Upload video thất bại');
        } else if (evt.type === 'done') {
          onUploadProgress?.(100, 'Hoàn tất!');
          finalResult = evt.data;
        }
      }
    }

    if (!finalResult) {
      throw new Error('Không nhận được kết quả hoàn tất từ server');
    }
    return finalResult;
  },
};
