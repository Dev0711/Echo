package com.echo.platform.github;

import com.echo.platform.common.FormattedContent;
import com.echo.platform.common.MarkdownFileContent;
import com.echo.platform.common.ParsedPost;
import com.echo.platform.common.PlatformFormatter;
import org.springframework.stereotype.Component;

/** Keeps the post as Markdown; the publisher adds front matter for the writer's site generator. */
@Component
public class GitHubFormatter implements PlatformFormatter {

    @Override
    public FormattedContent format(ParsedPost post) {
        return new MarkdownFileContent(post.title(), post.markdown(), post.tags(), post.metaDescription(),
                post.coverImageUrl(), post.canonicalUrl());
    }

    @Override
    public String platformKey() {
        return "github";
    }
}
