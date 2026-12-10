package com.flowops.organization.application;

import java.util.Set;

//giao tiếp giữa Organization Module và Approvals Module, áp dụng mô hình Port & Adapter.
/** Implemented by the approvals owner; participates in the caller's transaction. */
public interface TaskImpactPort {
    //Rà soát task khi User bị disable, mất role Approver hoặc rời nhóm duyệt
    void reconcileUser(Long userId, boolean disabled, boolean lostApprover, Set<Long> removedGroupIds, Long actorId);
    //Rà soát task khi nhóm duyệt bị vô hiệu hóa hoặc thay đổi thành viên
    void reconcileGroup(Long groupId, boolean deactivated, Set<Long> removedMemberIds, Set<Long> addedMemberIds, Long actorId);
}
