package com.echo.dto;

import java.time.LocalDateTime;
import java.util.Map;

public record CredentialStatusResponse(
    String platform,
    boolean connected,
    LocalDateTime connectedAt,
    Map<String, String> settings
) {}
