package com.flowops.organization.api.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public class CreateApprovalGroupRequest {
    @NotBlank(message = "Mã nhóm phê duyệt không được để trống")
    @Size(max = 80, message = "Mã nhóm tối đa 80 ký tự")
    @Pattern(regexp = "^[A-Za-z0-9_-]+$", message = "Mã nhóm chỉ được chứa chữ cái, số, gạch dưới hoặc gạch ngang")
    private String code;

    @NotBlank(message = "Tên nhóm phê duyệt không được để trống")
    @Size(max = 150, message = "Tên nhóm tối đa 150 ký tự")
    private String name;

    private Boolean isActive = true;

    public String getCode() { return code; }
    public void setCode(String code) { this.code = code; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public Boolean getIsActive() { return isActive; }
    public void setIsActive(Boolean isActive) { this.isActive = isActive; }
}
