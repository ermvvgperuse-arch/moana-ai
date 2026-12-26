import type { Attachment } from '../types';

export const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_ATTACHMENTS = 6;

const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'json',
  'xml',
  'html',
  'css',
  'js',
  'ts',
  'tsx',
  'jsx',
  'py',
  'java',
  'c',
  'cpp',
  'sql',
  'yaml',
  'yml',
  'log',
]);

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getFileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function readAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
    reader.readAsText(file);
  });
}

export async function processFileToAttachment(
  file: File
): Promise<{ attachment?: Attachment; error?: string }> {
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      error: `"${file.name}" is larger than 10 MB. Please choose a smaller file.`,
    };
  }

  const ext = getFileExtension(file.name);

  if (ALLOWED_IMAGE_TYPES.has(file.type)) {
    try {
      const dataUrl = await readAsDataURL(file);
      const commaIdx = dataUrl.indexOf(',');
      const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
      return {
        attachment: {
          id: makeId(),
          name: file.name,
          mimeType: file.type,
          kind: 'image',
          size: file.size,
          data: base64,
          previewUrl: dataUrl,
        },
      };
    } catch {
      return { error: `Failed to read image "${file.name}".` };
    }
  }

  if (file.type === 'application/pdf' || ext === 'pdf') {
    try {
      const dataUrl = await readAsDataURL(file);
      const commaIdx = dataUrl.indexOf(',');
      const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
      return {
        attachment: {
          id: makeId(),
          name: file.name,
          mimeType: 'application/pdf',
          kind: 'pdf',
          size: file.size,
          data: base64,
        },
      };
    } catch {
      return { error: `Failed to read PDF "${file.name}".` };
    }
  }

  if (
    file.type ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === 'docx'
  ) {
    try {
      const mammoth = (await import('mammoth')).default;
      const buffer = await file.arrayBuffer();
      const result = await mammoth.extractRawText({ arrayBuffer: buffer });
      const text = (result.value || '').trim().slice(0, 120000);
      return {
        attachment: {
          id: makeId(),
          name: file.name,
          mimeType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          kind: 'docx',
          size: file.size,
          textContent: text,
        },
      };
    } catch {
      return {
        error: `Failed to read DOCX "${file.name}". Please ensure it is a valid Word (.docx) document.`,
      };
    }
  }

  if (file.type.startsWith('text/') || TEXT_EXTENSIONS.has(ext)) {
    try {
      const text = await readAsText(file);
      if (text.length > 120000) {
        return {
          attachment: {
            id: makeId(),
            name: file.name,
            mimeType: file.type || 'text/plain',
            kind: 'text',
            size: file.size,
            textContent: text.slice(0, 120000),
          },
        };
      }
      return {
        attachment: {
          id: makeId(),
          name: file.name,
          mimeType: file.type || 'text/plain',
          kind: 'text',
          size: file.size,
          textContent: text,
        },
      };
    } catch {
      return { error: `Failed to read document "${file.name}".` };
    }
  }

  return {
    error: `Unsupported file "${file.name}". Please upload PNG, JPEG, WebP, GIF, PDF, DOCX, or text documents (.txt, .md, .csv, .json, code files).`,
  };
}
