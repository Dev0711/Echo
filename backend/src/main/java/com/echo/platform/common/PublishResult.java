package com.echo.platform.common;

import java.util.List;

public record PublishResult(
    boolean success,
    String platformId,
    String url,
    List<String> threadIds,
    String error,
    long rateLimitResetAt,
    boolean retryable
) {
    public PublishResult(boolean success, String platformId, String url, List<String> threadIds,
                         String error, long rateLimitResetAt) {
        this(success, platformId, url, threadIds, error, rateLimitResetAt, false);
    }

    public static PublishResult httpFailure(int status, String message) {
        return new PublishResult(false, null, null, null, message, 0,
                status == 429 || status == 408 || status >= 500);
    }

    public static PublishResult transportFailure(Exception error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof java.net.ConnectException || cause instanceof java.net.UnknownHostException) {
                return new PublishResult(false, null, null, null, "Connection failed", 0, true);
            }
        }
        return new PublishResult(false, null, null, null,
                "Delivery unconfirmed. Check the destination before retrying.", 0);
    }
}
