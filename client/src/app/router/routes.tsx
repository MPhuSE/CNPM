import { ProtectedRoute } from './ProtectedRoute';
import { useAuth } from '../providers/AuthProvider';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { MainLayout } from '../layout/MainLayout';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import { MyRequestsPage } from '@/features/my-requests/pages/MyRequestsPage';
import { CreateRequestPage } from '@/features/my-requests/pages/CreateRequestPage';
import { RequestDetailPage } from '@/features/my-requests/pages/RequestDetailPage';
import { FollowedRequestsPage } from '@/features/my-requests/pages/FollowedRequestsPage';
import { TaskInboxPage } from '@/features/task-inbox/pages/TaskInboxPage';
import { TaskDetailPage } from '@/features/task-inbox/pages/TaskDetailPage';
import { CoordinationPage } from '@/features/coordination/pages/CoordinationPage';
import { WorkflowListPage } from '@/features/workflow-builder/pages/WorkflowListPage';
import { WorkflowEditorPage } from '@/features/workflow-builder/pages/WorkflowEditorPage';
import { ExecutionDesignerPage, StageBoardPage } from '@/features/workflow-builder/pages/ExecutionDesignerPage';
import { CreateWorkflowTaskPage, WorkflowBoardPage } from '@/features/workflow-builder/pages/WorkflowBoardPage';
import { HandoffHistoryPage } from '@/features/workflow-builder/pages/HandoffPanel';
import { ApprovalDelegationsPage } from '@/features/workflow-builder/pages/ApprovalDelegationsPage';
import { WebhooksPage } from '@/features/workflow-builder/pages/WebhooksPage';
import { OrganizationPage } from '@/features/organization/pages/OrganizationPage';
import { AuditLogsPage } from '@/features/audit/pages/AuditLogsPage';
import { DashboardPage } from '@/features/dashboard/pages/DashboardPage';
import { NotificationsPage } from '@/features/notifications/pages/NotificationsPage';
import { ForbiddenPage } from '@/shared/pages/ForbiddenPage';

function HomeRedirect() {
  const { hasRole } = useAuth();

  if (hasRole('ROLE_EMPLOYEE')) return <Navigate to="/my-requests" replace />;
  if (hasRole('ROLE_APPROVER')) return <Navigate to="/inbox" replace />;
  if (hasRole('ROLE_ADMIN')) return <Navigate to="/dashboard" replace />;
  return <Navigate to="/notifications" replace />;
}

export const router = createBrowserRouter([
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    path: '/403',
    element: <ForbiddenPage />,
  },
  {
    path: '/',
    element: <MainLayout />,
    children: [
      { index: true, element: <HomeRedirect /> },
      {
        element: <ProtectedRoute allowedRoles={['ROLE_EMPLOYEE']} />,
        children: [
          { path: 'my-requests', element: <MyRequestsPage /> },
          { path: 'my-requests/new', element: <CreateRequestPage /> },
        ],
      },
      {
        element: <ProtectedRoute allowedRoles={['ROLE_ADMIN', 'ROLE_APPROVER']} />,
        children: [{ path: 'request-register', element: <MyRequestsPage key="visible" visible /> }],
      },
      {
        element: <ProtectedRoute allowedRoles={['ROLE_APPROVER']} />,
        children: [
          { path: 'inbox', element: <TaskInboxPage /> },
          { path: 'inbox/:id', element: <TaskDetailPage /> },
        ],
      },
      {
        element: <ProtectedRoute allowedRoles={['ROLE_ADMIN']} />,
        children: [
          { path: 'dashboard', element: <DashboardPage /> },
          { path: 'coordination', element: <CoordinationPage /> },
          { path: 'workflows', element: <WorkflowListPage /> },
          { path: 'workflows/:id', element: <WorkflowEditorPage /> },
          { path: 'workflow-board/new', element: <CreateWorkflowTaskPage /> },
          { path: 'bpm/handoffs', element: <HandoffHistoryPage /> },
          { path: 'bpm/delegations', element: <ApprovalDelegationsPage /> },
          { path: 'bpm/webhooks', element: <WebhooksPage /> },
          { path: 'organization', element: <OrganizationPage /> },
          { path: 'audit', element: <AuditLogsPage /> },
        ],
      },
      // Common
      { path: 'workflow-tasks/:id', element: <TaskDetailPage /> },
      { path: 'bpm', element: <ExecutionDesignerPage /> },
      { path: 'bpm/:id', element: <ExecutionDesignerPage /> },
      { path: 'workflow-board', element: <WorkflowBoardPage /> },
      { path: 'workflow-board/:id', element: <WorkflowBoardPage /> },
      { path: 'workflow-designer', element: <ExecutionDesignerPage /> },
      { path: 'workflow-designer/:id', element: <ExecutionDesignerPage /> },
      { path: 'workflow-stages/:id', element: <StageBoardPage /> },
      { path: 'my-requests/following', element: <FollowedRequestsPage /> },
      { path: 'my-requests/:id', element: <RequestDetailPage /> },
      {
        path: 'notifications',
        element: <NotificationsPage />,
      },
    ],
  },
  {
    path: '*',
    element: <Navigate to="/" replace />,
  },
]);
