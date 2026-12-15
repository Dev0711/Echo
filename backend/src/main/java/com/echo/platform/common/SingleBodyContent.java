package com.echo.platform.common;

import java.util.List;

public record SingleBodyContent(String title, String body, List<String> tags, String canonicalUrl)
        implements FormattedContent {

    public SingleBodyContent(String title, String body, List<String> tags) {
        this(title, body, tags, null);
    }
}
