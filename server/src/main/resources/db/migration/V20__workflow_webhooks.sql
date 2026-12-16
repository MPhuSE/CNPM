CREATE TABLE workflow_webhooks (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    endpoint VARCHAR(2048) NOT NULL,
    signing_secret VARCHAR(100) NOT NULL,
    event_types TEXT[] NOT NULL,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE workflow_webhook_deliveries (
    webhook_id BIGINT NOT NULL REFERENCES workflow_webhooks(id),
    event_id UUID NOT NULL REFERENCES request_events(event_key),
    payload JSONB NOT NULL,
    status VARCHAR(12) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENT', 'FAILED', 'CANCELLED')),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    attempts INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (webhook_id, event_id)
);
CREATE INDEX ix_workflow_webhook_ready ON workflow_webhook_deliveries (next_attempt_at)
    WHERE status = 'PENDING';

CREATE TABLE workflow_webhook_attempts (
    webhook_id BIGINT NOT NULL,
    event_id UUID NOT NULL,
    attempt_no INTEGER NOT NULL,
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    result VARCHAR(40) NOT NULL,
    FOREIGN KEY (webhook_id, event_id) REFERENCES workflow_webhook_deliveries(webhook_id, event_id),
    PRIMARY KEY (webhook_id, event_id, attempt_no)
);

CREATE FUNCTION enqueue_workflow_webhook() RETURNS TRIGGER AS $$
DECLARE
    webhook_event TEXT;
BEGIN
    SELECT CASE
        WHEN d.kind = 'REQUEST' AND NEW.event_type = 'APPROVE' THEN 'REQUEST_APPROVAL_RECORDED'
        WHEN d.kind = 'WORKFLOW' AND NEW.event_type = 'WORKFLOW_COMPLETED' THEN 'WORKFLOW_COMPLETED'
        WHEN d.kind = 'WORKFLOW' AND NEW.event_type = 'STEP_COMPLETED'
             AND v.graph -> 'nodes' -> (NEW.details ->> 'stepKey') ->> 'kind' = 'WORK' THEN 'STAGE_COMPLETED'
        END INTO webhook_event
    FROM requests r JOIN workflow_versions v ON v.id = r.workflow_version_id
    JOIN workflow_definitions d ON d.id = v.workflow_definition_id WHERE r.id = NEW.request_id;

    IF webhook_event IS NOT NULL THEN
        INSERT INTO workflow_webhook_deliveries (webhook_id, event_id, payload)
        SELECT w.id, NEW.event_key, jsonb_build_object(
            'version', 1, 'eventId', NEW.event_key::text, 'type', webhook_event,
            'requestId', NEW.request_id::text, 'revisionId', NEW.revision_id::text, 'occurredAt', NEW.created_at,
            'taskId', NEW.task_id::text, 'stepKey', NEW.details ->> 'stepKey')
        FROM workflow_webhooks w WHERE w.active AND webhook_event = ANY(w.event_types)
        ON CONFLICT DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_enqueue_workflow_webhook AFTER INSERT ON request_events
FOR EACH ROW WHEN (NEW.event_type IN ('APPROVE', 'STEP_COMPLETED', 'WORKFLOW_COMPLETED'))
EXECUTE FUNCTION enqueue_workflow_webhook();
