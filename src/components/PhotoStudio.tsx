import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Columns2,
  Crop,
  Download,
  Eye,
  FlipHorizontal2,
  FlipVertical2,
  ImagePlus,
  MessageSquare,
  Redo2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import type { Attachment, LanguageMode } from '../types';
import { makeId } from '../utils/files';
import { saveOrShareBlob } from '../utils/nativePlatform';
import {
  CROP_RATIOS,
  DEFAULT_EDIT_STATE,
  FILTER_PRESETS,
  clamp,
  exportCanvasToBlob,
  getSuggestedDownloadName,
  loadImageFile,
  renderEditedCanvas,
  statesEqual,
  type CropRect,
  type EditState,
  type ExportFormat,
  type FilterPresetId,
} from '../utils/imageEditor';

type StudioTab = 'filters' | 'adjust' | 'crop' | 'export';

interface LoadedPhoto {
  img: HTMLImageElement;
  objectUrl: string;
  name: string;
  naturalWidth: number;
  naturalHeight: number;
}

interface PhotoStudioProps {
  language: LanguageMode;
  onSendToChat: (attachment: Attachment) => void;
}

interface SliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue: number;
  displayValue: string;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
}

function SliderControl({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue,
  displayValue,
  onChange,
  onCommit,
}: SliderControlProps) {
  const modified = value !== defaultValue;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#28404B] dark:text-[#C8D8DF]">
          {label}
        </span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs tabular-nums text-[#4E6671] dark:text-[#96AEBA]">
            {displayValue}
          </span>
          {modified && (
            <button
              type="button"
              onClick={() => {
                onChange(defaultValue);
                onCommit?.(defaultValue);
              }}
              aria-label={`Reset ${label}`}
              className="text-[11px] text-[#0E6B78] dark:text-[#5DC2CF] hover:underline cursor-pointer"
            >
              Reset
            </button>
          )}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={(e) =>
          onCommit?.(Number((e.target as HTMLInputElement).value))
        }
        onKeyUp={(e) =>
          onCommit?.(Number((e.target as HTMLInputElement).value))
        }
        className="w-full h-2 rounded-lg appearance-none bg-[#DCE5E9] dark:bg-[#22353E] accent-[#0E6B78] dark:accent-[#38A3B0] cursor-pointer"
      />
    </div>
  );
}

const MAX_PREVIEW_DIM = 1200;
const MAX_EXPORT_DIM = 2400;

