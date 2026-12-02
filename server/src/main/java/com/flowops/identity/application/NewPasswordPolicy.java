package com.flowops.identity.application;

import java.nio.charset.StandardCharsets;

/** Shared SCRUM-75 rule for newly chosen passwords; legacy login passwords remain valid. */
public final class NewPasswordPolicy {
    private NewPasswordPolicy() {}

    public static void requireValid(String password) {
        if (password == null || !StandardCharsets.UTF_8.newEncoder().canEncode(password)
                || password.getBytes(StandardCharsets.UTF_8).length > 72
                || password.codePointCount(0, password.length()) < 15)
            throw new PasswordPolicyException();
    }
}
