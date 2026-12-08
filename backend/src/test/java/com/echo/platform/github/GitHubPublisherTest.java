package com.echo.platform.github;

import com.echo.platform.common.MarkdownFileContent;
import com.echo.platform.common.PlatformCredentials;
import com.echo.platform.common.PublishResult;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class GitHubPublisherTest {

    private HttpServer server;
    private String base;
    private final List<String> calls = new ArrayList<>();
    private volatile String lastBody;
    private volatile String lastAuth;
    private volatile int getStatus = 404;
    private volatile String getBody = "{\"message\":\"Not Found\"}";
    private volatile int putStatus = 201;
    private volatile String putBody = "{\"content\":{\"html_url\":\"https://github.com/asha/blog/blob/main/x.md\"}}";
    private final ObjectMapper mapper = new ObjectMapper();
    private final Clock clock = Clock.fixed(Instant.parse("2026-12-08T09:30:00Z"), ZoneOffset.UTC);

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", ex -> {
            calls.add(ex.getRequestMethod() + " " + ex.getRequestURI());
            lastAuth = ex.getRequestHeaders().getFirst("Authorization");
            byte[] in = ex.getRequestBody().readAllBytes();
            if (in.length > 0) lastBody = new String(in, StandardCharsets.UTF_8);
            boolean get = "GET".equals(ex.getRequestMethod());
            byte[] out = (get ? getBody : putBody).getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(get ? getStatus : putStatus, out.length);
            ex.getResponseBody().write(out);
            ex.close();
        });
        server.start();
        base = "http://127.0.0.1:" + server.getAddress().getPort();
    }

    @AfterEach
    void stop() { server.stop(0); }

    private GitHubPublisher publisher() { return new GitHubPublisher(base, clock); }

    private static PlatformCredentials creds(Map<String, String> settings) {
        return new PlatformCredentials(null, "gh-token", null, null, null, settings);
    }

    private static MarkdownFileContent post(String title) {
        return new MarkdownFileContent(title, "Hello **world**.\n\n```java\nint x = 1;\n```\n",
                List.of("java", "spring-boot"), "How to do it", "https://img.example/c.png", null);
    }

    private String decodedFile() throws IOException {
        JsonNode body = mapper.readTree(lastBody);
        return new String(Base64.getDecoder().decode(body.path("content").asText()), StandardCharsets.UTF_8);
    }

    @Test
    void createsANewFileWithHugoFrontMatterAndReturnsThePostAddress() throws IOException {
        PublishResult r = publisher().publish(post("Idempotent webhooks: a guide"),
                creds(Map.of("repo", "asha/blog", "postUrl", "https://asha.dev/blog/{slug}")));
        assertThat(r.success()).as(r.error()).isTrue();
        assertThat(r.url()).isEqualTo("https://asha.dev/blog/idempotent-webhooks-a-guide");
        assertThat(r.platformId()).isEqualTo("content/posts/idempotent-webhooks-a-guide.md");
        assertThat(calls).containsExactly(
                "GET /repos/asha/blog/contents/content/posts/idempotent-webhooks-a-guide.md?ref=main",
                "PUT /repos/asha/blog/contents/content/posts/idempotent-webhooks-a-guide.md");
        assertThat(lastAuth).isEqualTo("Bearer gh-token");
        JsonNode body = mapper.readTree(lastBody);
        assertThat(body.has("sha")).isFalse();
        assertThat(body.path("branch").asText()).isEqualTo("main");
        assertThat(decodedFile()).startsWith("""
                ---
                title: "Idempotent webhooks: a guide"
                date: 2026-12-08T09:30:00Z
                tags: ["java", "spring-boot"]
                description: "How to do it"
                images: ["https://img.example/c.png"]
                draft: false
                ---

                Hello **world**.""");
    }

    @Test
    void updatesAnExistingFileWithItsSha() throws IOException {
        getStatus = 200; getBody = "{\"sha\":\"abc123\"}"; putStatus = 200;
        PublishResult r = publisher().publish(post("Same post"), creds(Map.of("repo", "asha/blog", "branch", "gh-pages")));
        assertThat(r.success()).isTrue();
        assertThat(calls.get(0)).endsWith("?ref=gh-pages");
        assertThat(mapper.readTree(lastBody).path("sha").asText()).isEqualTo("abc123");
        // Without a post address pattern, the GitHub file link is returned.
        assertThat(r.url()).isEqualTo("https://github.com/asha/blog/blob/main/x.md");
    }

    @Test
    void jekyllFileNameStartsWithTheDate() throws IOException {
        PublishResult r = publisher().publish(post("Hello"), creds(Map.of("repo", "asha/asha.github.io", "preset", "jekyll",
                "postUrl", "https://asha.github.io/{yyyy}/{mm}/{dd}/{slug}.html")));
        assertThat(r.platformId()).isEqualTo("_posts/2026-12-08-hello.md");
        assertThat(r.url()).isEqualTo("https://asha.github.io/2026/12/08/hello.html");
        assertThat(decodedFile()).contains("layout: post\n").contains("date: 2026-12-08 09:30:00 +0000\n");
    }

    @Test
    void zennUsesTopicsAndALongEnoughSlug() throws IOException {
        PublishResult r = publisher().publish(post("Go"), creds(Map.of("repo", "asha/zenn", "preset", "zenn")));
        assertThat(r.platformId()).isEqualTo("articles/go-20261208.md");
        assertThat(decodedFile()).contains("topics: [\"java\", \"springboot\"]\n").contains("published: true\n").contains("type: \"tech\"\n");
    }

    @Test
    void quotesAndNewlinesInTheTitleAreEscaped() {
        String fm = GitHubPublisher.frontMatter(GitHubPublisher.Preset.ASTRO,
                new MarkdownFileContent("Say \"hi\": now\nplease", "", List.of(), null, null, null),
                java.time.ZonedDateTime.now(clock));
        assertThat(fm).contains("title: \"Say \\\"hi\\\": now\\nplease\"\n").contains("description: \"\"\n");
    }

    @Test
    void explainsCommonGitHubErrors() {
        getStatus = 401; getBody = "{\"message\":\"Bad credentials\"}";
        assertThat(publisher().publish(post("A"), creds(Map.of("repo", "asha/blog"))).error()).contains("didn't accept this token");
        getStatus = 404; putStatus = 404; putBody = "{\"message\":\"Not Found\"}";
        assertThat(publisher().publish(post("A"), creds(Map.of("repo", "asha/blog"))).error()).contains("couldn't find asha/blog");
        putStatus = 422; putBody = "{\"message\":\"Invalid request. sha wasn't supplied.\"}";
        assertThat(publisher().publish(post("A"), creds(Map.of("repo", "asha/blog"))).error()).contains("sha wasn't supplied");
    }

    @Test
    void refusesWithoutATokenOrARepository() {
        assertThat(publisher().publish(post("A"), new PlatformCredentials(null, null, null, null, null)).error()).contains("token");
        assertThat(publisher().publish(post("A"), creds(Map.of("repo", "not a repo"))).error()).contains("owner/name");
        assertThat(calls).isEmpty();
    }
}
