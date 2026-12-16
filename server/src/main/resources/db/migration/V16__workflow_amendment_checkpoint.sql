ALTER TABLE workflow_activations DROP CONSTRAINT workflow_activations_child_request_id_key;
CREATE UNIQUE INDEX uq_active_child_workflow ON workflow_activations (child_request_id)
    WHERE child_request_id IS NOT NULL AND status = 'ACTIVE';

CREATE TABLE workflow_amendment_checkpoints (
    revision_id BIGINT PRIMARY KEY REFERENCES request_revisions(id),
    returning_task_id BIGINT NOT NULL REFERENCES tasks(id)
);
CREATE TABLE workflow_amendment_activations (
    revision_id BIGINT NOT NULL REFERENCES workflow_amendment_checkpoints(revision_id),
    activation_id BIGINT NOT NULL REFERENCES workflow_activations(id),
    PRIMARY KEY (revision_id, activation_id)
);
CREATE TABLE workflow_amendment_tasks (
    revision_id BIGINT NOT NULL REFERENCES workflow_amendment_checkpoints(revision_id),
    task_id BIGINT NOT NULL REFERENCES tasks(id),
    PRIMARY KEY (revision_id, task_id)
);
CREATE TABLE workflow_inherited_decisions (
    revision_id BIGINT NOT NULL REFERENCES request_revisions(id),
    source_task_id BIGINT NOT NULL REFERENCES tasks(id),
    PRIMARY KEY (revision_id, source_task_id)
);
