package com.echo.model;

import com.echo.dto.PlatformCredentialsDto;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/** One immutable content snapshot per batch. Credential overrides are encrypted at rest. */
public record Delivery(List<String> remaining, LocalDateTime due, String lease,
                       String title, String markdown, List<String> tags, String coverImageUrl,
                       String canonicalUrl, String metaDescription, Map<String, String> overrides,
                       Map<String, PlatformCredentialsDto> encryptedCredentials) {
}
