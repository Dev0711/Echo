package com.echo.dto;

import java.time.LocalDateTime;
import java.util.Map;
import java.util.Set;

public record DeliveryResponse(String status, Map<String, PlatformStatusResponse> platforms,
                               LocalDateTime scheduledAt, Set<String> scheduledPlatforms, String canonicalUrl) {
}
