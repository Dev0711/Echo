package com.echo.platform.devto;

import com.echo.platform.common.FormattedContent;
import com.echo.platform.common.PlatformCredentials;
import com.echo.platform.common.PlatformPublisher;
import com.echo.platform.common.PublishResult;
import com.echo.platform.common.SingleBodyContent;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;

import java.time.Duration;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@Component
public class DevToPublisher implements PlatformPublisher {

    static final String DEFAULT_BASE_URL = "https://dev.to/api";
    /** Dev.to rejects articles with more than four tags. */
    static final int MAX_TAGS = 4;

    private final WebClient webClient;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public DevToPublisher() {
        this(DEFAULT_BASE_URL);
    }

    DevToPublisher(String baseUrl) {
        this.webClient = WebClient.builder()
            .baseUrl(baseUrl)
            .defaultHeader(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
            .build();
    }

    @Override
    public PublishResult publish(FormattedContent content, PlatformCredentials creds) {
        if (!(content instanceof SingleBodyContent single)) {
            return new PublishResult(false, null, null, null, "Invalid content type for Dev.to", 0);
        }

        try {
            String body = buildRequestBody(single).toString();

            HttpResponse response = webClient.post()
                .uri("/articles")
                .header("api-key", creds.apiKey())
                .bodyValue(body)
                .exchangeToMono(r -> r.bodyToMono(String.class)
                    .defaultIfEmpty("")
                    .map(b -> new HttpResponse(r.statusCode().value(), b)))
                .block(Duration.ofSeconds(30));

            if (response == null) {
                return failure("Dev.to API returned no response");
            }
            if (response.status() < 200 || response.status() >= 300) {
                return PublishResult.httpFailure(response.status(), "Dev.to API error (" + response.status() + "): " + errorText(response.body()));
            }

            // Dev.to returns the created article at the top level: {"id": 123, "url": "https://dev.to/...", ...}
            JsonNode json = objectMapper.readTree(response.body());
            String platformId = textOrNull(json.get("id"));
            String url = textOrNull(json.get("url"));
            return new PublishResult(true, platformId, url, null, null, 0);
        } catch (Exception e) {
            return PublishResult.transportFailure(e);
        }
    }

    @Override
    public String platformKey() {
        return "devto";
    }

    ObjectNode buildRequestBody(SingleBodyContent single) {
        ObjectNode root = objectMapper.createObjectNode();
        ObjectNode article = root.putObject("article");
        article.put("title", single.title());
        article.put("body_markdown", single.body());
        article.put("published", true);
        ArrayNode tags = article.putArray("tags");
        normalizeTags(single.tags()).forEach(tags::add);
        if (single.canonicalUrl() != null && !single.canonicalUrl().isBlank()) {
            article.put("canonical_url", single.canonicalUrl());
        }
        return root;
    }

    /** Dev.to tags must be lowercase alphanumeric, and at most four are allowed. */
    static List<String> normalizeTags(List<String> tags) {
        if (tags == null) return List.of();
        Set<String> out = new LinkedHashSet<>();
        for (String tag : tags) {
            if (tag == null) continue;
            String clean = tag.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
            if (!clean.isEmpty()) out.add(clean);
            if (out.size() == MAX_TAGS) break;
        }
        return List.copyOf(out);
    }

    private String errorText(String body) {
        try {
            JsonNode json = objectMapper.readTree(body);
            if (json != null && json.hasNonNull("error")) return json.get("error").asText();
        } catch (Exception ignored) {
            // not JSON; fall back to the raw body
        }
        return body == null || body.isBlank() ? "(empty response)" : body;
    }

    private static String textOrNull(JsonNode node) {
        return node == null || node.isNull() ? null : node.asText();
    }

    private static PublishResult failure(String message) {
        return new PublishResult(false, null, null, null, message, 0);
    }

    private record HttpResponse(int status, String body) {}
}
