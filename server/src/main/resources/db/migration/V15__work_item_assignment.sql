ALTER TABLE workflow_work_items ADD COLUMN assignee_id BIGINT REFERENCES users(id);
CREATE INDEX ix_workflow_work_item_assignee ON workflow_work_items (assignee_id, activation_id)
    WHERE assignee_id IS NOT NULL;
