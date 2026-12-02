package com.flowops.organization.application;

public class TaskImpactUnavailableException extends RuntimeException {
    public TaskImpactUnavailableException() { super("Task impact adapter is required for this mutation"); }
}
