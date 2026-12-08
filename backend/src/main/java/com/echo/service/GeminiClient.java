package com.echo.service;

import com.echo.exception.AiException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.time.Duration;
import java.util.List;
import java.util.Map;

/** Thin Gemini REST client: timeouts, key in a header (not the URL), real errors instead of fake results. */
@Component
public class GeminiClient {

    private static final Logger log = LoggerFactory.getLogger(GeminiClient.class);
    static final String DEFAULT_BASE = "https://generativelanguage.googleapis.com/v1beta/models/";

    private final String apiKey;
    private final String model;
    private final String base;
    /** Optional thinking budget; 0 turns "thinking" off on models that allow it (faster answers). */
    private final Integer thinkingBudget;
    private final RestClient restClient;
    private final ObjectMapper objectMapper = new ObjectMapper();

    @org.springframework.beans.factory.annotation.Autowired
    public GeminiClient(@Value("${echo.gemini.api-key:}") String apiKey,
                        @Value("${echo.gemini.model:gemini-2.5-flash}") String model,
                        @Value("${echo.gemini.timeout-seconds:90}") int timeoutSeconds,
                        @Value("${echo.gemini.thinking-budget:}") String thinkingBudget) {
        this(apiKey, model, DEFAULT_BASE, Duration.ofSeconds(Math.max(5, timeoutSeconds)), parseBudget(thinkingBudget));
    }

