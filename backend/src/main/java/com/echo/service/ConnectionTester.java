package com.echo.service;

import com.echo.platform.common.PlatformCredentials;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Locale;

/**
 * Checks that a platform key works by making one cheap, read-only call ("who am I?") to the
 * platform. Used by the Connections page so people learn a key is wrong before they publish.
 */
@Service
public class ConnectionTester {

    /** ok=false with a human-readable message; account is the platform username when ok. */
    public record Result(boolean ok, String account, String message) {
        static Result ok(String account) { return new Result(true, account, null); }
        static Result fail(String message) { return new Result(false, null, message); }
    }

    private final HttpClient http;
    private final ObjectMapper mapper = new ObjectMapper();
    private final String devtoBase;
    private final String hashnodeBase;

    public ConnectionTester(@Value("${echo.platforms.devto.base-url:https://dev.to}") String devtoBase,
                            @Value("${echo.platforms.hashnode.base-url:https://gql.hashnode.com}") String hashnodeBase) {
        this.devtoBase = devtoBase;
        this.hashnodeBase = hashnodeBase;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8)).build();
    }

    public boolean supports(String platform) {
        return "devto".equals(platform) || "hashnode".equals(platform);
    }

    public Result test(String platform, PlatformCredentials creds) {
        try {
            return switch (platform) {
                case "devto" -> testDevto(creds);
                case "hashnode" -> testHashnode(creds);
                default -> Result.fail("Testing isn't available for this platform yet.");
            };
        } catch (java.net.http.HttpTimeoutException e) {
            return Result.fail("The platform took too long to answer. Try again in a moment.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Result.fail("The test was interrupted. Try again.");
        } catch (Exception e) {
            return Result.fail("Couldn't reach the platform. Try again in a moment.");
        }
    }

    private Result testDevto(PlatformCredentials creds) throws Exception {
        String key = creds == null ? null : creds.apiKey();
        if (key == null || key.isBlank()) return Result.fail("Paste your Dev.to API key first.");
        HttpRequest req = HttpRequest.newBuilder(URI.create(devtoBase + "/api/users/me"))
                .timeout(Duration.ofSeconds(10))
                .header("api-key", key.trim())
                .header("Accept", "application/vnd.forem.api-v1+json")
                .GET().build();
        HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (res.statusCode() == 401 || res.statusCode() == 403) {
            return Result.fail("Dev.to didn't accept this API key. Generate a new one and paste it again.");
        }
        if (res.statusCode() / 100 != 2) return Result.fail("Dev.to answered with an error (" + res.statusCode() + "). Try again later.");
        String user = mapper.readTree(res.body()).path("username").asText("");
        return Result.ok(user.isBlank() ? null : "@" + user);
    }

    private Result testHashnode(PlatformCredentials creds) throws Exception {
        String token = creds == null ? null : creds.accessToken();
        if (token == null || token.isBlank()) return Result.fail("Paste your Hashnode token first.");
        String body = "{\"query\":\"query { me { username } }\"}";
        HttpRequest req = HttpRequest.newBuilder(URI.create(hashnodeBase))
                .timeout(Duration.ofSeconds(10))
                .header("Content-Type", "application/json")
                .header("Authorization", token.trim())
                .POST(HttpRequest.BodyPublishers.ofString(body)).build();
        HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
        JsonNode root = res.body() == null || res.body().isBlank() ? mapper.createObjectNode() : mapper.readTree(res.body());
        String error = root.path("errors").path(0).path("message").asText("");
        if (!error.isBlank() || res.statusCode() / 100 != 2) {
            String lower = error.toLowerCase(Locale.ROOT);
            if (lower.contains("pro")) {
                return Result.fail("Hashnode needs a Pro plan on your blog for API access.");
            }
            if (res.statusCode() == 401 || lower.contains("unauth") || lower.contains("invalid")) {
                return Result.fail("Hashnode didn't accept this token. Generate a new one and paste it again.");
            }
            return Result.fail(error.isBlank() ? "Hashnode answered with an error (" + res.statusCode() + ")." : "Hashnode: " + error);
        }
        String user = root.path("data").path("me").path("username").asText("");
        return Result.ok(user.isBlank() ? null : "@" + user);
    }
}
