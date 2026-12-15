package com.echo.platform.common;

import java.util.Map;

/**
 * A platform key plus optional non-secret settings (for example the GitHub repo, branch and folder).
 */
public record PlatformCredentials(
    String apiKey,
    String accessToken,
    String refreshToken,
    String clientId,
    String clientSecret,
    Map<String, String> settings
) {
    public PlatformCredentials(String apiKey, String accessToken, String refreshToken, String clientId, String clientSecret) {
        this(apiKey, accessToken, refreshToken, clientId, clientSecret, null);
    }

    /** A setting, or the fallback when it is missing or blank. */
    public String setting(String key, String fallback) {
        String v = settings == null ? null : settings.get(key);
        return v == null || v.isBlank() ? fallback : v.trim();
    }
}
