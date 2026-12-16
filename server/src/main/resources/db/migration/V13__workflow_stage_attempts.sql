ALTER TABLE workflow_activations DROP CONSTRAINT workflow_activations_revision_id_step_key_key;
ALTER TABLE workflow_activations ADD COLUMN attempt_no INTEGER NOT NULL DEFAULT 1 CHECK (attempt_no > 0);
ALTER TABLE workflow_activations ADD CONSTRAINT uq_workflow_stage_attempt UNIQUE (revision_id, step_key, attempt_no);
ALTER TABLE workflow_activations DROP CONSTRAINT workflow_activations_status_check;
ALTER TABLE workflow_activations ADD CONSTRAINT workflow_activations_status_check
    CHECK (status IN ('ACTIVE', 'DONE', 'CANCELLED', 'RETURNED'));
CREATE UNIQUE INDEX uq_workflow_active_stage ON workflow_activations (revision_id, step_key) WHERE status = 'ACTIVE';
