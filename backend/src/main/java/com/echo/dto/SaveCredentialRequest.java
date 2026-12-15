package com.echo.dto;

import java.util.Map;

public record SaveCredentialRequest(
    String apiKey,
    String accessToken,
    String refreshToken,
    String clientId,
    String clientSecret,
    /** Non-secret options (GitHub: repo, branch, preset, folder, postUrl). */
    Map<String, String> settings
) {}
