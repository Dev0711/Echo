package com.echo.platform.hashnode;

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
import java.util.concurrent.CopyOnWriteArrayList;

import static org.assertj.core.api.Assertions.assertThat;

class HashnodePublisherTest {

    private static final String ME_OK =
        "{\"data\":{\"me\":{\"publications\":{\"edges\":[{\"node\":{\"id\":\"pub-123\"}}]}}}}";
    private static final String PUBLISH_OK =
        "{\"data\":{\"publishPost\":{\"post\":{\"id\":\"post-9\",\"url\":\"https://me.hashnode.dev/hello\"}}}}";

    private final ObjectMapper mapper = new ObjectMapper();
    private final List<String> bodies = new CopyOnWriteArrayList<>();
    private final List<String> authHeaders = new CopyOnWriteArrayList<>();

    private HttpServer server;
    private int meStatus = 200;
    private String meResponse = ME_OK;
    private int publishStatus = 200;
    private String publishResponse = PUBLISH_OK;
    private HashnodePublisher publisher;

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        server.createContext("/", exchange -> {
            String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            bodies.add(body);
            authHeaders.add(exchange.getRequestHeaders().getFirst("Authorization"));
            boolean isPublish = body.contains("publishPost");
            byte[] bytes = (isPublish ? publishResponse : meResponse).getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(isPublish ? publishStatus : meStatus, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
        publisher = new HashnodePublisher("http://localhost:" + server.getAddress().getPort());
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private static PlatformCredentials creds() {
        return new PlatformCredentials(null, "hn-token", null, null, null);
    }

    @Test
    void fetchesPublicationAndSendsTagObjectsAndOriginalUrl() throws Exception {
        var content = new SingleBodyContent("Hello \"world\"", "line1\nline2",
            List.of("Java", "Spring Boot", "java", " "), "https://blog.example.com/hello");

        PublishResult result = publisher.publish(content, creds());

        assertThat(result.success()).as(result.error()).isTrue();
        assertThat(result.platformId()).isEqualTo("post-9");
        assertThat(result.url()).isEqualTo("https://me.hashnode.dev/hello");
        assertThat(authHeaders).containsOnly("hn-token");
        assertThat(bodies).hasSize(2);

        JsonNode meRequest = mapper.readTree(bodies.get(0));
        assertThat(meRequest.get("query").asText()).contains("me").contains("publications(first: 1)");

        JsonNode publishRequest = mapper.readTree(bodies.get(1));
        assertThat(publishRequest.get("query").asText()).contains("publishPost");
        JsonNode input = publishRequest.path("variables").path("input");
        assertThat(input.get("title").asText()).isEqualTo("Hello \"world\"");
        assertThat(input.get("contentMarkdown").asText()).isEqualTo("line1\nline2");
        assertThat(input.get("publicationId").asText()).isEqualTo("pub-123");
        assertThat(input.get("originalArticleURL").asText()).isEqualTo("https://blog.example.com/hello");

        JsonNode tags = input.get("tags");
        assertThat(tags.isArray()).isTrue();
        assertThat(tags).hasSize(2);
        assertThat(tags.get(0).get("slug").asText()).isEqualTo("java");
        assertThat(tags.get(0).get("name").asText()).isEqualTo("Java");
        assertThat(tags.get(1).get("slug").asText()).isEqualTo("spring-boot");
        assertThat(tags.get(1).get("name").asText()).isEqualTo("Spring Boot");
    }

    @Test
    void omitsOriginalArticleUrlWhenAbsent() throws Exception {
        PublishResult result = publisher.publish(new SingleBodyContent("T", "B", List.of("ai")), creds());

        assertThat(result.success()).isTrue();
        JsonNode input = mapper.readTree(bodies.get(1)).path("variables").path("input");
        assertThat(input.has("originalArticleURL")).isFalse();
    }

    @Test
    void graphqlErrorsWithHttp200AreFailures() {
        publishResponse = "{\"data\":null,\"errors\":[{\"message\":\"Invalid tag\",\"extensions\":{\"code\":\"BAD_USER_INPUT\"}}]}";

        PublishResult result = publisher.publish(new SingleBodyContent("T", "B", List.of()), creds());

        assertThat(result.success()).isFalse();
        assertThat(result.error()).contains("Invalid tag").contains("BAD_USER_INPUT");
    }

    @Test
    void forbiddenProErrorSurfacesClearMessage() {
        meResponse = "{\"errors\":[{\"message\":\"API access requires Hashnode Pro\",\"extensions\":{\"code\":\"FORBIDDEN\"}}]}";

        PublishResult result = publisher.publish(new SingleBodyContent("T", "B", List.of()), creds());

        assertThat(result.success()).isFalse();
        assertThat(result.error()).isEqualTo(HashnodePublisher.PRO_REQUIRED_MESSAGE);
        assertThat(bodies).hasSize(1); // never attempted publishPost
    }

    @Test
    void forbiddenProErrorOnNon200StatusIsAlsoRecognised() {
        publishStatus = 403;
        publishResponse = "{\"errors\":[{\"message\":\"This publication needs Hashnode Pro\",\"extensions\":{\"code\":\"FORBIDDEN\"}}]}";

        PublishResult result = publisher.publish(new SingleBodyContent("T", "B", List.of()), creds());

        assertThat(result.success()).isFalse();
        assertThat(result.error()).isEqualTo(HashnodePublisher.PRO_REQUIRED_MESSAGE);
    }

    @Test
    void missingPublicationIsAFailure() {
        meResponse = "{\"data\":{\"me\":{\"publications\":{\"edges\":[]}}}}";

        PublishResult result = publisher.publish(new SingleBodyContent("T", "B", List.of()), creds());

        assertThat(result.success()).isFalse();
        assertThat(result.error()).isEqualTo("No Hashnode publication found for this account");
        assertThat(bodies).hasSize(1);
    }

    @Test
    void nonJsonHttpErrorIncludesStatus() {
        meStatus = 502;
        meResponse = "Bad Gateway";

        PublishResult result = publisher.publish(new SingleBodyContent("T", "B", List.of()), creds());

        assertThat(result.success()).isFalse();
        assertThat(result.error()).contains("502").contains("Bad Gateway");
    }

    @Test
    void retiredEndpointRedirectGivesAClearMessageWithoutHtml() {
        meStatus = 301;
        meResponse = "<html><head><title>301 Moved Permanently</title></head><body><center>cloudflare</center></body></html>";

        PublishResult result = publisher.publish(new SingleBodyContent("T", "B", List.of()), creds());

        assertThat(result.success()).isFalse();
        assertThat(result.error()).contains("API address has moved").contains("HASHNODE_API_URL").doesNotContain("<html>");
    }

    @Test
    void proPlanMessageWithoutForbiddenCodeIsRecognised() {
        publishResponse = "{\"data\":null,\"errors\":[{\"message\":\"Publication does not have an active Pro plan. Upgrade in your dashboard to access this via the API.\"}]}";

        PublishResult result = publisher.publish(new SingleBodyContent("T", "B", List.of()), creds());

        assertThat(result.error()).isEqualTo(HashnodePublisher.PRO_REQUIRED_MESSAGE);
    }

    @Test
    void usesHashnodesCurrentApiAddressAndShortensHtmlErrors() {
        assertThat(HashnodePublisher.DEFAULT_BASE_URL).isEqualTo("https://gql-beta.hashnode.com");
        assertThat(HashnodePublisher.shorten("<b>" + "x".repeat(400) + "</b>")).hasSizeLessThan(210).doesNotContain("<b>");
    }
}
