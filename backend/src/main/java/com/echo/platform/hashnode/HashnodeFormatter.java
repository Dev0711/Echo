package com.echo.platform.hashnode;

import com.echo.platform.common.FormattedContent;
import com.echo.platform.common.PlatformFormatter;
import com.echo.platform.common.ParsedPost;
import com.echo.platform.common.SingleBodyContent;
import com.vladsch.flexmark.html.HtmlRenderer;
import org.springframework.stereotype.Component;

@Component
public class HashnodeFormatter implements PlatformFormatter {

    private final HtmlRenderer htmlRenderer;

    public HashnodeFormatter() {
        this.htmlRenderer = HtmlRenderer.builder().build();
    }

    @Override
    public FormattedContent format(ParsedPost post) {
        String htmlBody = htmlRenderer.render(post.ast());
        // Tags are passed through as-is; HashnodePublisher turns them into { slug, name } objects.
        return new SingleBodyContent(
            post.title(),
            htmlBody,
            post.tags(),
            post.canonicalUrl()
        );
    }

    @Override
    public String platformKey() {
        return "hashnode";
    }
}
