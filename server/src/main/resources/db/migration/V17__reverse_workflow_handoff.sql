ALTER TABLE requests ADD COLUMN handoff_generated BOOLEAN NOT NULL DEFAULT false;

UPDATE requests r SET handoff_generated = true
FROM workflow_handoffs h WHERE h.target_request_id = r.id;

CREATE OR REPLACE FUNCTION enqueue_workflow_handoff() RETURNS TRIGGER AS $$
BEGIN
    IF NOT NEW.handoff_generated THEN
        INSERT INTO workflow_handoffs (source_request_id, source_revision_id)
        SELECT NEW.id, NEW.current_revision_id
        FROM workflow_versions v
        WHERE v.id = NEW.workflow_version_id AND v.handoff_target_version_id IS NOT NULL
        ON CONFLICT (source_request_id) DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
