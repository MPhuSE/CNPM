package com.flowops.organization.api.dto;

import jakarta.validation.constraints.NotNull;

public class AddGroupMemberRequest {
    @NotNull(message = "Vui lòng chọn người dùng")
    private Long userId;

    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }
}
