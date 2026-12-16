package com.flowops.workflowconfig.domain;

public enum RuleOperator {
    EQ, NE, GT, GTE, LT, LTE, IN;

    public boolean supports(String fieldType) {
        return switch (this) {
            case EQ, NE, IN -> !"attachment".equals(fieldType);
            case GT, GTE, LT, LTE -> "number".equals(fieldType) || "vnd".equals(fieldType) || "date".equals(fieldType);
        };
    }
}
