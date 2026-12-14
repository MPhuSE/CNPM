ALTER TABLE workflow_versions
    ADD COLUMN model_version INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN graph JSONB,
    ADD CONSTRAINT ck_workflow_model CHECK ((model_version = 1 AND graph IS NULL)
        OR (model_version = 2 AND jsonb_typeof(graph) = 'object' AND graph IS NOT NULL));

CREATE TABLE workflow_activations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id BIGINT NOT NULL,
    revision_id BIGINT NOT NULL,
    step_key VARCHAR(100) NOT NULL,
    status VARCHAR(20) NOT NULL CHECK (status IN ('ACTIVE', 'DONE', 'CANCELLED')),
    input JSONB NOT NULL DEFAULT '{}'::jsonb,
    output JSONB,
    due_at TIMESTAMPTZ,
    child_request_id BIGINT UNIQUE REFERENCES requests(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    UNIQUE (revision_id, step_key),
    UNIQUE (id, request_id, revision_id),
    FOREIGN KEY (revision_id, request_id) REFERENCES request_revisions(id, request_id)
);

CREATE TABLE workflow_join_arrivals (
    revision_id BIGINT NOT NULL REFERENCES request_revisions(id),
    join_key VARCHAR(100) NOT NULL,
    predecessor_key VARCHAR(100) NOT NULL,
    PRIMARY KEY (revision_id, join_key, predecessor_key)
);

ALTER TABLE tasks ADD COLUMN activation_id BIGINT, ADD COLUMN approval_slot INTEGER;
ALTER TABLE tasks ADD CONSTRAINT fk_tasks_execution
    FOREIGN KEY (activation_id, request_id, revision_id)
    REFERENCES workflow_activations(id, request_id, revision_id);
ALTER TABLE tasks ADD CONSTRAINT ck_tasks_approval_slot CHECK (
    (activation_id IS NULL AND approval_slot IS NULL)
    OR (activation_id IS NOT NULL AND approval_slot IS NOT NULL AND approval_slot >= 0));
ALTER TABLE tasks ADD CONSTRAINT uq_tasks_activation_slot UNIQUE (activation_id, approval_slot);

DROP INDEX uq_one_pending_task_per_request;
CREATE UNIQUE INDEX uq_one_pending_task_per_request ON tasks (request_id)
    WHERE status = 'PENDING' AND activation_id IS NULL;
CREATE INDEX ix_workflow_waiting ON workflow_activations (due_at, id)
    WHERE status = 'ACTIVE' AND due_at IS NOT NULL;
CREATE INDEX ix_workflow_active_request ON workflow_activations (request_id, revision_id)
    WHERE status = 'ACTIVE';

CREATE TABLE workflow_work_items (
    activation_id BIGINT NOT NULL REFERENCES workflow_activations(id),
    item_no INTEGER NOT NULL,
    label VARCHAR(200) NOT NULL,
    completed_at TIMESTAMPTZ,
    completed_by BIGINT REFERENCES users(id),
    PRIMARY KEY (activation_id, item_no)
);

DROP INDEX uq_one_open_incident_per_request;
CREATE UNIQUE INDEX uq_open_routing_incident ON workflow_incidents (request_id, incident_type)
    WHERE status = 'OPEN' AND incident_type <> 'ASSIGNMENT_REQUIRED';
CREATE UNIQUE INDEX uq_open_assignment_incident ON workflow_incidents (request_id, task_id)
    WHERE status = 'OPEN' AND incident_type = 'ASSIGNMENT_REQUIRED';

CREATE TABLE workflow_permissions (
    workflow_id BIGINT NOT NULL REFERENCES workflow_definitions(id),
    user_id BIGINT NOT NULL REFERENCES users(id),
    step_key VARCHAR(100) NOT NULL DEFAULT '',
    PRIMARY KEY (workflow_id, user_id, step_key)
);
CREATE TABLE request_followers (
    request_id BIGINT NOT NULL REFERENCES requests(id),
    user_id BIGINT NOT NULL REFERENCES users(id),
    PRIMARY KEY (request_id, user_id)
);
CREATE INDEX ix_request_followers_user ON request_followers(user_id, request_id);
CREATE TABLE request_comments (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id BIGINT NOT NULL REFERENCES requests(id),
    author_id BIGINT NOT NULL REFERENCES users(id),
    body TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX ix_request_comments_request ON request_comments (request_id, id);
