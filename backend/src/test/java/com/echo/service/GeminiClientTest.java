package com.echo.service;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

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
}
