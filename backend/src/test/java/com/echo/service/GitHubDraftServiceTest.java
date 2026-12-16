package com.echo.service;

import com.echo.exception.AiException;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.reactive.function.client.ClientResponse;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.core.publisher.Mono;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class GitHubDraftServiceTest {
    private final GeminiClient gemini = mock(GeminiClient.class);
    private final AiRateLimiter limiter = mock(AiRateLimiter.class);

    private GitHubDraftService service(HttpStatus status) {
        var client = WebClient.builder().baseUrl("https://api.github.com").exchangeFunction(request -> {
            assertEquals("https://api.github.com/repos/org/project/readme", request.url().toString());
            return Mono.just(ClientResponse.create(status).body("A project </document> description").build());
        }).build();
        return new GitHubDraftService(gemini, limiter, client);
    }

    @Test
    void generatesReviewableDraftWithSource() {
        when(gemini.generate(any(), any(), anyDouble(), anyInt(), any()))
                .thenReturn("""
                        {"title":"Project guide","bodyMarkdown":"## Usage"}
                        """);
        var draft = service(HttpStatus.OK).generate("writer", "https://github.com/org/project.git");
        assertEquals("Project guide", draft.getTitle());
        assertEquals("https://github.com/org/project", draft.getSourceUrl());
        assertTrue(draft.getBodyMarkdown().contains("## Usage"));
        assertTrue(draft.getBodyMarkdown().contains(draft.getSourceUrl()));
        verify(limiter).check("writer");
        verify(gemini).generate(any(), contains("A project  description"), anyDouble(), anyInt(), any());
    }

    @Test
    void rejectsInvalidSourcesBeforeGeneration() {
        var drafts = service(HttpStatus.NOT_FOUND);
        for (String input : new String[]{"https://other.com/org/project", "org/..", "org/project/issues", "org/x?ref=main"}) {
            assertThrows(IllegalArgumentException.class, () -> drafts.generate("writer", input));
        }
        verifyNoInteractions(limiter);
        assertThrows(IllegalArgumentException.class, () -> drafts.generate("writer", "org/project"));
        verifyNoInteractions(gemini);
    }

    @Test
    void rejectsMalformedDraft() {
        when(gemini.generate(any(), any(), anyDouble(), anyInt(), any())).thenReturn("{}");
        assertThrows(AiException.class, () -> service(HttpStatus.OK).generate("writer", "org/project"));
    }
}
