package com.echo.platform.devto;

import com.echo.platform.common.PlatformCredentials;
import com.echo.platform.common.PublishResult;
import com.echo.platform.common.SingleBodyContent;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

class DevToPublisherTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private final AtomicReference<String> requestBody = new AtomicReference<>();
    private final AtomicReference<String> apiKeyHeader = new AtomicReference<>();
    private final AtomicReference<String> path = new AtomicReference<>();

    private HttpServer server;
    private int responseStatus = 201;
    private String responseBody = "{\"id\":42,\"url\":\"https://dev.to/me/post-42\"}";
    private DevToPublisher publisher;

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        server.createContext("/", exchange -> {
            path.set(exchange.getRequestURI().getPath());
            apiKeyHeader.set(exchange.getRequestHeaders().getFirst("api-key"));
            requestBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] bytes = responseBody.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(responseStatus, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
        publisher = new DevToPublisher("http://localhost:" + server.getAddress().getPort());
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private static PlatformCredentials creds() {
        return new PlatformCredentials("secret-key", null, null, null, null);
    }

    @Test
    void sendsValidJsonWithNormalizedTagsAndCanonicalUrl() throws Exception {
        var content = new SingleBodyContent("Hello", "# Body",
            List.of("Java", "Spring Boot", "c#", "AI", "extra"), "https://blog.example.com/hello");

        PublishResult result = publisher.publish(content, creds());

        assertThat(result.success()).isTrue();
        assertThat(result.platformId()).isEqualTo("42");
        assertThat(result.url()).isEqualTo("https://dev.to/me/post-42");
        assertThat(path.get()).isEqualTo("/articles");
        assertThat(apiKeyHeader.get()).isEqualTo("secret-key");

        JsonNode article = mapper.readTree(requestBody.get()).get("article");
        assertThat(article.get("title").asText()).isEqualTo("Hello");
        assertThat(article.get("body_markdown").asText()).isEqualTo("# Body");
        assertThat(article.get("published").asBoolean()).isTrue();
        assertThat(article.get("tags").isArray()).isTrue();
        assertThat(mapper.convertValue(article.get("tags"), List.class))
            .containsExactly("java", "springboot", "c", "ai");
        assertThat(article.get("canonical_url").asText()).isEqualTo("https://blog.example.com/hello");
    }

    @Test
    void omitsCanonicalUrlWhenAbsent() throws Exception {
        publisher.publish(new SingleBodyContent("T", "B", List.of("java")), creds());

        JsonNode article = mapper.readTree(requestBody.get()).get("article");
        assertThat(article.has("canonical_url")).isFalse();
        assertThat(mapper.convertValue(article.get("tags"), List.class)).containsExactly("java");
    }

    @Test
    void handlesNullTags() throws Exception {
        publisher.publish(new SingleBodyContent("T", "B", null), creds());

        JsonNode article = mapper.readTree(requestBody.get()).get("article");
        assertThat(article.get("tags").isArray()).isTrue();
        assertThat(article.get("tags").isEmpty()).isTrue();
    }

    @Test
    void escapesSpecialCharacters() throws Exception {
        String title = "Say \"hi\" \\ there";
        String body = "line1\nline2\t\"quoted\"\r\n\\end";

        publisher.publish(new SingleBodyContent(title, body, List.of()), creds());

        JsonNode article = mapper.readTree(requestBody.get()).get("article");
        assertThat(article.get("title").asText()).isEqualTo(title);
        assertThat(article.get("body_markdown").asText()).isEqualTo(body);
    }

    @Test
    void reportsApiErrorWithStatusAndMessage() {
        responseStatus = 422;
        responseBody = "{\"error\":\"Tag list exceed the maximum of 4 tags\",\"status\":422}";

        PublishResult result = publisher.publish(new SingleBodyContent("T", "B", List.of()), creds());

        assertThat(result.success()).isFalse();
        assertThat(result.error()).contains("422").contains("Tag list exceed the maximum of 4 tags");
    }

    @Test
    void reportsUnauthorizedWithRawBody() {
        responseStatus = 401;
        responseBody = "unauthorized";

        PublishResult result = publisher.publish(new SingleBodyContent("T", "B", List.of()), creds());

        assertThat(result.success()).isFalse();
        assertThat(result.error()).contains("401").contains("unauthorized");
    }
}
