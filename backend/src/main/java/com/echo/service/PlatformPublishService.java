package com.echo.service;

import com.echo.platform.common.ParsedPost;
import com.echo.platform.common.PlatformCredentials;
import com.echo.platform.common.PlatformFormatter;
import com.echo.platform.common.PlatformPublisher;
import com.echo.platform.common.PublishResult;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
public class PlatformPublishService {

    static final int MAX_ATTEMPTS = 3;

    private final List<PlatformFormatter> formatters;
    private final List<PlatformPublisher> publishers;

    public PlatformPublishService(List<PlatformFormatter> formatters,
                                  List<PlatformPublisher> publishers) {
        this.formatters = formatters;
        this.publishers = publishers;
    }

    public boolean isSupported(String platformKey) {
        return formatters.stream().anyMatch(f -> f.platformKey().equals(platformKey))
                && publishers.stream().anyMatch(p -> p.platformKey().equals(platformKey));
    }

    /** One network attempt. The durable worker owns retry timing and status changes. */
    public PublishResult deliver(String key, ParsedPost post, PlatformCredentials credentials) {
        PlatformFormatter formatter = formatters.stream()
                .filter(f -> f.platformKey().equals(key)).findFirst().orElseThrow();
        PlatformPublisher publisher = publishers.stream()
                .filter(p -> p.platformKey().equals(key)).findFirst().orElseThrow();
        return publisher.publish(formatter.format(post), credentials);
    }
}
