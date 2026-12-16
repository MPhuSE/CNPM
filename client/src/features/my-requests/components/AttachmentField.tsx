import { useState } from 'react';
import { apiClient } from '@/shared/api/client';
import { Button } from '@/shared/ui/Button';

export interface AttachmentReference { id: string; name: string }
export interface AttachmentContext { requestId: string; revisionId?: string | null }

export function AttachmentField({ fieldKey, label, value, context, onChange }: {
  fieldKey: string;
  label: string;
  value: unknown;
  context?: AttachmentContext;
  onChange?: (files: AttachmentReference[]) => void;
}) {
  const attachments: AttachmentReference[] = Array.isArray(value) ? value : [];
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const path = context && `/api/v1/requests/${context.requestId}/attachments`;

  async function upload(files: File[]) {
    if (!path || !onChange || !files.length) return;
    setError('');
    if (files.length + attachments.length > 5 || files.some((file) => file.size < 1 || file.size > 10 * 1024 * 1024)) {
      setError('Mỗi trường chứa tối đa 5 tệp, mỗi tệp tối đa 10 MB.');
      return;
    }
    setUploading(true);
    const uploaded = [...attachments];
    try {
      for (const file of files) {
        const body = new FormData();
        body.set('field', fieldKey);
        body.set('file', file);
        uploaded.push(await apiClient<AttachmentReference>(path, { method: 'POST', body, timeoutMs: 35000 }));
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Không tải lên được tệp.');
    } finally {
      onChange(uploaded);
      setUploading(false);
    }
  }

  async function download(file: AttachmentReference) {
    if (!path) return;
    setError('');
    try {
      const query = context?.revisionId ? `?revisionId=${encodeURIComponent(context.revisionId)}` : '';
      const blob = await apiClient<Blob>(`${path}/${file.id}${query}`, { responseType: 'blob', timeoutMs: 35000 });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Không tải xuống được tệp.');
    }
  }

  return <fieldset className="space-y-2">
    <legend className="text-sm font-medium">{label}</legend>
    {attachments.length > 0 && <ul className="space-y-1">
      {attachments.map((file) => <li key={file.id} className="flex items-center gap-2 text-sm">
        {path ? <button type="button" className="text-indigo-600 underline break-all"
          onClick={() => void download(file)}>{file.name}</button> : file.name}
        {onChange && <Button type="button" size="sm" variant="ghost" disabled={uploading}
          onClick={() => onChange(attachments.filter((item) => item.id !== file.id))}>Gỡ tệp</Button>}
      </li>)}
    </ul>}
    {onChange && path && <input aria-label={`Tải lên ${label}`} type="file" multiple
      accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" disabled={uploading || attachments.length >= 5}
      onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = '';
        void upload(files);
      }} />}
    {!path && <p className="text-xs text-gray-600">Lưu nháp để tải tệp lên.</p>}
    {uploading && <p role="status" className="text-xs">Đang tải tệp lên…</p>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
  </fieldset>;
}
