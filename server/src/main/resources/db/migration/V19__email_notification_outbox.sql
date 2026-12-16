CREATE TABLE email_notification_outbox (
    notification_id BIGINT PRIMARY KEY REFERENCES notifications(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    attempts INTEGER NOT NULL DEFAULT 0,
    status VARCHAR(12) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENT', 'FAILED')),
    last_error VARCHAR(60)
);
CREATE INDEX ix_email_notification_schedule ON email_notification_outbox (next_attempt_at, notification_id)
    WHERE status = 'PENDING';

CREATE FUNCTION enqueue_notification_email() RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO email_notification_outbox (notification_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_enqueue_notification_email AFTER INSERT ON notifications
FOR EACH ROW WHEN (NEW.notification_type IN ('TASK_ASSIGNED', 'TASK_REASSIGNED', 'TASK_OVERDUE'))
EXECUTE FUNCTION enqueue_notification_email();
