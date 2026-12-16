import { useMutation } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/client';
import { Alert } from './Alert';
import { Button } from './Button';

export function ExportButtons({ endpoint, fileName }: { endpoint: string; fileName: string }) {
  const download = useMutation({
    mutationFn: async (format: 'CSV' | 'XLSX') => {
      const join = endpoint.includes('?') ? '&' : '?';
      const blob = await apiClient<Blob>(`${endpoint}${join}format=${format}`, { responseType: 'blob', timeoutMs: 60000 });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${fileName}.${format.toLowerCase()}`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });
  return <div className="flex flex-wrap items-center gap-2">
    <Button type="button" size="sm" variant="outline" disabled={download.isPending}
      onClick={() => download.mutate('CSV')}>Xuất CSV</Button>
    <Button type="button" size="sm" variant="outline" disabled={download.isPending}
      onClick={() => download.mutate('XLSX')}>Xuất Excel</Button>
    {download.error && <Alert variant="error">{download.error.message}</Alert>}
  </div>;
}
