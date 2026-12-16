package com.flowops.workflowconfig.api.dto;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import com.fasterxml.jackson.databind.ser.std.ToStringSerializer;

import java.util.List;
import java.util.Map;

public record ExecutionGraph(Map<String, Node> nodes) {
    public enum Kind { APPROVAL, WORK, CONDITION, FORK, JOIN, WAIT, CHILD, END }
    public enum ApprovalMode { SEQUENTIAL, ALL, ANY }
    public enum ReturnSla { RECALCULATE, KEEP }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Node(Kind kind, List<Edge> edges, ApprovalMode approvalMode,
                       @JsonSerialize(contentUsing = ToStringSerializer.class) List<Long> approverIds,
                       List<String> checklist, List<String> workItems, JsonNode inputSchema, JsonNode outputSchema,
                       Integer waitSeconds, @JsonSerialize(using = ToStringSerializer.class) Long childVersionId,
                       String joinKey, Integer x, Integer y, ReturnSla returnSla) {
        public Node {
            if (inputSchema != null && inputSchema.isNull()) inputSchema = null;
            if (outputSchema != null && outputSchema.isNull()) outputSchema = null;
        }
        public List<Edge> outgoing() { return edges == null ? List.of() : edges; }
        public List<Long> approvers() { return approverIds == null ? List.of() : approverIds; }
        public List<String> checks() { return checklist == null ? List.of() : checklist; }
        public List<String> items() { return workItems == null ? List.of() : workItems; }
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Edge(String to, JsonNode when) {
        @JsonIgnore
        public boolean isDefault() { return when == null || when.isNull() || (when.isObject() && when.isEmpty()); }
    }
}
