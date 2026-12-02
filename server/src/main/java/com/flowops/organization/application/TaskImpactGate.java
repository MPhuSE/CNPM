package com.flowops.organization.application;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;
//Kiểm soát dependency
@Component
public class TaskImpactGate {
    private final ObjectProvider<TaskImpactPort> adapter;

    public TaskImpactGate(ObjectProvider<TaskImpactPort> adapter) { this.adapter = adapter; }

    // Yêu cầu adapter xử lý task impact để tránh bỏ qua
    // việc rà soát task khi thay đổi quyền người dùng.
    public TaskImpactPort requireAdapter() {
        TaskImpactPort port = adapter.getIfAvailable();
        if (port == null) throw new TaskImpactUnavailableException();
        return port;
    }
}
