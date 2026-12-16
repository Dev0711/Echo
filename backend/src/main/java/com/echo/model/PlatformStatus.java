package com.echo.model;

import java.time.LocalDateTime;
import java.util.List;

public record PlatformStatus(
        PlatformPublishStatus status,
        String url,
        String platformId,
        LocalDateTime publishedAt,
        String error,
        List<String> threadIds,
        Integer attempts,
        LocalDateTime nextAttemptAt
) {
    public PlatformStatus(PlatformPublishStatus status, String url, String platformId,
                          LocalDateTime publishedAt, String error, List<String> threadIds) {
        this(status, url, platformId, publishedAt, error, threadIds, 0, null);
    }

    public enum PlatformPublishStatus {
        NOT_STARTED, QUEUED, RETRYING, PENDING, PUBLISHED, FAILED, MANUAL_REQUIRED
    }
}
