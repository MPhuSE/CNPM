export type WorkflowVersionStatus =
  | 'draft'
  | 'published'
  | 'archive'
  | 'DRAFT'
  | 'PUBLISHED'
  | 'ARCHIVE';

export interface WorkflowVersionForm {
  name: string;
  category: string;
  changeNote?: string;
  formSchemaJson: string;
  affectsApproval: boolean;
  status: WorkflowVersionStatus;
  nonmaterialEnabled: boolean;
}

export interface WorkflowVersionRecord extends WorkflowVersionForm {
  id: string;
  versionNo?: number | string;
  versionCode?: string;
  updatedAt: string;
}

export interface WorkflowSummary {
  id: string;
  code: string;
  name: string;
  description?: string;
  activeVersionNo?: number | string | null;
  isActive: boolean;
}