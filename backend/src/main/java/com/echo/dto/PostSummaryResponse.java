package com.echo.dto;

import com.echo.model.Post;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

public record PostSummaryResponse(
        String id, String title, List<String> tags, String coverImageUrl, String status,
        LocalDateTime createdAt, LocalDateTime updatedAt, Map<String, PlatformStatusResponse> platforms,
        LocalDateTime scheduledAt, Set<String> scheduledPlatforms, String excerpt, int wordCount
) {
    private static final Pattern WORD = Pattern.compile("\\S+", Pattern.UNICODE_CHARACTER_CLASS);
    private static final Pattern WHITESPACE = Pattern.compile("\\s+", Pattern.UNICODE_CHARACTER_CLASS);
    private static final Pattern CODE_BLOCK = Pattern.compile("```.*?```", Pattern.DOTALL);
    private static final Pattern IMAGE = Pattern.compile("!\\[[^\\]]*\\]\\([^)]*\\)");
    private static final Pattern LINK = Pattern.compile("\\[([^\\]]*)\\]\\([^)]*\\)");
    private static final Pattern MARKUP = Pattern.compile("[#>*_`~|-]+");
    private static final int EXCERPT_LENGTH = 160;

    public static PostSummaryResponse from(Post post) {
        String markdown = post.bodyMarkdown() == null ? "" : post.bodyMarkdown();
        String plain = CODE_BLOCK.matcher(markdown).replaceAll(" ");
        plain = IMAGE.matcher(plain).replaceAll(" ");
        plain = LINK.matcher(plain).replaceAll("$1");
        plain = MARKUP.matcher(plain).replaceAll(" ");
        plain = WHITESPACE.matcher(plain).replaceAll(" ").trim();
        String excerpt = plain.codePointCount(0, plain.length()) > EXCERPT_LENGTH
                ? plain.substring(0, plain.offsetByCodePoints(0, EXCERPT_LENGTH)).stripTrailing() + "…" : plain;

        int wordCount = 0;
        var words = WORD.matcher(markdown);
        while (words.find()) {
            wordCount++;
        }

        return new PostSummaryResponse(post.id(), post.title(), post.tags(), post.coverImageUrl(), post.status(),
                post.createdAt(), post.updatedAt(), PlatformStatusResponse.fromMap(post.platforms()),
                post.scheduledAt(), post.scheduledPlatforms(), excerpt, wordCount);
    }
}
