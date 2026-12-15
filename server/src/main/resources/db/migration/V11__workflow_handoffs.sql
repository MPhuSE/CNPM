ALTER TABLE workflow_definitions
    ADD COLUMN kind VARCHAR(12) NOT NULL DEFAULT 'REQUEST'
        CHECK (kind IN ('REQUEST', 'WORKFLOW'));

ALTER TABLE workflow_versions
    ADD COLUMN handoff_target_version_id BIGINT REFERENCES workflow_versions(id),
    ADD COLUMN handoff_field_mapping JSONB,
    ADD CONSTRAINT ck_workflow_handoff_config CHECK (
        (handoff_target_version_id IS NULL AND handoff_field_mapping IS NULL)
        OR (handoff_target_version_id IS NOT NULL AND handoff_field_mapping IS NOT NULL
            AND jsonb_typeof(handoff_field_mapping) = 'object')
    );

CREATE TABLE workflow_handoffs (
    source_request_id BIGINT PRIMARY KEY REFERENCES requests(id),
    source_revision_id BIGINT NOT NULL REFERENCES request_revisions(id),
    target_request_id BIGINT UNIQUE REFERENCES requests(id),
    status VARCHAR(12) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DONE', 'FAILED')),
    error_code VARCHAR(60),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK ((status = 'DONE') = (target_request_id IS NOT NULL)),
    CHECK ((status = 'FAILED') = (error_code IS NOT NULL))
);

CREATE INDEX ix_workflow_handoffs_pending ON workflow_handoffs (created_at, source_request_id)
    WHERE status = 'PENDING';

CREATE FUNCTION enqueue_workflow_handoff() RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO workflow_handoffs (source_request_id, source_revision_id)
    SELECT NEW.id, NEW.current_revision_id
    FROM workflow_versions v
    WHERE v.id = NEW.workflow_version_id AND v.handoff_target_version_id IS NOT NULL
    ON CONFLICT (source_request_id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_enqueue_workflow_handoff
    AFTER UPDATE OF status ON requests
    FOR EACH ROW WHEN (NEW.status = 'APPROVED' AND OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION enqueue_workflow_handoff();
