import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import { Card } from '@/shared/ui/Card';
import { Button } from '@/shared/ui/Button';
import { Badge } from '@/shared/ui/Badge';
import { Alert } from '@/shared/ui/Alert';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { Copy, FolderGit2, Plus, Search } from 'lucide-react';

interface WorkflowItem {
  id: string;
  code: string;
  name: string;
  category?: string;
  latestVersionNo?: number | string;
  status?: string;
  versions?: Array<{
    id: string;
    versionNo: number | string;
    status: string;
  }>;
}

export const WorkflowListPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [searchText, setSearchText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [creatingCode, setCreatingCode] = useState('');
  const [creatingName, setCreatingName] = useState('');
  const [creatingCategory, setCreatingCategory] = useState('General');
  const [showCreateForm, setShowCreateForm] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['workflows-list'],
    queryFn: () => apiClient<any>(ENDPOINTS.WORKFLOWS),
  });

  const workflows: WorkflowItem[] = useMemo(() => {
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.items)) return data.items;
    if (Array.isArray(data?.data)) return data.data;
    return [];
  }, [data]);

  const filteredWorkflows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return workflows;
    return workflows.filter(
      (wf) =>
        String(wf.name || '').toLowerCase().includes(q) ||
        String(wf.code || '').toLowerCase().includes(q) ||
        String(wf.category || '').toLowerCase().includes(q)
    );
  }, [workflows, searchText]);

  const createWorkflowMutation = useMutation({
    mutationFn: async () => {
      const created = await apiClient<{ id: string }>(ENDPOINTS.WORKFLOWS, {
        method: 'POST',
        body: JSON.stringify({ code: creatingCode.trim(), name: creatingName.trim() }),
      });
      await apiClient(`${ENDPOINTS.WORKFLOWS}/${created.id}/versions`, { method: 'POST', body: '{}' });
      return created;
    },
    onSuccess: (created: any) => {
      setError(null);
      setNotice('Đã tạo quy trình mới với bản nháp (DRAFT).');
      setCreatingCode('');
      setCreatingName('');
      setShowCreateForm(false);
      queryClient.invalidateQueries({ queryKey: ['workflows-list'] });
      if (created?.id) {
        navigate(`/workflows/${created.id}`);
      }
    },
    onError: (err: any) => {
      setNotice(null);
      setError(err?.message || 'Không thể tạo quy trình mới.');
    },
  });

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (createWorkflowMutation.isPending) return;
    if (!creatingCode.trim() || !creatingName.trim()) {
      setError('Vui lòng nhập đầy đủ mã và tên quy trình.');
      return;
    }
    setError(null);
    createWorkflowMutation.mutate();
  };

  if (isLoading) {
    return <LoadingSpinner label="Đang tải danh sách quy trình..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Workflow Builder</h1>
          <p className="text-xs text-gray-500">
            Quản lý phiên bản quy trình (DRAFT / PUBLISHED / ARCHIVE)
          </p>
        </div>

        <Button
          type="button"
          onClick={() => setShowCreateForm((prev) => !prev)}
        >
          <Plus className="w-4 h-4 mr-1.5" />
          Tạo quy trình
        </Button>
      </div>

      {error && <Alert variant="error">{error}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}

      {showCreateForm && (
        <Card title="Tạo quy trình mới">
          <form onSubmit={handleCreateSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Mã quy trình (code)
              </label>
              <input
                type="text"
                value={creatingCode}
                onChange={(e) => setCreatingCode(e.target.value)}
                placeholder="VD: WF_LEAVE_APPROVAL"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Tên quy trình
              </label>
              <input
                type="text"
                value={creatingName}
                onChange={(e) => setCreatingName(e.target.value)}
                placeholder="VD: Quy trình duyệt nghỉ phép"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Danh mục
              </label>
              <input
                type="text"
                value={creatingCategory}
                onChange={(e) => setCreatingCategory(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex items-end gap-2">
              <Button type="submit" isLoading={createWorkflowMutation.isPending}>
                Tạo
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setShowCreateForm(false)}
              >
                Hủy
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card title="Danh sách quy trình">
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Tìm theo tên, mã hoặc danh mục..."
              className="w-full rounded-lg border border-gray-300 pl-9 pr-3 py-2 text-sm"
            />
          </div>

          {filteredWorkflows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-gray-300 p-6 text-center text-xs text-gray-500">
              Không có quy trình nào phù hợp.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredWorkflows.map((wf) => {
                const latestVer =
                  Array.isArray(wf.versions) && wf.versions.length > 0
                    ? wf.versions[wf.versions.length - 1]
                    : null;
                const statusLabel = latestVer?.status || wf.status || 'DRAFT';
                const badgeColor =
                  statusLabel === 'PUBLISHED'
                    ? 'emerald'
                    : statusLabel === 'DRAFT'
                      ? 'amber'
                      : 'gray';

                return (
                  <div
                    key={wf.id}
                    onClick={() => navigate(`/workflows/${wf.id}`)}
                    className="p-4 rounded-xl border border-gray-200 hover:bg-gray-50 flex items-center justify-between cursor-pointer transition"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <FolderGit2 className="w-4 h-4 text-gray-500" />
                        <span className="font-semibold text-gray-900">{wf.name}</span>
                        <Badge color={badgeColor}>{statusLabel}</Badge>
                      </div>
                      <div className="text-xs text-gray-500 font-mono">
                        Mã: {wf.code} • Danh mục: {wf.category || 'General'}
                        {(latestVer?.versionNo || wf.latestVersionNo)
                          ? ` • v${latestVer?.versionNo ?? wf.latestVersionNo}`
                          : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/workflows/${wf.id}`);
                        }}
                      >
                        <Copy className="w-3.5 h-3.5 mr-1" />
                        Mở Editor
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
};