export function PhotoStudio({ language, onSendToChat }: PhotoStudioProps) {
  const isHi = language === 'hi';

  const [photo, setPhoto] = useState<LoadedPhoto | null>(null);
  const [editState, setEditState] = useState<EditState>(DEFAULT_EDIT_STATE);
  const [history, setHistory] = useState<EditState[]>([DEFAULT_EDIT_STATE]);
  const [historyIndex, setHistoryIndex] = useState(0);

  const [activeTab, setActiveTab] = useState<StudioTab>('filters');
  const [compareMode, setCompareMode] = useState(false);
  const [splitPos, setSplitPos] = useState(0.5);
  const [showOriginal, setShowOriginal] = useState(false);

  const [cropDraft, setCropDraft] = useState<CropRect>({
    x: 0.08,
    y: 0.08,
    w: 0.84,
    h: 0.84,
  });
  const [selectedRatio, setSelectedRatio] = useState<string>('free');

  const [exportFormat, setExportFormat] = useState<ExportFormat>('image/jpeg');
  const [jpegQuality, setJpegQuality] = useState(92);
  const [isExporting, setIsExporting] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [thumbnails, setThumbnails] = useState<Record<FilterPresetId, string>>(
    {} as Record<FilterPresetId, string>
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const afterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const beforeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const cropBoxRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    type: 'move' | 'nw' | 'ne' | 'sw' | 'se';
    startX: number;
    startY: number;
    startRect: CropRect;
  } | null>(null);
  const splitDragRef = useRef(false);

  const isCropTab = activeTab === 'crop' && photo !== null;

  // Revoke previous object URL cleanly
  useEffect(() => {
    return () => {
      if (photo?.objectUrl) {
        URL.revokeObjectURL(photo.objectUrl);
      }
    };
  }, [photo?.objectUrl]);

  const commitHistory = useCallback(
    (nextState: EditState) => {
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIndex + 1);
        if (statesEqual(sliced[sliced.length - 1], nextState)) {
          return sliced;
        }
        const appended = [...sliced, nextState].slice(-30);
        setHistoryIndex(appended.length - 1);
        return appended;
      });
    },
    [historyIndex]
  );

  const applyAndCommit = useCallback(
    (updater: (prev: EditState) => EditState) => {
      setEditState((prev) => {
        const next = updater(prev);
        commitHistory(next);
        return next;
      });
    },
    [commitHistory]
  );

  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;

  const handleUndo = () => {
    if (!canUndo) return;
    const nextIdx = historyIndex - 1;
    setHistoryIndex(nextIdx);
    setEditState(history[nextIdx]);
  };

  const handleRedo = () => {
    if (!canRedo) return;
    const nextIdx = historyIndex + 1;
    setHistoryIndex(nextIdx);
    setEditState(history[nextIdx]);
  };

  const handleResetAll = () => {
    setEditState(DEFAULT_EDIT_STATE);
    setCropDraft({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
    setSelectedRatio('free');
    setCompareMode(false);
    setShowOriginal(false);
    commitHistory(DEFAULT_EDIT_STATE);
  };

  const handleFileSelection = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const loaded = await loadImageFile(file);
      setPhoto((prev) => {
        if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
        return {
          img: loaded.img,
          objectUrl: loaded.objectUrl,
          name: loaded.name,
          naturalWidth: loaded.width,
          naturalHeight: loaded.height,
        };
      });
      setEditState(DEFAULT_EDIT_STATE);
      setHistory([DEFAULT_EDIT_STATE]);
      setHistoryIndex(0);
      setCropDraft({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
      setSelectedRatio('free');
      setCompareMode(false);
      setShowOriginal(false);
      setActiveTab('filters');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isHi
          ? 'फ़ोटो खोलने में समस्या आई।'
          : 'Could not open this photo.'
      );
    }
  };

  // Generate small live filter preview thumbnails once per photo load
  useEffect(() => {
    if (!photo) {
      setThumbnails({} as Record<FilterPresetId, string>);
      return;
    }

    const generated = {} as Record<FilterPresetId, string>;
    for (const preset of FILTER_PRESETS) {
      const c = renderEditedCanvas(
        photo.img,
        { ...DEFAULT_EDIT_STATE, ...preset.values, preset: preset.id },
        140,
        { ignoreCrop: true }
      );
      generated[preset.id] = c.toDataURL('image/jpeg', 0.72);
    }
    setThumbnails(generated);
  }, [photo]);

  // Render preview canvases smoothly whenever photo/editState/mode changes
  useEffect(() => {
    if (!photo) return;

    const afterEl = afterCanvasRef.current;
    if (afterEl) {
      const rendered = renderEditedCanvas(photo.img, editState, MAX_PREVIEW_DIM, {
        ignoreCrop: isCropTab,
        bypassFilters: showOriginal && !isCropTab,
      });
      afterEl.width = rendered.width;
      afterEl.height = rendered.height;
      const ctx = afterEl.getContext('2d');
      ctx?.clearRect(0, 0, afterEl.width, afterEl.height);
      ctx?.drawImage(rendered, 0, 0);
    }

    const beforeEl = beforeCanvasRef.current;
    if (beforeEl && compareMode && !isCropTab) {
      const base = renderEditedCanvas(photo.img, editState, MAX_PREVIEW_DIM, {
        ignoreCrop: false,
        bypassFilters: true,
      });
      beforeEl.width = base.width;
      beforeEl.height = base.height;
      const ctx = beforeEl.getContext('2d');
      ctx?.clearRect(0, 0, beforeEl.width, beforeEl.height);
      ctx?.drawImage(base, 0, 0);
    }
  }, [photo, editState, isCropTab, compareMode, showOriginal]);

  // When entering Crop tab, seed cropDraft from existing crop or full inset frame
  useEffect(() => {
    if (!isCropTab) return;
    if (editState.crop) {
      setCropDraft(editState.crop);
    } else {
      setCropDraft({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
    }
  }, [isCropTab]);

  // Compute current aspect ratio & output pixel dimensions
  const outputDimensions = useMemo(() => {
    if (!photo) return { width: 0, height: 0 };
    const normRot = ((editState.rotation % 360) + 360) % 360;
    const swap = normRot === 90 || normRot === 270;
    const rawW = swap ? photo.naturalHeight : photo.naturalWidth;
    const rawH = swap ? photo.naturalWidth : photo.naturalHeight;
    const scale = Math.min(1, MAX_EXPORT_DIM / Math.max(rawW, rawH, 1));
    const baseW = Math.round(rawW * scale);
    const baseH = Math.round(rawH * scale);
    if (!editState.crop) return { width: baseW, height: baseH };
    return {
      width: Math.max(1, Math.round(baseW * editState.crop.w)),
      height: Math.max(1, Math.round(baseH * editState.crop.h)),
    };
  }, [photo, editState.rotation, editState.crop]);

  const applyAspectRatio = (ratioId: string, ratio: number | null) => {
    setSelectedRatio(ratioId);
    if (!photo || ratio === null) return;

    const normRot = ((editState.rotation % 360) + 360) % 360;
    const swap = normRot === 90 || normRot === 270;
    const frameW = swap ? photo.naturalHeight : photo.naturalWidth;
    const frameH = swap ? photo.naturalWidth : photo.naturalHeight;
    const frameRatio = frameW / Math.max(frameH, 1);

    // Compute normalized rect matching requested ratio centered in frame
    let w = 0.88;
    let h = (w * frameRatio) / ratio;
    if (h > 0.88) {
      h = 0.88;
      w = (h * ratio) / frameRatio;
    }
    w = clamp(w, 0.12, 1);
    h = clamp(h, 0.12, 1);
    setCropDraft({
      x: (1 - w) / 2,
      y: (1 - h) / 2,
      w,
      h,
    });
  };

  // Pointer drag handling for crop box
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const box = cropBoxRef.current;
      if (dragStateRef.current && box) {
        const rect = box.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        const dx = (e.clientX - dragStateRef.current.startX) / rect.width;
        const dy = (e.clientY - dragStateRef.current.startY) / rect.height;
        const sr = dragStateRef.current.startRect;
        const minSize = 0.1;

        if (dragStateRef.current.type === 'move') {
          setCropDraft({
            x: clamp(sr.x + dx, 0, 1 - sr.w),
            y: clamp(sr.y + dy, 0, 1 - sr.h),
            w: sr.w,
            h: sr.h,
          });
        } else if (dragStateRef.current.type === 'se') {
          setCropDraft({
            x: sr.x,
            y: sr.y,
            w: clamp(sr.w + dx, minSize, 1 - sr.x),
            h: clamp(sr.h + dy, minSize, 1 - sr.y),
          });
        } else if (dragStateRef.current.type === 'sw') {
          const newX = clamp(sr.x + dx, 0, sr.x + sr.w - minSize);
          setCropDraft({
            x: newX,
            y: sr.y,
            w: sr.x + sr.w - newX,
            h: clamp(sr.h + dy, minSize, 1 - sr.y),
          });
        } else if (dragStateRef.current.type === 'ne') {
          const newY = clamp(sr.y + dy, 0, sr.y + sr.h - minSize);
          setCropDraft({
            x: sr.x,
            y: newY,
            w: clamp(sr.w + dx, minSize, 1 - sr.x),
            h: sr.y + sr.h - newY,
          });
        } else if (dragStateRef.current.type === 'nw') {
          const newX = clamp(sr.x + dx, 0, sr.x + sr.w - minSize);
          const newY = clamp(sr.y + dy, 0, sr.y + sr.h - minSize);
          setCropDraft({
            x: newX,
            y: newY,
            w: sr.x + sr.w - newX,
            h: sr.y + sr.h - newY,
          });
        }
      }

      if (splitDragRef.current && previewContainerRef.current) {
        const bounds = previewContainerRef.current.getBoundingClientRect();
        if (bounds.width > 0) {
          setSplitPos(clamp((e.clientX - bounds.left) / bounds.width, 0.02, 0.98));
        }
      }
    };

    const onPointerUp = () => {
      dragStateRef.current = null;
      splitDragRef.current = false;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  const handleApplyCrop = () => {
    applyAndCommit((prev) => ({
      ...prev,
      crop: { ...cropDraft },
    }));
    setStatusMsg(isHi ? 'क्रॉप लागू हो गया।' : 'Crop applied.');
    window.setTimeout(() => setStatusMsg(null), 2000);
    setActiveTab('filters');
  };

  const handleClearCrop = () => {
    applyAndCommit((prev) => ({ ...prev, crop: null }));
    setCropDraft({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
    setSelectedRatio('free');
  };

  const handleSelectPreset = (presetId: FilterPresetId) => {
    const preset = FILTER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    applyAndCommit((prev) => ({
      ...prev,
      ...preset.values,
      preset: preset.id,
    }));
  };

  const handleDownload = async () => {
    if (!photo || isExporting) return;
    setIsExporting(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const fullCanvas = renderEditedCanvas(photo.img, editState, MAX_EXPORT_DIM);
      const blob = await exportCanvasToBlob(
        fullCanvas,
        exportFormat,
        jpegQuality / 100
      );
      const fileName = getSuggestedDownloadName(photo.name, exportFormat);
      const saveResult = await saveOrShareBlob(
        blob,
        fileName,
        exportFormat,
        'MOANA Photo Studio'
      );
      if (!saveResult.ok) {
        throw new Error(saveResult.error || 'Could not save photo.');
      }

      setStatusMsg(
        saveResult.mode === 'native-share'
          ? isHi
            ? `फ़ोटो शेयर/सेव शीट खोली गई (${exportFormat === 'image/png' ? 'PNG' : 'JPG'})।`
            : `Opened Android save/share sheet (${exportFormat === 'image/png' ? 'PNG' : 'JPG'}).`
          : isHi
          ? `फ़ोटो ${exportFormat === 'image/png' ? 'PNG' : 'JPG'} में डाउनलोड हो गई।`
          : `Downloaded as ${exportFormat === 'image/png' ? 'PNG' : 'JPG'}.`
      );
      window.setTimeout(() => setStatusMsg(null), 2600);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isHi
          ? 'डाउनलोड में समस्या आई।'
          : 'Could not download the edited photo.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleSendEditedToChat = async () => {
    if (!photo) return;
    setIsExporting(true);
    setErrorMsg(null);

    try {
      const canvas = renderEditedCanvas(photo.img, editState, 1280);
      const blob = await exportCanvasToBlob(canvas, 'image/jpeg', 0.88);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
      const commaIdx = dataUrl.indexOf(',');
      const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
      const attachment: Attachment = {
        id: makeId(),
        name: getSuggestedDownloadName(photo.name, 'image/jpeg'),
        mimeType: 'image/jpeg',
        kind: 'image',
        size: blob.size,
        data: base64,
        previewUrl: dataUrl,
      };
      onSendToChat(attachment);
    } catch {
      setErrorMsg(
        isHi
          ? 'चैट में भेजने के लिए फ़ोटो तैयार नहीं हो सकी।'
          : 'Could not prepare this photo for chat.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const hasAnyEdits = !statesEqual(editState, DEFAULT_EDIT_STATE);

  const fileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept="image/*"
      className="hidden"
      onChange={(e) => {
        void handleFileSelection(e.target.files?.[0]);
        e.target.value = '';
      }}
    />
  );

  // Empty upload screen
  if (!photo) {
    return (
      <div
        className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8 sm:py-12"
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingFile(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setIsDraggingFile(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingFile(false);
          void handleFileSelection(e.dataTransfer.files?.[0]);
        }}
      >
        {fileInput}
        <div className="w-full max-w-xl mx-auto text-center">
          <div
            className={`rounded-2xl border border-dashed p-8 sm:p-12 transition-colors bg-white dark:bg-[#111E24] ${
              isDraggingFile
                ? 'border-[#0E6B78] bg-[#EEF6F7] dark:border-[#4ABAC8] dark:bg-[#142931]'
                : 'border-[#C5D4DA] dark:border-[#28404B]'
            }`}
          >
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E8F2F4] text-[#0E6B78] dark:bg-[#163139] dark:text-[#6EC6D2]">
              <ImagePlus className="w-7 h-7" />
            </div>

            <h1
              className="mt-5 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0F222B] dark:text-white"
              style={{ textWrap: 'balance' }}
            >
              {isHi ? 'MOANA फ़ोटो स्टूडियो' : 'MOANA Photo Studio'}
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-[#4E6671] dark:text-[#9CB3BD] max-w-md mx-auto">
              {isHi
                ? 'अपनी Android गैलरी या डिवाइस से फ़ोटो चुनें और सीधे ब्राउज़र में मुफ़्त एडिट करें। आपकी फ़ोटो पूरी तरह आपके डिवाइस पर ही प्रोसेस होती है।'
                : 'Upload a photo from your Android gallery or device and edit it free right in your browser. Processing stays private on your device.'}
            </p>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl bg-[#0E6B78] hover:bg-[#0B5762] dark:bg-[#1E818F] dark:hover:bg-[#2495A5] px-6 py-3 text-sm font-medium text-white transition-colors cursor-pointer min-h-[44px]"
            >
              <Upload className="w-4 h-4" />
              <span>
                {isHi ? 'गैलरी से फ़ोटो चुनें' : 'Choose photo from gallery'}
              </span>
            </button>

            <p className="mt-3 text-xs text-[#647B86] dark:text-[#7F98A3]">
              {isHi
                ? 'JPG, PNG, WebP · अधिकतम 25 MB'
                : 'JPG, PNG, WebP · Drag and drop supported · Up to 25 MB'}
            </p>

            {errorMsg && (
              <p
                role="alert"
                className="mt-4 rounded-lg border border-[#F3C2BF] dark:border-[#5C2A28] bg-[#FEF3F2] dark:bg-[#2A1616] px-3 py-2 text-xs text-[#912018] dark:text-[#FDA29B]"
              >
                {errorMsg}
              </p>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-[#58707B] dark:text-[#8CA3AE]">
            <span>{isHi ? 'क्रॉप और रोटेट' : 'Crop & rotate'}</span>
            <span aria-hidden="true">·</span>
            <span>{isHi ? 'ब्राइटनेस और कंट्रास्ट' : 'Brightness & contrast'}</span>
            <span aria-hidden="true">·</span>
            <span>{isHi ? 'कलर फ़िल्टर' : 'Color filters'}</span>
            <span aria-hidden="true">·</span>
            <span>{isHi ? 'ब्लर और शार्प' : 'Blur & sharpen'}</span>
            <span aria-hidden="true">·</span>
            <span>{isHi ? 'JPG / PNG डाउनलोड' : 'JPG & PNG download'}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 min-h-0 flex-col lg:flex-row overflow-hidden">
      {fileInput}

      {/* Main canvas viewport */}
      <div className="flex flex-1 min-w-0 min-h-0 flex-col bg-[#E8EEF1] dark:bg-[#081014]">
        {/* Studio quick action bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-5 py-2.5 border-b border-[#DCE5E9] dark:border-[#1D2F38] bg-[#F4F7F8] dark:bg-[#0E181D] shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFE3] dark:border-[#243842] bg-white dark:bg-[#132229] hover:bg-[#ECF1F3] dark:hover:bg-[#1A2D36] px-2.5 py-1.5 text-xs font-medium text-[#28404B] dark:text-[#D1E0E6] transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[36px]"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {isHi ? 'नई फ़ोटो' : 'Change photo'}
              </span>
              <span className="sm:hidden">{isHi ? 'बदलें' : 'Photo'}</span>
            </button>

            <button
              type="button"
              onClick={handleUndo}
              disabled={!canUndo}
              aria-label={isHi ? 'वापस लें' : 'Undo'}
              className={`rounded-lg p-2 transition-colors min-h-[36px] min-w-[36px] flex items-center justify-center ${
                canUndo
                  ? 'text-[#28404B] dark:text-[#D1E0E6] hover:bg-[#DCE5E9] dark:hover:bg-[#1B2D35] cursor-pointer'
                  : 'text-[#9DB0B9] dark:text-[#4D6570] cursor-not-allowed'
              }`}
            >
              <Undo2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleRedo}
              disabled={!canRedo}
              aria-label={isHi ? 'दोबारा करें' : 'Redo'}
              className={`rounded-lg p-2 transition-colors min-h-[36px] min-w-[36px] flex items-center justify-center ${
                canRedo
                  ? 'text-[#28404B] dark:text-[#D1E0E6] hover:bg-[#DCE5E9] dark:hover:bg-[#1B2D35] cursor-pointer'
                  : 'text-[#9DB0B9] dark:text-[#4D6570] cursor-not-allowed'
              }`}
            >
              <Redo2 className="w-4 h-4" />
            </button>

            {hasAnyEdits && (
              <button
                type="button"
                onClick={handleResetAll}
                className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#526A75] hover:text-[#0F222B] hover:bg-[#DCE5E9] dark:text-[#92AAB4] dark:hover:text-white dark:hover:bg-[#1B2D35] transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[36px]"
              >
                {isHi ? 'रीसेट' : 'Reset'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {!isCropTab && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setCompareMode((v) => !v);
                    setShowOriginal(false);
                  }}
                  aria-pressed={compareMode}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 border min-h-[36px] ${
                    compareMode
                      ? 'border-[#0E6B78]/40 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/50 dark:bg-[#14333B] dark:text-[#7CD0DB]'
                      : 'border-transparent text-[#3D5560] dark:text-[#A8BEC7] hover:bg-[#DCE5E9] dark:hover:bg-[#1B2D35]'
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5" />
                  <span>{isHi ? 'पहले / बाद' : 'Compare'}</span>
                </button>

                <button
                  type="button"
                  onPointerDown={() => {
                    setCompareMode(false);
                    setShowOriginal(true);
                  }}
                  onPointerUp={() => setShowOriginal(false)}
                  onPointerLeave={() => setShowOriginal(false)}
                  onClick={() => {
                    // Also allow quick click toggle on touch devices if user prefers
                    if (showOriginal) setShowOriginal(false);
                  }}
                  aria-label="Hold to view original"
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 border min-h-[36px] ${
                    showOriginal
                      ? 'border-[#0E6B78]/40 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/50 dark:bg-[#14333B] dark:text-[#7CD0DB]'
                      : 'border-transparent text-[#3D5560] dark:text-[#A8BEC7] hover:bg-[#DCE5E9] dark:hover:bg-[#1B2D35]'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {isHi ? 'मूल देखें' : 'Original'}
                  </span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => void handleDownload()}
              disabled={isExporting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E6B78] hover:bg-[#0B5762] dark:bg-[#1E818F] dark:hover:bg-[#2596A6] px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[36px]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exportFormat === 'image/png' ? 'PNG' : 'JPG'}</span>
            </button>
          </div>
        </div>

        {/* Status / error banners */}
        {(errorMsg || statusMsg) && (
          <div className="px-4 pt-2 shrink-0">
            {errorMsg ? (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 rounded-lg border border-[#F3C2BF] dark:border-[#5C2A28] bg-[#FEF3F2] dark:bg-[#2A1616] px-3 py-2 text-xs text-[#912018] dark:text-[#FDA29B]"
              >
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="p-0.5 cursor-pointer"
                  aria-label="Dismiss error"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-[#BBDDE2] dark:border-[#244D54] bg-[#EAF5F7] dark:bg-[#132E34] px-3 py-1.5 text-xs text-[#0B5762] dark:text-[#7CD0DB]">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>{statusMsg}</span>
              </div>
            )}
          </div>
        )}

        {/* Canvas center stage */}
        <div className="flex-1 min-h-0 flex items-center justify-center p-3 sm:p-6 overflow-hidden select-none">
          <div
            ref={previewContainerRef}
            className="relative max-w-full max-h-full flex items-center justify-center rounded-lg overflow-hidden shadow-sm border border-[#CFDADE] dark:border-[#1E313A] bg-[#D9E2E6] dark:bg-[#0E191E]"
          >
            {/* Base rendered canvas (edited, or original when holding Original / cropping) */}
            <canvas
              ref={afterCanvasRef}
              className="block max-w-full max-h-[46vh] lg:max-h-[72vh] w-auto h-auto object-contain"
            />

            {/* Before / After split comparison overlay */}
            {compareMode && !isCropTab && (
              <>
                <div
                  className="absolute inset-0 overflow-hidden pointer-events-none"
                  style={{
                    clipPath: `inset(0 ${Math.round((1 - splitPos) * 1000) / 10}% 0 0)`,
                  }}
                >
                  <canvas
                    ref={beforeCanvasRef}
                    className="block w-full h-full object-contain"
                  />
                </div>

                {/* Vertical handle */}
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="Before and after comparison slider"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(splitPos * 100)}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    splitDragRef.current = true;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') setSplitPos((p) => clamp(p - 0.05, 0.02, 0.98));
                    if (e.key === 'ArrowRight') setSplitPos((p) => clamp(p + 0.05, 0.02, 0.98));
                  }}
                  style={{ left: `${splitPos * 100}%` }}
                  className="absolute top-0 bottom-0 -ml-3 w-6 flex items-center justify-center cursor-ew-resize touch-none"
                >
                  <div className="w-0.5 h-full bg-white shadow-[0_0_4px_rgba(0,0,0,0.5)]" />
                  <div className="absolute w-8 h-8 rounded-full bg-white text-[#0F222B] border border-[#CFDADE] shadow-md flex items-center justify-center">
                    <Columns2 className="w-3.5 h-3.5" />
                  </div>
                </div>

                <span className="pointer-events-none absolute top-2.5 left-2.5 rounded-md bg-black/65 px-2 py-0.5 text-[11px] font-medium text-white">
                  {isHi ? 'पहले' : 'Before'}
                </span>
                <span className="pointer-events-none absolute top-2.5 right-2.5 rounded-md bg-[#0E6B78]/90 px-2 py-0.5 text-[11px] font-medium text-white">
                  {isHi ? 'बाद' : 'After'}
                </span>
              </>
            )}

            {/* Original label when pressing Original */}
            {showOriginal && !isCropTab && (
              <span className="pointer-events-none absolute top-2.5 left-2.5 rounded-md bg-black/70 px-2.5 py-1 text-[11px] font-medium text-white">
                {isHi ? 'मूल फ़ोटो' : 'Original'}
              </span>
            )}

            {/* Interactive Crop Box */}
            {isCropTab && (
              <div
                ref={cropBoxRef}
                className="absolute inset-0 touch-none"
              >
                {/* Dim overlay via box-shadow trick on active crop region */}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragStateRef.current = {
                      type: 'move',
                      startX: e.clientX,
                      startY: e.clientY,
                      startRect: { ...cropDraft },
                    };
                  }}
                  style={{
                    left: `${cropDraft.x * 100}%`,
                    top: `${cropDraft.y * 100}%`,
                    width: `${cropDraft.w * 100}%`,
                    height: `${cropDraft.h * 100}%`,
                    boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.52)',
                  }}
                  className="absolute border-2 border-white cursor-move"
                >
                  {/* Rule of thirds guides */}
                  <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                    <div className="border-r border-b border-white/35" />
                    <div className="border-r border-b border-white/35" />
                    <div className="border-b border-white/35" />
                    <div className="border-r border-b border-white/35" />
                    <div className="border-r border-b border-white/35" />
                    <div className="border-b border-white/35" />
                    <div className="border-r border-white/35" />
                    <div className="border-r border-white/35" />
                    <div />
                  </div>

                  {/* 4 corner drag handles */}
                  {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                    const posClass =
                      corner === 'nw'
                        ? '-top-2.5 -left-2.5 cursor-nwse-resize'
                        : corner === 'ne'
                        ? '-top-2.5 -right-2.5 cursor-nesw-resize'
                        : corner === 'sw'
                        ? '-bottom-2.5 -left-2.5 cursor-nesw-resize'
                        : '-bottom-2.5 -right-2.5 cursor-nwse-resize';

                    return (
                      <div
                        key={corner}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          dragStateRef.current = {
                            type: corner,
                            startX: e.clientX,
                            startY: e.clientY,
                            startRect: { ...cropDraft },
                          };
                        }}
                        className={`absolute w-6 h-6 flex items-center justify-center ${posClass}`}
                      >
                        <div className="w-3.5 h-3.5 rounded-full bg-white border-2 border-[#0E6B78] shadow-sm" />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Quiet dimension strip */}
        <div className="hidden lg:flex items-center justify-between px-5 py-2 border-t border-[#DCE5E9] dark:border-[#1D2F38] bg-[#F4F7F8] dark:bg-[#0E181D] text-xs text-[#58707B] dark:text-[#8CA3AE] shrink-0">
          <span className="truncate max-w-[320px]">{photo.name}</span>
          <span className="font-mono tabular-nums">
            {outputDimensions.width} × {outputDimensions.height} px
          </span>
        </div>
      </div>

      {/* Inspector panel (side rail on desktop, bottom panel on mobile) */}
      <aside className="flex w-full lg:w-[320px] shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-[#DCE5E9] dark:border-[#1D2F38] bg-white dark:bg-[#111E24] max-h-[44vh] lg:max-h-full">
        {/* Tool tabs */}
        <div
          role="tablist"
          aria-label="Photo editing tools"
          className="grid grid-cols-4 border-b border-[#DCE5E9] dark:border-[#1D2F38] shrink-0"
        >
          {(
            [
              { id: 'filters', labelEn: 'Filters', labelHi: 'फ़िल्टर', icon: Sparkles },
              { id: 'adjust', labelEn: 'Adjust', labelHi: 'समायोजन', icon: SlidersHorizontal },
              { id: 'crop', labelEn: 'Crop', labelHi: 'क्रॉप', icon: Crop },
              { id: 'export', labelEn: 'Export', labelHi: 'सेव', icon: Download },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col sm:flex-row lg:flex-col items-center justify-center gap-1 py-2.5 px-1 text-[11px] font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap min-h-[48px] ${
                  active
                    ? 'border-[#0E6B78] text-[#0E6B78] dark:border-[#4ABAC8] dark:text-[#6EC6D2] bg-[#F4F9FA] dark:bg-[#14262E]'
                    : 'border-transparent text-[#58707B] dark:text-[#8CA3AE] hover:text-[#0F222B] dark:hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{isHi ? tab.labelHi : tab.labelEn}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable active tool content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {activeTab === 'filters' && (
            <div className="grid grid-cols-2 gap-2.5">
              {FILTER_PRESETS.map((preset) => {
                const active = editState.preset === preset.id;
                const thumbUrl = thumbnails[preset.id];
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`overflow-hidden rounded-xl border text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[#0E6B78] dark:border-[#4ABAC8] ring-1 ring-[#0E6B78] dark:ring-[#4ABAC8]'
                        : 'border-[#DCE5E9] dark:border-[#243842] hover:border-[#9EB5BF] dark:hover:border-[#395562]'
                    }`}
                  >
                    <div className="aspect-[16/10] w-full bg-[#E8EEF1] dark:bg-[#16272F] overflow-hidden">
                      {thumbUrl && (
                        <img
                          src={thumbUrl}
                          alt={isHi ? preset.labelHi : preset.labelEn}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="px-2.5 py-1.5 flex items-center justify-between gap-1 bg-white dark:bg-[#111E24]">
                      <span
                        className={`text-xs font-medium truncate ${
                          active
                            ? 'text-[#0E6B78] dark:text-[#6EC6D2]'
                            : 'text-[#28404B] dark:text-[#C8D8DF]'
                        }`}
                      >
                        {isHi ? preset.labelHi : preset.labelEn}
                      </span>
                      {active && (
                        <Check className="w-3.5 h-3.5 text-[#0E6B78] dark:text-[#6EC6D2] shrink-0" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {activeTab === 'adjust' && (
            <div className="space-y-4">
              <SliderControl
                label={isHi ? 'ब्राइटनेस' : 'Brightness'}
                value={editState.brightness}
                min={20}
                max={200}
                defaultValue={100}
                displayValue={`${editState.brightness}%`}
                onChange={(v) =>
                  setEditState((p) => ({ ...p, brightness: v }))
                }
                onCommit={(v) =>
                  applyAndCommit((p) => ({ ...p, brightness: v }))
                }
              />

              <SliderControl
                label={isHi ? 'कंट्रास्ट' : 'Contrast'}
                value={editState.contrast}
                min={20}
                max={200}
                defaultValue={100}
                displayValue={`${editState.contrast}%`}
                onChange={(v) =>
                  setEditState((p) => ({ ...p, contrast: v }))
                }
                onCommit={(v) =>
                  applyAndCommit((p) => ({ ...p, contrast: v }))
                }
              />

              <SliderControl
                label={isHi ? 'सैचुरेशन' : 'Saturation'}
                value={editState.saturation}
                min={0}
                max={200}
                defaultValue={100}
                displayValue={`${editState.saturation}%`}
                onChange={(v) =>
                  setEditState((p) => ({ ...p, saturation: v }))
                }
                onCommit={(v) =>
                  applyAndCommit((p) => ({ ...p, saturation: v }))
                }
              />

              <SliderControl
                label={isHi ? 'वार्मथ' : 'Warmth'}
                value={editState.warmth}
                min={-100}
                max={100}
                defaultValue={0}
                displayValue={editState.warmth > 0 ? `+${editState.warmth}` : `${editState.warmth}`}
                onChange={(v) => setEditState((p) => ({ ...p, warmth: v }))}
                onCommit={(v) =>
                  applyAndCommit((p) => ({ ...p, warmth: v }))
                }
              />

              <SliderControl
                label={isHi ? 'सेपिया' : 'Sepia'}
                value={editState.sepia}
                min={0}
                max={100}
                defaultValue={0}
                displayValue={`${editState.sepia}%`}
                onChange={(v) => setEditState((p) => ({ ...p, sepia: v }))}
                onCommit={(v) =>
                  applyAndCommit((p) => ({ ...p, sepia: v }))
                }
              />

              <hr className="border-t border-[#E4ECEF] dark:border-[#1E313A]" />

              <SliderControl
                label={isHi ? 'ब्लर' : 'Blur'}
                value={editState.blur}
                min={0}
                max={20}
                step={0.5}
                defaultValue={0}
                displayValue={`${editState.blur} px`}
                onChange={(v) => setEditState((p) => ({ ...p, blur: v }))}
                onCommit={(v) =>
                  applyAndCommit((p) => ({ ...p, blur: v }))
                }
              />

              <SliderControl
                label={isHi ? 'शार्पनेस' : 'Sharpen'}
                value={editState.sharpen}
                min={0}
                max={100}
                defaultValue={0}
                displayValue={`${editState.sharpen}%`}
                onChange={(v) => setEditState((p) => ({ ...p, sharpen: v }))}
                onCommit={(v) =>
                  applyAndCommit((p) => ({ ...p, sharpen: v }))
                }
              />
            </div>
          )}

          {activeTab === 'crop' && (
            <div className="space-y-5">
              {/* Aspect ratio presets */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#28404B] dark:text-[#C8D8DF]">
                  {isHi ? 'अनुपात चुनें' : 'Aspect ratio'}
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {CROP_RATIOS.map((opt) => {
                    const active = selectedRatio === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => applyAspectRatio(opt.id, opt.ratio)}
                        className={`rounded-lg border py-2 text-xs font-medium transition-colors cursor-pointer min-h-[38px] ${
                          active
                            ? 'bg-[#0E6B78] border-[#0E6B78] text-white dark:bg-[#1E818F] dark:border-[#1E818F]'
                            : 'bg-white border-[#D4DFE3] text-[#354E59] hover:bg-[#ECF1F3] dark:bg-[#15252C] dark:border-[#243842] dark:text-[#B9CDD6] dark:hover:bg-[#1C3039]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleApplyCrop}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0E6B78] hover:bg-[#0B5762] dark:bg-[#1E818F] dark:hover:bg-[#2596A6] px-3 py-2 text-xs font-medium text-white transition-colors cursor-pointer min-h-[40px]"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{isHi ? 'क्रॉप लागू करें' : 'Apply crop'}</span>
                  </button>
                  {editState.crop && (
                    <button
                      type="button"
                      onClick={handleClearCrop}
                      className="rounded-lg border border-[#D4DFE3] dark:border-[#243842] px-3 py-2 text-xs font-medium text-[#354E59] dark:text-[#C5D5DC] hover:bg-[#ECF1F3] dark:hover:bg-[#1C3039] transition-colors cursor-pointer min-h-[40px]"
                    >
                      {isHi ? 'हटाएँ' : 'Remove'}
                    </button>
                  )}
                </div>
              </div>

              <hr className="border-t border-[#E4ECEF] dark:border-[#1E313A]" />

              {/* Rotate & Flip */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#28404B] dark:text-[#C8D8DF]">
                  {isHi ? 'रोटेट और फ़्लिप' : 'Rotate & flip'}
                </p>
                <div className="grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      applyAndCommit((p) => ({
                        ...p,
                        rotation: (p.rotation + 270) % 360,
                      }))
                    }
                    aria-label="Rotate left 90 degrees"
                    className="flex flex-col items-center justify-center gap-1 rounded-lg border border-[#D4DFE3] dark:border-[#243842] bg-[#F6F9FA] dark:bg-[#15252C] hover:bg-[#E7EEF1] dark:hover:bg-[#1D313A] py-2 text-[11px] text-[#28404B] dark:text-[#C8D8DF] cursor-pointer min-h-[48px]"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>-90°</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyAndCommit((p) => ({
                        ...p,
                        rotation: (p.rotation + 90) % 360,
                      }))
                    }
                    aria-label="Rotate right 90 degrees"
                    className="flex flex-col items-center justify-center gap-1 rounded-lg border border-[#D4DFE3] dark:border-[#243842] bg-[#F6F9FA] dark:bg-[#15252C] hover:bg-[#E7EEF1] dark:hover:bg-[#1D313A] py-2 text-[11px] text-[#28404B] dark:text-[#C8D8DF] cursor-pointer min-h-[48px]"
                  >
                    <RotateCw className="w-4 h-4" />
                    <span>+90°</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyAndCommit((p) => ({ ...p, flipH: !p.flipH }))
                    }
                    aria-label="Flip horizontally"
                    className={`flex flex-col items-center justify-center gap-1 rounded-lg border py-2 text-[11px] cursor-pointer min-h-[48px] ${
                      editState.flipH
                        ? 'border-[#0E6B78] bg-[#E4F2F4] text-[#0B5762] dark:border-[#4ABAC8] dark:bg-[#14333B] dark:text-[#7CD0DB]'
                        : 'border-[#D4DFE3] dark:border-[#243842] bg-[#F6F9FA] dark:bg-[#15252C] hover:bg-[#E7EEF1] dark:hover:bg-[#1D313A] text-[#28404B] dark:text-[#C8D8DF]'
                    }`}
                  >
                    <FlipHorizontal2 className="w-4 h-4" />
                    <span>{isHi ? 'आड़ा' : 'Flip H'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyAndCommit((p) => ({ ...p, flipV: !p.flipV }))
                    }
                    aria-label="Flip vertically"
                    className={`flex flex-col items-center justify-center gap-1 rounded-lg border py-2 text-[11px] cursor-pointer min-h-[48px] ${
                      editState.flipV
                        ? 'border-[#0E6B78] bg-[#E4F2F4] text-[#0B5762] dark:border-[#4ABAC8] dark:bg-[#14333B] dark:text-[#7CD0DB]'
                        : 'border-[#D4DFE3] dark:border-[#243842] bg-[#F6F9FA] dark:bg-[#15252C] hover:bg-[#E7EEF1] dark:hover:bg-[#1D313A] text-[#28404B] dark:text-[#C8D8DF]'
                    }`}
                  >
                    <FlipVertical2 className="w-4 h-4" />
                    <span>{isHi ? 'खड़ा' : 'Flip V'}</span>
                  </button>
                </div>
              </div>

              <SliderControl
                label={isHi ? 'सीधा करें' : 'Straighten'}
                value={editState.straighten}
                min={-45}
                max={45}
                defaultValue={0}
                displayValue={`${editState.straighten}°`}
                onChange={(v) =>
                  setEditState((p) => ({ ...p, straighten: v }))
                }
                onCommit={(v) =>
                  applyAndCommit((p) => ({ ...p, straighten: v }))
                }
              />
            </div>
          )}

          {activeTab === 'export' && (
            <div className="space-y-4">
              {/* Format picker */}
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#28404B] dark:text-[#C8D8DF]">
                  {isHi ? 'फ़ाइल फ़ॉर्मैट' : 'Download format'}
                </p>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#ECF1F3] dark:bg-[#17272E] p-1">
                  <button
                    type="button"
                    onClick={() => setExportFormat('image/jpeg')}
                    className={`rounded-md py-2 text-xs font-medium transition-colors cursor-pointer min-h-[38px] ${
                      exportFormat === 'image/jpeg'
                        ? 'bg-white dark:bg-[#243943] text-[#0E6B78] dark:text-[#7CD0DB]'
                        : 'text-[#526A75] dark:text-[#92AAB4]'
                    }`}
                  >
                    JPG
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportFormat('image/png')}
                    className={`rounded-md py-2 text-xs font-medium transition-colors cursor-pointer min-h-[38px] ${
                      exportFormat === 'image/png'
                        ? 'bg-white dark:bg-[#243943] text-[#0E6B78] dark:text-[#7CD0DB]'
                        : 'text-[#526A75] dark:text-[#92AAB4]'
                    }`}
                  >
                    PNG
                  </button>
                </div>
              </div>

              {exportFormat === 'image/jpeg' && (
                <SliderControl
                  label={isHi ? 'JPG क्वालिटी' : 'JPG quality'}
                  value={jpegQuality}
                  min={50}
                  max={100}
                  defaultValue={92}
                  displayValue={`${jpegQuality}%`}
                  onChange={setJpegQuality}
                />
              )}

              <div className="flex items-center justify-between text-xs text-[#58707B] dark:text-[#8CA3AE] border-y border-[#E4ECEF] dark:border-[#1E313A] py-2.5">
                <span>{isHi ? 'आकार' : 'Output size'}</span>
                <span className="font-mono tabular-nums text-[#0F222B] dark:text-[#E6EEF2]">
                  {outputDimensions.width} × {outputDimensions.height} px
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleDownload()}
                disabled={isExporting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0E6B78] hover:bg-[#0B5762] dark:bg-[#1E818F] dark:hover:bg-[#2596A6] px-4 py-3 text-sm font-medium text-white transition-colors cursor-pointer min-h-[44px]"
              >
                <Download className="w-4 h-4" />
                <span>
                  {isExporting
                    ? isHi
                      ? 'तैयार हो रही है...'
                      : 'Preparing...'
                    : isHi
                    ? `${exportFormat === 'image/png' ? 'PNG' : 'JPG'} डाउनलोड करें`
                    : `Download ${exportFormat === 'image/png' ? 'PNG' : 'JPG'}`}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleSendEditedToChat()}
                disabled={isExporting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#CFDBE0] dark:border-[#243842] bg-[#F6F9FA] dark:bg-[#15252C] hover:bg-[#E7EEF1] dark:hover:bg-[#1C3039] px-4 py-2.5 text-xs font-medium text-[#28404B] dark:text-[#D1E0E6] transition-colors cursor-pointer min-h-[42px]"
              >
                <MessageSquare className="w-4 h-4 text-[#0E6B78] dark:text-[#6EC6D2]" />
                <span>
                  {isHi
                    ? 'MOANA चैट में इस फ़ोटो पर पूछें'
                    : 'Ask MOANA about this photo'}
                </span>
              </button>

              <div className="rounded-xl border border-[#E2EAEE] dark:border-[#1E313A] bg-[#F7FAFB] dark:bg-[#0F1B20] p-3 space-y-1">
                <p className="text-xs font-medium text-[#28404B] dark:text-[#C8D8DF]">
                  {isHi
                    ? 'AI इमेज एडिटिंग (वैकल्पिक)'
                    : 'AI photo editing (optional)'}
                </p>
                <p className="text-[11px] leading-relaxed text-[#5A717B] dark:text-[#86A0AC]">
                  {isHi
                    ? 'बैकग्राउंड बदलना या ऑब्जेक्ट हटाना जैसी AI एडिटिंग वैकल्पिक है और बाद में उपयुक्त इमेज मॉडल के साथ जोड़ी जा सकती है। ऊपर दिए गए सभी फ़ोटो टूल पूरी तरह मुफ़्त हैं।'
                    : 'Generative edits like background replacement or object removal are optional and can be enabled later with a compatible image model. All studio tools above work free in your browser.'}
                </p>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
