import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  FolderOpen,
  KeyRound,
  Play,
  Plus,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  facebookApi,
  FacebookConfigStatus,
} from '@/services/facebook.service';

type PublishMode = 'draft' | 'schedule' | 'publish';
type RowStatus = 'pending' | 'uploading' | 'done' | 'error';

interface VideoQueueRow {
  uid: string;
  videoFile: File | null;
  videoPath?: string;
  videoName?: string;
  videoSizeMb?: number;
  thumbFile: File | null;
  thumbPath?: string;
  thumbName?: string;
  isAiGenerated: boolean;
  title: string;
  description: string;
  pageId: string;
  publishMode: PublishMode;
  scheduleDateTime: string;
  status: RowStatus;
  progress: number;
  statusText: string;
  resultId?: string;
}

function getDefaultScheduleLocal(): string {
  const d = new Date(Date.now() + 30 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function createEmptyRow(defaultPageId = '', videoFile: File | null = null): VideoQueueRow {
  return {
    uid: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    videoFile,
    thumbFile: null,
    isAiGenerated: true,
    title: '',
    description: '',
    pageId: defaultPageId,
    publishMode: 'draft',
    scheduleDateTime: getDefaultScheduleLocal(),
    status: 'pending',
    progress: 0,
    statusText: 'Chờ chạy',
  };
}

export const FacebookPage = () => {
  const [status, setStatus] = useState<FacebookConfigStatus | null>(null);

  const [rows, setRows] = useState<VideoQueueRow[]>(() => [createEmptyRow()]);
  const [isRunningQueue, setIsRunningQueue] = useState(false);
  const stopRequestedRef = useRef(false);

  // Batch auto-fill from folder & txt (persisted in localStorage)
  const [folderPath, setFolderPath] = useState(() => {
    try {
      return localStorage.getItem('fb_batch_folder_path') ?? '/Users/quangnynh/Desktop/fb';
    } catch {
      return '/Users/quangnynh/Desktop/fb';
    }
  });
  const [txtPath, setTxtPath] = useState(() => {
    try {
      return localStorage.getItem('fb_batch_txt_path') ?? '/Users/quangnynh/Downloads/#7 GMT 1111 Tittle copy.txt';
    } catch {
      return '/Users/quangnynh/Downloads/#7 GMT 1111 Tittle copy.txt';
    }
  });
  const [startNumber, setStartNumber] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('fb_batch_start_number'));
      return saved > 0 ? saved : 50;
    } catch {
      return 50;
    }
  });
  const [batchCount, setBatchCount] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('fb_batch_count'));
      return saved > 0 ? saved : 10;
    } catch {
      return 10;
    }
  });
  const [batchPageMode, setBatchPageMode] = useState(() => {
    try {
      return localStorage.getItem('fb_batch_page_mode') ?? '__round_robin__';
    } catch {
      return '__round_robin__';
    }
  });
  const [loadingBatch, setLoadingBatch] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem('fb_batch_folder_path', folderPath);
      localStorage.setItem('fb_batch_txt_path', txtPath);
      localStorage.setItem('fb_batch_start_number', String(startNumber));
      localStorage.setItem('fb_batch_count', String(batchCount));
      localStorage.setItem('fb_batch_page_mode', batchPageMode);
    } catch {
      // ignore storage errors
    }
  }, [folderPath, txtPath, startNumber, batchCount, batchPageMode]);

  const [showAppConfig, setShowAppConfig] = useState(false);
  const [appIdInput, setAppIdInput] = useState('');
  const [appSecretInput, setAppSecretInput] = useState('');
  const [savingAppConfig, setSavingAppConfig] = useState(false);

  const loadStatus = async () => {
    try {
      const s = await facebookApi.getStatus();
      setStatus(s);
      if (s.appId) {
        setAppIdInput((prev) => prev || s.appId || '');
      }
      if (s.pages?.length > 0) {
        const defaultId = s.pages[0].id;
        setRows((prev) =>
          prev.map((r) => (r.pageId ? r : { ...r, pageId: defaultId }))
        );
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err.message || 'Không thể kiểm tra cấu hình Facebook');
    }
  };

  const handleSaveAppConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAppConfig(true);
    try {
      const updated = await facebookApi.saveAppConfig(appIdInput, appSecretInput);
      setStatus(updated);
      setAppSecretInput('');
      setShowAppConfig(false);
      toast.success('Đã lưu App ID & App Secret vào máy!');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err.message || 'Không thể lưu cấu hình App');
    } finally {
      setSavingAppConfig(false);
    }
  };

  useEffect(() => {
    loadStatus();
    const onFocus = () => {
      loadStatus();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const handleConnectOAuth = async () => {
    if (!status?.hasAppId || !status?.hasAppSecret) {
      setShowAppConfig(true);
      toast.info('Vui lòng nhập Facebook App ID và App Secret trước');
      return;
    }
    try {
      const url = await facebookApi.getAuthUrl();
      window.open(url, '_blank', 'width=600,height=700');
      toast.info('Đang mở trang đăng nhập Facebook. Sau khi xác nhận, hãy quay lại ứng dụng.');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err.message || 'Không thể tạo link OAuth2');
    }
  };

  const updateRow = (uid: string, patch: Partial<VideoQueueRow>) => {
    setRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
  };

  const addEmptyRow = () => {
    const defaultPageId = status?.pages?.[0]?.id || '';
    setRows((prev) => [...prev, createEmptyRow(defaultPageId)]);
  };

  const removeRow = (uid: string) => {
    setRows((prev) => (prev.length <= 1 ? [createEmptyRow(status?.pages?.[0]?.id || '')] : prev.filter((r) => r.uid !== uid)));
  };

  const handleChooseFolder = async () => {
    const picker = (window as any).desktopFacebook?.selectFolder;
    if (!picker) {
      toast.info('Tính năng chọn thư mục khả dụng khi chạy bằng app Electron');
      return;
    }
    const chosen = await picker();
    if (chosen) setFolderPath(chosen);
  };

  const handleChooseTxt = async () => {
    const picker = (window as any).desktopFacebook?.selectTxt;
    if (!picker) {
      toast.info('Tính năng chọn file khả dụng khi chạy bằng app Electron');
      return;
    }
    const chosen = await picker();
    if (chosen) setTxtPath(chosen);
  };

  const handleLoadBatch = async () => {
    if (!folderPath.trim() || !txtPath.trim()) {
      toast.error('Vui lòng nhập đầy đủ đường dẫn thư mục và file .txt');
      return;
    }
    setLoadingBatch(true);
    try {
      const items = await facebookApi.scanBatch({
        folderPath: folderPath.trim(),
        txtPath: txtPath.trim(),
        startNumber,
        count: batchCount,
      });

      const pages = status?.pages || [];
      const newRows: VideoQueueRow[] = items.map((item, idx) => ({
        uid: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        videoFile: null,
        videoPath: item.videoPath,
        videoName: item.videoName,
        videoSizeMb: item.videoSizeMb,
        thumbFile: null,
        thumbPath: item.thumbPath,
        thumbName: item.thumbName,
        isAiGenerated: true,
        title: '',
        description: item.description,
        pageId:
          batchPageMode === '__round_robin__'
            ? pages.length > 0
              ? pages[idx % pages.length].id
              : ''
            : batchPageMode,
        publishMode: 'draft',
        scheduleDateTime: getDefaultScheduleLocal(),
        status: item.videoPath ? 'pending' : 'error',
        progress: 0,
        statusText: item.videoPath
          ? `Chờ chạy (#${item.indexNumber})`
          : `Không tìm thấy video #${item.indexNumber}`,
      }));

      setRows((prev) => {
        const hasOnlySingleEmpty =
          prev.length === 1 &&
          !prev[0].videoFile &&
          !prev[0].videoPath &&
          !prev[0].description &&
          prev[0].status === 'pending';
        return hasOnlySingleEmpty ? newRows : [...prev, ...newRows];
      });
      toast.success(`Đã nạp ${newRows.length} hàng (từ số ${startNumber} đến ${startNumber + newRows.length - 1})`);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err.message || 'Không thể nạp dữ liệu từ thư mục');
    } finally {
      setLoadingBatch(false);
    }
  };

  const uploadSingleRow = async (row: VideoQueueRow): Promise<boolean> => {
    if (!row.videoFile && !row.videoPath) {
      updateRow(row.uid, { status: 'error', statusText: 'Chưa chọn file video' });
      return false;
    }

    let scheduledUnix: number | undefined;
    if (row.publishMode === 'schedule') {
      const ms = new Date(row.scheduleDateTime).getTime();
      const nowSec = Math.floor(Date.now() / 1000);
      if (Number.isNaN(ms) || Math.floor(ms / 1000) < nowSec + 600) {
        updateRow(row.uid, {
          status: 'error',
          statusText: 'Thời gian lên lịch phải cách hiện tại ít nhất 10 phút',
        });
        return false;
      }
      scheduledUnix = Math.floor(ms / 1000);
    }

    updateRow(row.uid, {
      status: 'uploading',
      progress: 0,
      statusText: 'Đang chuẩn bị...',
    });

    try {
      const desktopBridge = (window as any).desktopFacebook;
      const directVideoPath =
        row.videoPath ||
        (row.videoFile && desktopBridge?.getPathForFile
          ? desktopBridge.getPathForFile(row.videoFile)
          : '');
      const directThumbPath =
        row.thumbPath ||
        (row.thumbFile && desktopBridge?.getPathForFile
          ? desktopBridge.getPathForFile(row.thumbFile)
          : '');

      const formData = new FormData();
      if (directVideoPath) {
        formData.append('videoPath', directVideoPath);
      } else if (row.videoFile) {
        formData.append('video', row.videoFile);
      }
      if (directThumbPath) {
        formData.append('thumbPath', directThumbPath);
      } else if (row.thumbFile) {
        formData.append('thumb', row.thumbFile);
      }
      if (row.pageId) {
        formData.append('pageId', row.pageId);
      }
      formData.append('isAiGenerated', String(row.isAiGenerated));
      formData.append('title', row.title);
      formData.append('description', row.description);
      formData.append('published', String(row.publishMode === 'publish'));
      formData.append('mode', row.publishMode);
      if (scheduledUnix) {
        formData.append('scheduledPublishTime', String(scheduledUnix));
      }

      const res = await facebookApi.scheduleVideo(formData, (percent, message) => {
        updateRow(row.uid, {
          progress: percent,
          statusText: message || `Đang tải lên (${percent}%)...`,
        });
      });

      updateRow(row.uid, {
        status: 'done',
        progress: 100,
        resultId: res.id,
        statusText: `Thành công (ID: ${res.id})`,
      });
      return true;
    } catch (err: any) {
      updateRow(row.uid, {
        status: 'error',
        statusText: err?.response?.data?.message || err.message || 'Upload thất bại',
      });
      return false;
    }
  };

  const handleRunQueue = async (concurrency = 1) => {
    if (!status?.configured) {
      toast.error('Vui lòng kết nối Facebook OAuth2 trước');
      return;
    }
    const targetRows = rows.filter((r) => r.status === 'pending' || r.status === 'error');
    if (targetRows.length === 0) {
      toast.info('Không có hàng nào đang chờ chạy');
      return;
    }

    stopRequestedRef.current = false;
    setIsRunningQueue(true);
    let successCount = 0;
    let nextIndex = 0;

    const workerCount = Math.min(concurrency, targetRows.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (!stopRequestedRef.current) {
        const idx = nextIndex++;
        if (idx >= targetRows.length) break;
        const ok = await uploadSingleRow(targetRows[idx]);
        if (ok) successCount++;
      }
    });

    await Promise.all(workers);

    if (stopRequestedRef.current) {
      toast.warning('Đã dừng hàng đợi theo yêu cầu');
    }
    setIsRunningQueue(false);
    toast.success(`Đã chạy xong ${successCount}/${targetRows.length} video`);
  };

  const handleStopQueue = () => {
    stopRequestedRef.current = true;
    toast.info('Sẽ dừng sau khi video hiện tại hoàn tất');
  };

  return (
    <div className="space-y-6 w-full min-w-0 mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Facebook Fanpage Video & Lên lịch</h1>
          <p className="text-sm text-muted-foreground">
            Tải video hàng loạt theo bảng, chạy tuần tự từng video qua Facebook Graph API ({status?.graphVersion || 'v27.0'})
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowAppConfig((v) => !v)}
          >
            <KeyRound className="mr-1.5 h-4 w-4" />
            Cấu hình App
          </Button>
          <Button size="sm" onClick={handleConnectOAuth}>
            Kết nối Facebook (OAuth2)
          </Button>
        </div>
      </div>

      {/* App ID & App Secret modal */}
      <Dialog open={showAppConfig} onOpenChange={setShowAppConfig}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cấu hình Meta App</DialogTitle>
            <DialogDescription>
              Nhập App ID và App Secret từ Meta for Developers. Thông tin sẽ được lưu cục bộ trên máy của bạn.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveAppConfig} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium">Facebook App ID</label>
              <input
                type="text"
                value={appIdInput}
                onChange={(e) => setAppIdInput(e.target.value)}
                placeholder="Ví dụ: 1883457473076383"
                className="h-9 w-full rounded-md border bg-background px-3 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium">
                Facebook App Secret{' '}
                {status?.hasAppSecret && (
                  <span className="text-emerald-600 dark:text-emerald-400">(Đã lưu trên máy)</span>
                )}
              </label>
              <input
                type="password"
                value={appSecretInput}
                onChange={(e) => setAppSecretInput(e.target.value)}
                placeholder={
                  status?.hasAppSecret
                    ? 'Để trống nếu giữ nguyên Secret cũ...'
                    : 'Nhập App Secret từ Meta Developers...'
                }
                className="h-9 w-full rounded-md border bg-background px-3 text-sm"
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowAppConfig(false)}
                disabled={savingAppConfig}
              >
                Hủy
              </Button>
              <Button type="submit" disabled={savingAppConfig}>
                {savingAppConfig ? 'Đang lưu...' : 'Lưu cấu hình'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Config status */}
      <div className="rounded-lg border bg-card p-4">
        {status?.configured ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <div className="flex items-center gap-3 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <div>
                <span className="font-medium">Đã kết nối Facebook</span> • Tìm thấy{' '}
                <strong>{status.pages?.length || 1}</strong> Fanpage
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-3 text-sm text-amber-600 dark:text-amber-400">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <p className="font-medium">
              Chưa kết nối Fanpage. Hãy bấm nút "Kết nối Facebook (OAuth2)" ở góc trên bên phải.
            </p>
          </div>
        )}
      </div>

      {/* Batch Queue Table */}
      <div className="space-y-4 rounded-lg border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Upload className="h-5 w-5 text-blue-500" />
            Danh sách video tải lên ({rows.length})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRunningQueue}
              onClick={addEmptyRow}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Thêm hàng
            </Button>

            {isRunningQueue ? (
              <Button type="button" variant="destructive" size="sm" onClick={handleStopQueue}>
                <Square className="mr-1.5 h-4 w-4" />
                Dừng sau video đang chạy
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!status?.configured}
                  onClick={() => handleRunQueue(1)}
                >
                  <Play className="mr-1.5 h-4 w-4" />
                  Chạy lần lượt
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!status?.configured}
                  onClick={() => handleRunQueue(5)}
                >
                  <Play className="mr-1.5 h-4 w-4" />
                  Chạy 5 video / lần
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Auto-fill batch from folder & txt */}
        <div className="flex flex-wrap items-end gap-3 rounded-md border bg-muted/30 p-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium">Thư mục Video & Ảnh bìa</label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRunningQueue}
              onClick={handleChooseFolder}
              title={folderPath || 'Chưa chọn thư mục Video & Ảnh bìa'}
              className="min-w-0 max-w-[280px] gap-2 bg-background"
            >
              <FolderOpen className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {folderPath
                  ? `Thư mục: ${folderPath.split(/[\\/]/).filter(Boolean).at(-1)}`
                  : 'Chọn thư mục Video & Ảnh'}
              </span>
            </Button>
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium">File .txt Mô tả</label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRunningQueue}
              onClick={handleChooseTxt}
              title={txtPath || 'Chưa chọn file .txt Mô tả'}
              className="min-w-0 max-w-[280px] gap-2 bg-background"
            >
              <FileText className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {txtPath
                  ? `File .txt: ${txtPath.split(/[\\/]/).filter(Boolean).at(-1)}`
                  : 'Chọn file .txt Mô tả'}
              </span>
            </Button>
          </div>
          <div className="w-20 space-y-1">
            <label className="block text-xs font-medium">Từ số</label>
            <input
              type="number"
              min={1}
              disabled={isRunningQueue}
              value={startNumber}
              onChange={(e) => setStartNumber(Math.max(1, Number(e.target.value) || 1))}
              className="h-8 w-full rounded border bg-background px-2 py-1 text-xs"
            />
          </div>
          <div className="w-20 space-y-1">
            <label className="block text-xs font-medium">Số hàng</label>
            <input
              type="number"
              min={1}
              max={200}
              disabled={isRunningQueue}
              value={batchCount}
              onChange={(e) => setBatchCount(Math.max(1, Number(e.target.value) || 1))}
              className="h-8 w-full rounded border bg-background px-2 py-1 text-xs"
            />
          </div>
          <div className="min-w-[180px] space-y-1">
            <label className="block text-xs font-medium">Kênh áp dụng</label>
            <select
              disabled={isRunningQueue}
              value={batchPageMode}
              onChange={(e) => {
                const mode = e.target.value;
                setBatchPageMode(mode);
                const pages = status?.pages || [];
                setRows((prev) =>
                  prev.map((r, idx) =>
                    r.status === 'pending' || r.status === 'error'
                      ? {
                          ...r,
                          pageId:
                            mode === '__round_robin__'
                              ? pages.length > 0
                                ? pages[idx % pages.length].id
                                : ''
                              : mode,
                        }
                      : r
                  )
                );
              }}
              className="h-8 w-full rounded border bg-background px-2 text-xs"
            >
              <option value="__round_robin__">Lần lượt từng kênh</option>
              {status?.pages?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={isRunningQueue || loadingBatch}
            onClick={handleLoadBatch}
            className="h-8 px-4"
          >
            {loadingBatch ? 'Đang nạp...' : 'Nạp vào bảng'}
          </Button>
        </div>

        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-muted/50 text-muted-foreground">
              <tr>
                <th className="p-2.5 w-10 text-center">#</th>
                <th className="p-2.5 min-w-[200px]">Video</th>
                <th className="p-2.5 min-w-[170px]">Ảnh bìa</th>
                <th className="p-2.5 w-14 text-center">AI</th>
                <th className="p-2.5 min-w-[240px]">Mô tả & Tiêu đề</th>
                <th className="p-2.5 min-w-[180px]">Kênh (Fanpage)</th>
                <th className="p-2.5 min-w-[190px]">Chế độ đăng</th>
                <th className="p-2.5 min-w-[200px]">Trạng thái</th>
                <th className="p-2.5 w-24 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((row, idx) => {
                const disabled = row.status === 'uploading' || isRunningQueue;
                return (
                  <tr key={row.uid} className="align-top hover:bg-muted/20">
                    <td className="p-2.5 text-center font-medium text-muted-foreground">
                      {idx + 1}
                    </td>

                    {/* Video */}
                    <td className="p-2.5 space-y-1">
                      <input
                        type="file"
                        accept="video/*"
                        disabled={disabled}
                        onChange={(e) =>
                          updateRow(row.uid, {
                            videoFile: e.target.files?.[0] || null,
                            videoPath: undefined,
                            videoName: undefined,
                            videoSizeMb: undefined,
                            status: 'pending',
                            progress: 0,
                            statusText: 'Chờ chạy',
                          })
                        }
                        className="block w-full text-[11px] file:mr-2 file:rounded file:border-0 file:bg-primary file:px-2 file:py-1 file:text-[11px] file:text-primary-foreground"
                      />
                      {(row.videoFile || row.videoName) && (
                        <p
                          className="truncate max-w-[200px] text-[11px] text-muted-foreground"
                          title={row.videoFile?.name || row.videoName}
                        >
                          {row.videoFile
                            ? `${row.videoFile.name} (${(row.videoFile.size / (1024 * 1024)).toFixed(1)} MB)`
                            : `${row.videoName} (${row.videoSizeMb ?? 0} MB)`}
                        </p>
                      )}
                    </td>

                    {/* Ảnh bìa */}
                    <td className="p-2.5 space-y-1">
                      <input
                        type="file"
                        accept="image/*"
                        disabled={disabled}
                        onChange={(e) =>
                          updateRow(row.uid, {
                            thumbFile: e.target.files?.[0] || null,
                            thumbPath: undefined,
                            thumbName: undefined,
                          })
                        }
                        className="block w-full text-[11px] file:mr-2 file:rounded file:border-0 file:bg-secondary file:px-2 file:py-1 file:text-[11px] file:text-secondary-foreground"
                      />
                      {(row.thumbFile || row.thumbName) && (
                        <p
                          className="truncate max-w-[170px] text-[11px] text-muted-foreground"
                          title={row.thumbFile?.name || row.thumbName}
                        >
                          {row.thumbFile?.name || row.thumbName}
                        </p>
                      )}
                    </td>

                    {/* AI */}
                    <td className="p-2.5 text-center pt-3">
                      <input
                        type="checkbox"
                        disabled={disabled}
                        checked={row.isAiGenerated}
                        onChange={(e) => updateRow(row.uid, { isAiGenerated: e.target.checked })}
                        title="Gắn nhãn nội dung tạo bởi AI"
                        className="h-4 w-4 cursor-pointer"
                      />
                    </td>

                    {/* Mô tả & Tiêu đề */}
                    <td className="p-2.5 space-y-1.5">
                      <input
                        type="text"
                        disabled={disabled}
                        value={row.title}
                        onChange={(e) => updateRow(row.uid, { title: e.target.value })}
                        placeholder="Tiêu đề (tùy chọn)..."
                        className="w-full rounded border bg-background px-2 py-1 text-xs"
                      />
                      <textarea
                        rows={2}
                        disabled={disabled}
                        value={row.description}
                        onChange={(e) => updateRow(row.uid, { description: e.target.value })}
                        placeholder="Nhập mô tả, hashtag..."
                        className="w-full rounded border bg-background px-2 py-1 text-xs"
                      />
                    </td>

                    {/* Kênh */}
                    <td className="p-2.5">
                      <select
                        disabled={disabled}
                        value={row.pageId}
                        onChange={(e) => updateRow(row.uid, { pageId: e.target.value })}
                        className="w-full rounded border bg-background px-2 py-1.5 text-xs"
                      >
                        {status?.pages && status.pages.length > 0 ? (
                          status.pages.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))
                        ) : (
                          <option value="">Mặc định (.env)</option>
                        )}
                      </select>
                    </td>

                    {/* Chế độ đăng */}
                    <td className="p-2.5 space-y-1.5">
                      <select
                        disabled={disabled}
                        value={row.publishMode}
                        onChange={(e) =>
                          updateRow(row.uid, { publishMode: e.target.value as PublishMode })
                        }
                        className="w-full rounded border bg-background px-2 py-1.5 text-xs"
                      >
                        <option value="draft">Lưu bản nháp</option>
                        <option value="schedule">Lên lịch đăng</option>
                        <option value="publish">Đăng ngay</option>
                      </select>
                      {row.publishMode === 'schedule' && (
                        <input
                          type="datetime-local"
                          disabled={disabled}
                          value={row.scheduleDateTime}
                          onChange={(e) =>
                            updateRow(row.uid, { scheduleDateTime: e.target.value })
                          }
                          className="w-full rounded border bg-background px-2 py-1 text-[11px]"
                        />
                      )}
                    </td>

                    {/* Trạng thái */}
                    <td className="p-2.5 space-y-1.5">
                      <p
                        className={
                          row.status === 'done'
                            ? 'font-medium text-emerald-600 dark:text-emerald-400'
                            : row.status === 'error'
                              ? 'font-medium text-red-500'
                              : row.status === 'uploading'
                                ? 'font-medium text-blue-500'
                                : 'text-muted-foreground'
                        }
                      >
                        {row.statusText}
                      </p>
                      {row.status === 'uploading' && (
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full bg-blue-600 transition-all"
                            style={{ width: `${row.progress}%` }}
                          />
                        </div>
                      )}
                    </td>

                    {/* Thao tác */}
                    <td className="p-2.5 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={disabled || !status?.configured}
                          title="Chạy riêng hàng này"
                          onClick={() => uploadSingleRow(row)}
                        >
                          <Play className="h-3.5 w-3.5 text-blue-500" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={disabled}
                          title="Xóa hàng"
                          onClick={() => removeRow(row.uid)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-red-500" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
