package com.echo.service;

import com.echo.exception.AiException;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Google's error answers become messages that say what to fix. */
class GeminiClientTest {

    private static String msg(int status, String body) {
        return GeminiClient.messageFor(status, body, "gemini-x-flash");
    }

    @Test
    void unsupportedServerLocation() {
        String body = """
                {"error":{"code":400,"message":"User location is not supported for the API use.","status":"FAILED_PRECONDITION"}}""";
        assertThat(msg(400, body)).contains("isn't available in the region where the server runs");
    }

    @Test
    void invalidApiKey() {
        String body = """
                {"error":{"code":400,"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT",
                 "details":[{"@type":"type.googleapis.com/google.rpc.ErrorInfo","reason":"API_KEY_INVALID","domain":"googleapis.com"}]}}""";
        assertThat(msg(400, body)).contains("API key isn't valid").contains("GEMINI_API_KEY");
    }

    @Test
    void permissionDeniedIncludesGooglesReason() {
        String body = """
                {"error":{"code":403,"message":"Generative Language API has not been used in project 123 before or it is disabled.","status":"PERMISSION_DENIED"}}""";
        assertThat(msg(403, body)).startsWith("Google refused the Gemini API key (403)").contains("has not been used in project");
    }

    @Test
    void unknownModel() {
        String body = """
                {"error":{"code":404,"message":"models/gemini-x-flash is not found for API version v1beta","status":"NOT_FOUND"}}""";
        assertThat(msg(404, body)).contains("'gemini-x-flash'").contains("GEMINI_MODEL");
    }

    @Test
    void otherBadRequestsShowGooglesMessageShortened() {
        String longMessage = "x".repeat(500);
        String body = "{\"error\":{\"code\":400,\"message\":\"" + longMessage + "\",\"status\":\"INVALID_ARGUMENT\"}}";
        String m = msg(400, body);
        assertThat(m).startsWith("The AI service rejected the request: ");
        assertThat(m.length()).isLessThan(260);
    }

    @Test
    void nonJsonBodiesStillGiveAUsefulMessage() {
        assertThat(msg(400, "<html>Bad Request</html>")).isEqualTo("The AI service rejected the request.");
        assertThat(msg(500, "oops")).isEqualTo("The AI service had a problem. Please try again.");
    }

    // ── Calls against a local fake Gemini ───────────────────────────────────

    private static final String OK = "{\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"Hello there\"}]},\"finishReason\":\"STOP\"}]}";

    private static HttpServer server(long delayMs, AtomicReference<String> seenBody) throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", ex -> {
            seenBody.set(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            try { Thread.sleep(delayMs); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
            byte[] out = OK.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            try { ex.sendResponseHeaders(200, out.length); ex.getResponseBody().write(out); } catch (java.io.IOException ignored) { /* client gave up */ }
            ex.close();
        });
        server.start();
        return server;
    }

    private static String base(HttpServer s) { return "http://127.0.0.1:" + s.getAddress().getPort() + "/"; }

    @Test
    void slowAnswersBecomeAClearTimeoutError() throws Exception {
        HttpServer s = server(2500, new AtomicReference<>());
        try {
            GeminiClient client = new GeminiClient("key", "m", base(s), Duration.ofSeconds(1), null);
            assertThatThrownBy(() -> client.generate("sys", "hi", 0.2, 100, null))
                    .isInstanceOf(AiException.class)
                    .hasMessageContaining("took too long")
                    .satisfies(e -> assertThat(((AiException) e).status().value()).isEqualTo(504));
        } finally { s.stop(0); }
    }

    @Test
    void thinkingBudgetIsSentOnlyWhenConfigured() throws Exception {
        AtomicReference<String> body = new AtomicReference<>();
        HttpServer s = server(0, body);
        try {
            assertThat(new GeminiClient("key", "m", base(s), Duration.ofSeconds(5), 0).generate("sys", "hi", 0.2, 100, null))
                    .isEqualTo("Hello there");
            assertThat(body.get()).contains("\"thinkingConfig\":{\"thinkingBudget\":0}");

            new GeminiClient("key", "m", base(s), Duration.ofSeconds(5), null).generate("sys", "hi", 0.2, 100, null);
            assertThat(body.get()).doesNotContain("thinkingConfig");
        } finally { s.stop(0); }
    }
}
