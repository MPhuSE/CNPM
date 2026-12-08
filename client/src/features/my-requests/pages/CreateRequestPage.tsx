import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiClient, isNetworkApiError } from '@/shared/api/client';
import { ENDPOINTS } from '@/shared/api/endpoints';
import { queryKeys, normalizePrincipalKey } from '@/shared/api/queryKeys';
import { useAuth } from '@/app/providers/AuthProvider';
import { requestApi } from '../api/requestApi';
import { Card } from '@/shared/ui/Card';
import { Input } from '@/shared/ui/Input';
import { Select } from '@/shared/ui/Select';
import { Button } from '@/shared/ui/Button';
import { Alert } from '@/shared/ui/Alert';
import { LoadingSpinner } from '@/shared/ui/LoadingSpinner';
import { RefreshCw } from 'lucide-react';

export const CreateRequestPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const principalId = user?.id ?? null;

  const [selectedWorkflowVersionId, setSelectedWorkflowVersionId] = useState('');
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isNetworkFailure, setIsNetworkFailure] = useState(false);

  const {
    data: workflows,
    isLoading,
    isError: isWorkflowsError,
    error: workflowsError,
    refetch: refetchWorkflows,
  } = useQuery({
    queryKey: ['workflows-available', normalizePrincipalKey(principalId)],
    queryFn: () => apiClient<any[]>(ENDPOINTS.WORKFLOWS_AVAILABLE),
    enabled: !!principalId,
  });

  const createDraftMutation = useMutation({
    mutationFn: requestApi.createDraft,
    onSuccess: async (res) => {
      setError(null);
      setIsNetworkFailure(false);
      await queryClient.invalidateQueries({ queryKey: queryKeys.requests.all(principalId) });
      navigate(`/my-requests/${res.id}`);
    },
    onError: (err: any) => {
      setIsNetworkFailure(isNetworkApiError(err));
      setError(err?.message || 'Không thể tạo hồ sơ nháp');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsNetworkFailure(false);
    if (!selectedWorkflowVersionId || !title.trim()) {
      setError('Vui lòng chọn loại quy trình và nhập tiêu đề hồ sơ');
      return;
    }
    createDraftMutation.mutate({
      workflowVersionId: selectedWorkflowVersionId,
      title: title.trim(),
    });
  };

  if (isLoading) {
    return <LoadingSpinner label="Đang tải danh sách quy trình khả dụng..." />;
  }

  const workflowOptions = [
    { label: '-- Chọn quy trình --', value: '' },
    ...(workflows || []).map((w: any) => ({
      label: `${w.name} (v${w.activeVersionNo || 1})`,
      value: w.activeVersionId || w.id,
    })),
  ];

  return (
    <div className="max-w-2xl mx-auto space-y-4 sm:space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Tạo hồ sơ mới</h1>
        <p className="text-xs sm:text-sm text-gray-500 mt-1">
          Khởi tạo bản nháp hồ sơ theo quy trình đã xuất bản (PUBLISHED)
        </p>
      </div>

      {isWorkflowsError && (
        <Alert variant="error" title="Không thể tải danh sách quy trình">
          <div className="space-y-2">
            <p>{(workflowsError as any)?.message || 'Không thể tải danh sách quy trình khả dụng.'}</p>
            <Button type="button" size="sm" variant="outline" onClick={() => refetchWorkflows()}>
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
              Thử tải lại
            </Button>
          </div>
        </Alert>
      )}

      <Card>
        {error && (
          <Alert variant="error" className="mb-4" title={isNetworkFailure ? 'Lỗi kết nối mạng' : undefined}>
            <div className="space-y-2">
              <p>{error}</p>
              {isNetworkFailure && (
                <p className="text-xs">
                  Loại quy trình và tiêu đề bạn đã nhập vẫn được giữ nguyên. Hãy bấm &quot;Tạo bản nháp&quot; để thử lại khi có mạng.
                </p>
              )}
            </div>
          </Alert>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <Select
            id="create-request-workflow"
            label="Loại quy trình"
            required
            options={workflowOptions}
            value={selectedWorkflowVersionId}
            onChange={(e) => {
              setSelectedWorkflowVersionId(e.target.value);
              setError(null);
            }}
          />

          <Input
            id="create-request-title"
            label="Tiêu đề hồ sơ"
            required
            maxLength={250}
            placeholder="VD: Mua sắm màn hình Dell 27 inch cho bộ phận Dev"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setError(null);
            }}
          />

          <div className="pt-4 flex flex-wrap justify-end gap-3 border-t border-gray-100">
            <Button type="button" variant="outline" onClick={() => navigate('/my-requests')}>
              Hủy
            </Button>
            <Button type="submit" isLoading={createDraftMutation.isPending}>
              Tạo bản nháp
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
};