    GeminiClient(String apiKey, String model, String base, Duration readTimeout, Integer thinkingBudget) {
        this.apiKey = apiKey;
        this.model = model == null || model.isBlank() ? "gemini-2.5-flash" : model.trim();
        this.base = base;
        this.thinkingBudget = thinkingBudget;
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(10));
        factory.setReadTimeout(readTimeout);
        this.restClient = RestClient.builder().requestFactory(factory).build();
    }

    private static Integer parseBudget(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try { return Integer.parseInt(raw.trim()); } catch (NumberFormatException e) { return null; }
    }

    public boolean isConfigured() {
        return apiKey != null && !apiKey.isBlank();
    }

    /**
     * @param responseSchema if non-null, the model is forced to return JSON matching this schema
     */
    public String generate(String systemInstruction, String userText, double temperature,
                           int maxOutputTokens, Map<String, Object> responseSchema) {
        if (!isConfigured()) {
            throw new AiException(HttpStatus.SERVICE_UNAVAILABLE,
                    "The AI assistant isn't set up yet. Add GEMINI_API_KEY to the server configuration.");
        }
        Map<String, Object> generationConfig = new java.util.HashMap<>();
        generationConfig.put("temperature", temperature);
        generationConfig.put("maxOutputTokens", maxOutputTokens);
        if (responseSchema != null) {
            generationConfig.put("responseMimeType", "application/json");
            generationConfig.put("responseSchema", responseSchema);
        }
        if (thinkingBudget != null) {
            generationConfig.put("thinkingConfig", Map.of("thinkingBudget", thinkingBudget));
        }
        Map<String, Object> body = Map.of(
                "systemInstruction", Map.of("parts", List.of(Map.of("text", systemInstruction))),
                "contents", List.of(Map.of("role", "user", "parts", List.of(Map.of("text", userText)))),
                "generationConfig", generationConfig);

        String response;
        long started = System.nanoTime();
        try {
            response = restClient.post()
                    .uri(base + model + ":generateContent")
                    .header("x-goog-api-key", apiKey)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(String.class);
        } catch (HttpStatusCodeException e) {
            log.warn("Gemini returned {}: {}", e.getStatusCode(), e.getResponseBodyAsString());
            if (e.getStatusCode().value() == 429) {
                throw new AiException(HttpStatus.TOO_MANY_REQUESTS, "The AI service is busy right now. Try again in a minute.");
            }
            throw new AiException(HttpStatus.BAD_GATEWAY, messageFor(e.getStatusCode().value(), e.getResponseBodyAsString(), model));
        } catch (ResourceAccessException e) {
            log.warn("Gemini unreachable after {} ms: {}", elapsedMs(started), e.getMessage());
            throw timeoutOr(e, new AiException(HttpStatus.GATEWAY_TIMEOUT, "The AI service didn't respond in time. Please try again."));
        } catch (RestClientException e) {
            // A read timeout while reading the answer arrives here rather than as ResourceAccessException.
            log.warn("Gemini call failed after {} ms: {}", elapsedMs(started), e.getMessage());
            throw timeoutOr(e, new AiException(HttpStatus.BAD_GATEWAY, "Couldn't read the AI service's answer. Please try again."));
        }
        log.info("Gemini {} answered in {} ms", model, elapsedMs(started));
        return extractText(response);
    }

    private static long elapsedMs(long startedNanos) {
        return (System.nanoTime() - startedNanos) / 1_000_000;
    }

    /** A timeout anywhere in the cause chain gets a message that says what to do about it. */
    static AiException timeoutOr(Throwable e, AiException fallback) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof java.net.SocketTimeoutException || t instanceof java.net.http.HttpTimeoutException) {
                return new AiException(HttpStatus.GATEWAY_TIMEOUT,
                        "The AI took too long to answer. Try again, or set GEMINI_MODEL to a faster model (a Flash-Lite model is quickest).");
            }
        }
        return fallback;
    }

    /**
     * Turns Google's error answer into a message that says what to fix. Google's own text is
     * included (shortened) when there is no more specific advice.
     */
    static String messageFor(int status, String body, String model) {
        String message = "";
        String googleStatus = "";
        StringBuilder reasons = new StringBuilder();
        try {
            JsonNode error = new ObjectMapper().readTree(body == null ? "" : body).path("error");
            message = error.path("message").asText("");
            googleStatus = error.path("status").asText("");
            error.path("details").forEach(d -> reasons.append(d.path("reason").asText("")).append(' '));
        } catch (Exception ignored) {
            // Not JSON: fall back to the status code alone.
        }
        String lower = message.toLowerCase(java.util.Locale.ROOT);
        String shortMessage = message.length() > 200 ? message.substring(0, 200) + "…" : message;

        if (lower.contains("location is not supported")) {
            return "Google's Gemini API isn't available in the region where the server runs. "
                    + "Host the backend in a supported region (for example a US region).";
        }
        if (reasons.toString().contains("API_KEY_INVALID") || lower.contains("api key not valid")) {
            return "The Gemini API key isn't valid. Create a new key in Google AI Studio and set GEMINI_API_KEY.";
        }
        if (status == 404) {
            return "The AI model '" + model + "' doesn't exist for this key. Set GEMINI_MODEL to a current model name.";
        }
        if (status == 403 || "PERMISSION_DENIED".equals(googleStatus)) {
            return "Google refused the Gemini API key (403)" + (shortMessage.isBlank() ? "." : ": " + shortMessage);
        }
        if (status == 400) {
            return "The AI service rejected the request" + (shortMessage.isBlank() ? "." : ": " + shortMessage);
        }
        return "The AI service had a problem. Please try again.";
    }

    String extractText(String response) {
        try {
            JsonNode root = objectMapper.readTree(response);
            String blocked = root.path("promptFeedback").path("blockReason").asText("");
            if (!blocked.isEmpty()) {
                throw new AiException(HttpStatus.UNPROCESSABLE_ENTITY, "The AI declined to process this text.");
            }
            JsonNode candidate = root.path("candidates").path(0);
            String finish = candidate.path("finishReason").asText("");
            if ("SAFETY".equals(finish) || "RECITATION".equals(finish)) {
                throw new AiException(HttpStatus.UNPROCESSABLE_ENTITY, "The AI declined to process this text.");
            }
            String text = candidate.path("content").path("parts").path(0).path("text").asText("");
            if (text.isBlank()) {
                throw new AiException(HttpStatus.BAD_GATEWAY, "The AI returned an empty answer. Please try again.");
            }
            if ("MAX_TOKENS".equals(finish)) {
                throw new AiException(HttpStatus.UNPROCESSABLE_ENTITY,
                        "The text is too long for this action. Select a smaller part and try again.");
            }
            return text;
        } catch (AiException e) {
            throw e;
        } catch (Exception e) {
            throw new AiException(HttpStatus.BAD_GATEWAY, "Could not read the AI response.");
        }
    }
}
