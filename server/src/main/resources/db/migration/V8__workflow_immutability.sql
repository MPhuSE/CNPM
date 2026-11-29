CREATE OR REPLACE FUNCTION trg_guard_published_version()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status = 'DRAFT' THEN
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' AND OLD.status = 'PUBLISHED' AND NEW.status = 'ARCHIVED'
        AND (to_jsonb(NEW) - ARRAY['status', 'updated_at', 'lock_version'])
            = (to_jsonb(OLD) - ARRAY['status', 'updated_at', 'lock_version']) THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Published and archived workflow versions are immutable' USING ERRCODE = '23514';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER trg_workflow_versions_guard ON workflow_versions;
CREATE TRIGGER trg_workflow_versions_guard
    BEFORE UPDATE OR DELETE ON workflow_versions
    FOR EACH ROW EXECUTE FUNCTION trg_guard_published_version();

CREATE FUNCTION trg_guard_workflow_config()
RETURNS TRIGGER AS $$
DECLARE
    version_ids BIGINT[];
BEGIN
    IF TG_OP = 'INSERT' THEN
        version_ids := ARRAY[NEW.workflow_version_id];
    ELSIF TG_OP = 'DELETE' THEN
        version_ids := ARRAY[OLD.workflow_version_id];
    ELSE
        version_ids := ARRAY[OLD.workflow_version_id, NEW.workflow_version_id];
    END IF;

    IF EXISTS (
        SELECT 1 FROM (
            SELECT status FROM workflow_versions WHERE id = ANY(version_ids) ORDER BY id FOR SHARE
        ) locked_versions WHERE status <> 'DRAFT'
    ) THEN
        RAISE EXCEPTION 'Workflow steps and transitions can only change in drafts' USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_workflow_steps_guard BEFORE INSERT OR UPDATE OR DELETE ON workflow_steps
    FOR EACH ROW EXECUTE FUNCTION trg_guard_workflow_config();
CREATE TRIGGER trg_workflow_transitions_guard BEFORE INSERT OR UPDATE OR DELETE ON workflow_transitions
    FOR EACH ROW EXECUTE FUNCTION trg_guard_workflow_config();

-- The demo migration imports explicit IDs without advancing the identity sequences.
SELECT setval(pg_get_serial_sequence('workflow_definitions', 'id'), max(id)) FROM workflow_definitions HAVING count(*) > 0;
SELECT setval(pg_get_serial_sequence('workflow_versions', 'id'), max(id)) FROM workflow_versions HAVING count(*) > 0;
SELECT setval(pg_get_serial_sequence('workflow_steps', 'id'), max(id)) FROM workflow_steps HAVING count(*) > 0;
SELECT setval(pg_get_serial_sequence('workflow_transitions', 'id'), max(id)) FROM workflow_transitions HAVING count(*) > 0;
