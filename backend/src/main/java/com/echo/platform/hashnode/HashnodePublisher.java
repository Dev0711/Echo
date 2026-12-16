package com.echo.platform.hashnode;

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
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@Component
public class HashnodePublisher implements PlatformPublisher {

    /** gql.hashnode.com was retired on 13 May 2026 and now answers with a 301; this is the current API. */
    static final String DEFAULT_BASE_URL = "https://gql-beta.hashnode.com";

    static final String PRO_REQUIRED_MESSAGE =
        "Hashnode API access requires Hashnode Pro for this blog (required since 13 May 2026). "
            + "Upgrade the publication to Pro to publish from Echo.";

    static final String PUBLICATION_QUERY =
        "query { me { publications(first: 1) { edges { node { id } } } } }";

    static final String PUBLISH_MUTATION = """
        mutation PublishPost($input: PublishPostInput!) {
          publishPost(input: $input) {
            post { id url }
          }
        }
        """;

    private final WebClient webClient;
    private final ObjectMapper objectMapper = new ObjectMapper();

    /** The address can be overridden with HASHNODE_API_URL if Hashnode moves its API again. */
    public HashnodePublisher(
            @org.springframework.beans.factory.annotation.Value("${echo.platforms.hashnode.base-url:" + DEFAULT_BASE_URL + "}") String baseUrl) {
        this.webClient = WebClient.builder()
            .baseUrl(baseUrl)
            .defaultHeader(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
            .build();
    }

    @Override
    public PublishResult publish(FormattedContent content, PlatformCredentials creds) {
        if (!(content instanceof SingleBodyContent single)) {
            return failure("Invalid content type for Hashnode");
        }

        try {
            String token = creds.accessToken();
            String publicationId = fetchPublicationId(token);

            ObjectNode variables = objectMapper.createObjectNode();
            variables.set("input", buildPublishInput(single, publicationId));

            JsonNode post = graphql(PUBLISH_MUTATION, variables, token)
                .path("data").path("publishPost").path("post");
            if (post.isMissingNode() || post.isNull()) {
                return failure("Hashnode API returned no post");
            }
            return new PublishResult(true, textOrNull(post.get("id")), textOrNull(post.get("url")), null, null, 0);
        } catch (TransientApiException e) {
            return PublishResult.httpFailure(e.status, e.getMessage());
        } catch (HashnodeApiException e) {
            return failure(e.getMessage());
        } catch (Exception e) {
            return PublishResult.transportFailure(e);
        }
    }

    @Override
    public String platformKey() {
        return "hashnode";
    }

    ObjectNode buildPublishInput(SingleBodyContent single, String publicationId) {
        ObjectNode input = objectMapper.createObjectNode();
        input.put("title", single.title());
        input.put("contentMarkdown", single.body());
        input.put("publicationId", publicationId);
        ArrayNode tags = input.putArray("tags");
        for (TagInput tag : toTagInputs(single.tags())) {
            tags.addObject().put("slug", tag.slug()).put("name", tag.name());
        }
        if (single.canonicalUrl() != null && !single.canonicalUrl().isBlank()) {
            input.put("originalArticleURL", single.canonicalUrl());
        }
        return input;
    }

    static List<TagInput> toTagInputs(List<String> tags) {
        if (tags == null) return List.of();
        List<TagInput> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (String tag : tags) {
            if (tag == null || tag.isBlank()) continue;
            String slug = tag.toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("^-+|-+$", "");
            if (slug.isEmpty() || !seen.add(slug)) continue;
            out.add(new TagInput(slug, tag.trim()));
        }
        return out;
    }

    private String fetchPublicationId(String token) {
        JsonNode edges = graphql(PUBLICATION_QUERY, objectMapper.createObjectNode(), token)
            .path("data").path("me").path("publications").path("edges");
        String id = edges.isArray() && !edges.isEmpty()
            ? textOrNull(edges.get(0).path("node").get("id")) : null;
        if (id == null || id.isBlank()) {
            throw new HashnodeApiException("No Hashnode publication found for this account");
        }
        return id;
    }

    private static class TransientApiException extends RuntimeException {
        final int status;

        TransientApiException(int status, String message) {
            super(message);
            this.status = status;
        }
    }

    /** Sends a GraphQL request. A non-empty {@code errors} array is a failure even when the status is 200. */
    private JsonNode graphql(String query, ObjectNode variables, String token) {
        ObjectNode request = objectMapper.createObjectNode();
        request.put("query", query);
        request.set("variables", variables);

        HttpResponse response = webClient.post()
            .header(HttpHeaders.AUTHORIZATION, token)
            .bodyValue(request.toString())
            .exchangeToMono(r -> r.bodyToMono(String.class)
                .defaultIfEmpty("")
                .map(b -> new HttpResponse(r.statusCode().value(), b)))
            .block(Duration.ofSeconds(30));

        if (response != null && (response.status() == 429 || response.status() == 408 || response.status() >= 500)) {
            throw new TransientApiException(response.status(), "Hashnode API error (" + response.status() + "): " + shorten(response.body()));
        }
        if (response == null) {
            throw new HashnodeApiException("Hashnode API returned no response");
        }

        JsonNode json = null;
        try {
            json = objectMapper.readTree(response.body());
        } catch (Exception ignored) {
            // not JSON; handled below
        }

        if (json != null && json.path("errors").isArray() && !json.path("errors").isEmpty()) {
            throw new HashnodeApiException(describeErrors(json.path("errors")));
        }
        if (response.status() >= 300 && response.status() < 400) {
            throw new HashnodeApiException("Hashnode's API address has moved (HTTP " + response.status()
                + "). Update Echo, or set HASHNODE_API_URL to Hashnode's current GraphQL address.");
        }
        if (response.status() < 200 || response.status() >= 300) {
            String body = response.body() == null || response.body().isBlank() ? "(empty response)" : shorten(response.body());
            throw new HashnodeApiException("Hashnode API error (" + response.status() + "): " + body);
        }
        if (json == null || !json.isObject()) {
            throw new HashnodeApiException("Hashnode API returned an invalid response");
        }
        return json;
    }

    private static String describeErrors(JsonNode errors) {
        List<String> messages = new ArrayList<>();
        for (JsonNode error : errors) {
            String message = error.path("message").asText("");
            String code = error.path("extensions").path("code").asText("");
            if (("FORBIDDEN".equals(code) && message.contains("Pro"))
                || message.toLowerCase(Locale.ROOT).contains("pro plan")) {
                return PRO_REQUIRED_MESSAGE;
            }
            messages.add(code.isEmpty() ? message : code + ": " + message);
        }
        return "Hashnode API error: " + String.join("; ", messages);
    }

    /** Keeps error text readable: HTML tags removed, whitespace collapsed, at most ~200 characters. */
    static String shorten(String body) {
        String plain = body.replaceAll("<[^>]+>", " ").replaceAll("\\s+", " ").trim();
        return plain.length() > 200 ? plain.substring(0, 200) + "…" : plain;
    }

    private static String textOrNull(JsonNode node) {
        return node == null || node.isNull() || node.isMissingNode() ? null : node.asText();
    }

    private static PublishResult failure(String message) {
        return new PublishResult(false, null, null, null, message, 0);
    }

    record TagInput(String slug, String name) {}

    private record HttpResponse(int status, String body) {}

    static class HashnodeApiException extends RuntimeException {
        HashnodeApiException(String message) {
            super(message);
        }
    }
}
