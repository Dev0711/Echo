package com.echo.platform.common;

import java.util.List;

/** A post as a Markdown file with its metadata, for publishers that write files (e.g. a GitHub-hosted blog). */
public record MarkdownFileContent(
        String title,
        String markdown,
        List<String> tags,
        String description,
        String coverImageUrl,
        String canonicalUrl
) implements FormattedContent {}
