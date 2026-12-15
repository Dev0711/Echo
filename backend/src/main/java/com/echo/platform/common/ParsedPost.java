package com.echo.platform.common;

import com.vladsch.flexmark.util.ast.Node;
import java.util.List;

public record ParsedPost(String title, Node ast, List<String> tags, String coverImageUrl, String canonicalUrl,
                         String metaDescription) {

    public ParsedPost(String title, Node ast, List<String> tags, String coverImageUrl, String canonicalUrl) {
        this(title, ast, tags, coverImageUrl, canonicalUrl, null);
    }

    public ParsedPost(String title, Node ast, List<String> tags, String coverImageUrl) {
        this(title, ast, tags, coverImageUrl, null, null);
    }

    /** The Markdown the post was parsed from (flexmark keeps the source text on the document node). */
    public String markdown() {
        return ast == null ? "" : ast.getChars().toString();
    }
}
