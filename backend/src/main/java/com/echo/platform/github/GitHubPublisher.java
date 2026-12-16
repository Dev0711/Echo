package com.echo.platform.github;

import com.echo.platform.common.FormattedContent;
import com.echo.platform.common.MarkdownFileContent;
import com.echo.platform.common.PlatformCredentials;
import com.echo.platform.common.PlatformPublisher;
import com.echo.platform.common.PublishResult;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Publishes a post to the writer's own static site by committing a Markdown file (with front matter
 * for their site generator) to their GitHub repository. The site's host rebuilds on push.
 *
 * <p>Settings (stored with the token): {@code repo} (owner/name), {@code branch}, {@code preset}
 * (hugo, jekyll, astro, zenn), {@code folder}, {@code postUrl} (e.g. https://me.dev/blog/{slug}).
 */
@Component
public class GitHubPublisher implements PlatformPublisher {

    static final String DEFAULT_BASE_URL = "https://api.github.com";
    private static final Pattern REPO = Pattern.compile("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$");

    /** Site generators Echo writes front matter for, with their usual posts folder. */
    enum Preset {
        HUGO("content/posts"), JEKYLL("_posts"), ASTRO("src/content/blog"), ZENN("articles");

        final String folder;
        Preset(String folder) { this.folder = folder; }

        static Preset of(String raw) {
            if (raw == null) return HUGO;
            try { return valueOf(raw.trim().toUpperCase(Locale.ROOT)); } catch (IllegalArgumentException e) { return HUGO; }
        }
    }

    /** Where the file goes and what it contains. Package-private for tests. */
    record Plan(String path, String slug, String file, String url) {}

    private final String baseUrl;
    private final Clock clock;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    private final ObjectMapper mapper = new ObjectMapper();

    public GitHubPublisher() {
        this(DEFAULT_BASE_URL, Clock.systemUTC());
    }

    GitHubPublisher(String baseUrl, Clock clock) {
        this.baseUrl = baseUrl.replaceAll("/+$", "");
        this.clock = clock;
    }

    @Override
    public String platformKey() {
        return "github";
    }

    @Override
    public PublishResult publish(FormattedContent content, PlatformCredentials creds) {
        if (!(content instanceof MarkdownFileContent post)) {
            return fail("Invalid content type for GitHub");
        }
        String token = creds == null ? null : creds.accessToken();
        if (token == null || token.isBlank()) return fail("Add a GitHub token on the Connections page.");
        String repo = creds.setting("repo", "");
        if (!REPO.matcher(repo).matches()) return fail("Set the repository as owner/name on the Connections page.");
        String branch = creds.setting("branch", "main");

        Plan plan = plan(post, creds);
        try {
            String contentsUrl = baseUrl + "/repos/" + repo + "/contents/" + encodePath(plan.path());
            HttpResponse<String> existing = send(HttpRequest.newBuilder(URI.create(contentsUrl + "?ref=" + enc(branch))).GET(), token);
            String sha = null;
            if (existing.statusCode() == 200) {
                sha = mapper.readTree(existing.body()).path("sha").asText(null);
            } else if (existing.statusCode() != 404) {
                return PublishResult.httpFailure(existing.statusCode(), errorFor(existing, repo, branch));
            }

            ObjectNode body = mapper.createObjectNode();
            body.put("message", (sha == null ? "Publish" : "Update") + " \"" + oneLine(post.title()) + "\" from Echo");
            body.put("content", Base64.getEncoder().encodeToString(plan.file().getBytes(StandardCharsets.UTF_8)));
            body.put("branch", branch);
            if (sha != null) body.put("sha", sha);

            HttpResponse<String> put = send(HttpRequest.newBuilder(URI.create(contentsUrl))
                    .header("Content-Type", "application/json")
                    .PUT(HttpRequest.BodyPublishers.ofString(body.toString())), token);
            if (put.statusCode() != 200 && put.statusCode() != 201) {
                return PublishResult.httpFailure(put.statusCode(), errorFor(put, repo, branch));
            }
            String url = plan.url();
            if (url == null) {
                url = mapper.readTree(put.body()).path("content").path("html_url").asText(null);
            }
            return new PublishResult(true, plan.path(), url, null, null, 0);
        } catch (java.net.http.HttpTimeoutException e) {
            throw new IllegalStateException("GitHub took too long to answer");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Publishing to GitHub was interrupted");
        } catch (java.io.IOException e) {
            // Network trouble is worth retrying (the publish service retries exceptions).
            throw new IllegalStateException("Couldn't reach GitHub: " + e.getMessage(), e);
        }
    }

    /** Works out the file path, its contents and the post's public address. */
    Plan plan(MarkdownFileContent post, PlatformCredentials creds) {
        Preset preset = Preset.of(creds.setting("preset", "hugo"));
        String folder = trimSlashes(creds.setting("folder", preset.folder));
        ZonedDateTime now = ZonedDateTime.now(clock).withZoneSameInstant(ZoneOffset.UTC).withNano(0);
        String day = now.format(DateTimeFormatter.ISO_LOCAL_DATE);
        String slug = slugFor(post.title(), preset, now);
        String fileName = preset == Preset.JEKYLL ? day + "-" + slug + ".md" : slug + ".md";
        String path = folder.isEmpty() ? fileName : folder + "/" + fileName;
        String file = frontMatter(preset, post, now) + "\n" + (post.markdown() == null ? "" : post.markdown().strip()) + "\n";
        String pattern = creds.setting("postUrl", null);
        String url = pattern == null ? null : pattern
                .replace("{slug}", slug)
                .replace("{yyyy}", String.format("%04d", now.getYear()))
                .replace("{mm}", String.format("%02d", now.getMonthValue()))
                .replace("{dd}", String.format("%02d", now.getDayOfMonth()));
        return new Plan(path, slug, file, url);
    }

    static String slugFor(String title, Preset preset, ZonedDateTime now) {
        String base = Normalizer.normalize(title == null ? "" : title, Normalizer.Form.NFKD)
                .replaceAll("\\p{M}", "")
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("^-+|-+$", "");
        if (base.isEmpty()) base = "post";
        if (base.length() > 60) base = base.substring(0, 60).replaceAll("-+$", "");
        if (preset == Preset.ZENN) {
            // Zenn slugs must be 12–50 characters of a-z, 0-9, '-' and '_'.
            if (base.length() > 50) base = base.substring(0, 50).replaceAll("-+$", "");
            if (base.length() < 12) base = base + "-" + now.format(DateTimeFormatter.ofPattern("yyyyMMdd"));
        }
        return base;
    }

    static String frontMatter(Preset preset, MarkdownFileContent post, ZonedDateTime now) {
        List<String> tags = post.tags() == null ? List.of() : post.tags();
        StringBuilder y = new StringBuilder("---\n");
        String desc = post.description() == null || post.description().isBlank() ? null : post.description();
        switch (preset) {
            case HUGO -> {
                y.append("title: ").append(q(post.title())).append('\n');
                y.append("date: ").append(now.format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)).append('\n');
                y.append("tags: ").append(list(tags)).append('\n');
                if (desc != null) y.append("description: ").append(q(desc)).append('\n');
                if (post.coverImageUrl() != null) y.append("images: ").append(list(List.of(post.coverImageUrl()))).append('\n');
                y.append("draft: false\n");
            }
            case JEKYLL -> {
                y.append("layout: post\n");
                y.append("title: ").append(q(post.title())).append('\n');
                y.append("date: ").append(now.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss Z"))).append('\n');
                y.append("tags: ").append(list(tags)).append('\n');
                if (desc != null) y.append("description: ").append(q(desc)).append('\n');
                if (post.coverImageUrl() != null) y.append("image: ").append(q(post.coverImageUrl())).append('\n');
            }
            case ASTRO -> {
                y.append("title: ").append(q(post.title())).append('\n');
                y.append("description: ").append(q(desc == null ? "" : desc)).append('\n');
                y.append("pubDate: ").append(now.format(DateTimeFormatter.ISO_LOCAL_DATE)).append('\n');
                y.append("tags: ").append(list(tags)).append('\n');
                if (post.coverImageUrl() != null) y.append("heroImage: ").append(q(post.coverImageUrl())).append('\n');
            }
            case ZENN -> {
                List<String> topics = tags.stream()
                        .map(t -> t.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", ""))
                        .filter(t -> !t.isEmpty()).distinct().limit(5).collect(Collectors.toList());
                y.append("title: ").append(q(post.title())).append('\n');
                y.append("emoji: \"📝\"\n");
                y.append("type: \"tech\"\n");
                y.append("topics: ").append(list(topics)).append('\n');
                y.append("published: true\n");
            }
        }
        return y.append("---\n").toString();
    }

    /** A YAML double-quoted string. */
    static String q(String s) {
        String v = s == null ? "" : s;
        return "\"" + v.replace("\\", "\\\\").replace("\"", "\\\"").replace("\r", "").replace("\n", "\\n") + "\"";
    }

    private static String list(List<String> items) {
        return items.stream().map(GitHubPublisher::q).collect(Collectors.joining(", ", "[", "]"));
    }

    private HttpResponse<String> send(HttpRequest.Builder req, String token) throws java.io.IOException, InterruptedException {
        return http.send(req.timeout(Duration.ofSeconds(20))
                .header("Authorization", "Bearer " + token.trim())
                .header("Accept", "application/vnd.github+json")
                .header("X-GitHub-Api-Version", "2022-11-28")
                .header("User-Agent", "Echo-Publisher")
                .build(), HttpResponse.BodyHandlers.ofString());
    }

    private String errorFor(HttpResponse<String> res, String repo, String branch) {
        String message = "";
        try { message = mapper.readTree(res.body()).path("message").asText(""); } catch (Exception ignored) { /* not JSON */ }
        return switch (res.statusCode()) {
            case 401 -> "GitHub didn't accept this token. Create a new one and paste it on the Connections page.";
            case 403 -> "This token can't write to " + repo + ". Give it Contents: Read and write on that repository.";
            case 404 -> "GitHub couldn't find " + repo + " (branch " + branch + "), or the token can't see it.";
            case 409, 422 -> "GitHub refused the file" + (message.isBlank() ? "." : ": " + message);
            default -> "GitHub answered with an error (" + res.statusCode() + ")" + (message.isBlank() ? "." : ": " + message);
        };
    }

    private static String encodePath(String path) {
        return Arrays.stream(path.split("/")).map(GitHubPublisher::enc).collect(Collectors.joining("/"));
    }

    private static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private static String trimSlashes(String s) {
        return s == null ? "" : s.trim().replaceAll("^/+|/+$", "");
    }

    private static String oneLine(String s) {
        return s == null || s.isBlank() ? "Untitled" : s.replaceAll("\\s+", " ").trim();
    }

    private static PublishResult fail(String message) {
        return new PublishResult(false, null, null, null, message, 0);
    }
}
