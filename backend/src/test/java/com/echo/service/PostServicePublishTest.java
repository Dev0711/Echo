package com.echo.service;

import com.echo.dto.PublishRequest;
import com.echo.model.Post;
import com.echo.platform.common.ParsedPost;
import com.echo.repository.PlatformCredentialRepository;
import com.echo.repository.PostRepository;
import com.echo.security.EncryptionService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;

import java.time.LocalDateTime;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class PostServicePublishTest {

    private PostRepository posts;
    private PlatformPublishService publishService;
    private MongoTemplate mongo;
    private PostService service;

    @BeforeEach
    void setUp() {
        posts = mock(PostRepository.class);
        publishService = mock(PlatformPublishService.class);
        mongo = mock(MongoTemplate.class);
        PlatformCredentialRepository creds = mock(PlatformCredentialRepository.class);
        when(creds.findByUserIdAndPlatform(any(), any())).thenReturn(Optional.empty());
        when(publishService.isSupported(any())).thenReturn(true);
        service = new PostService(posts, mock(VersionService.class), publishService, mongo, List.of(),
                mock(PlatformCredentialsProvider.class), creds, mock(EncryptionService.class));
    }

    private void stubPost(String canonical) {
        Post post = Post.builder().id("p1").userId("u1").title("T").bodyMarkdown("Body").tags(List.of("java"))
                .status("DRAFT").canonicalUrl(canonical).platforms(Map.of()).createdAt(LocalDateTime.now()).build();
        when(posts.findByIdAndUserId("p1", "u1")).thenReturn(Optional.of(post));
    }

    private static PublishRequest request(String... platforms) {
        return new PublishRequest(new LinkedHashSet<>(List.of(platforms)), null, null, null);
    }

    @Test
    void blogIsPublishedFirstAndBecomesTheCanonicalForTheOthers() {
        stubPost(null);
        when(publishService.publishNow(eq("p1"), eq("github"), any(), any())).thenReturn("https://asha.dev/blog/t");

        service.publish("u1", "p1", request("devto", "github"));

        InOrder order = inOrder(publishService);
        order.verify(publishService).publishNow(eq("p1"), eq("github"), any(), any());
        ArgumentCaptor<ParsedPost> parsed = ArgumentCaptor.forClass(ParsedPost.class);
        order.verify(publishService).publish(eq("p1"), eq("devto"), parsed.capture(), any());
        assertThat(parsed.getValue().canonicalUrl()).isEqualTo("https://asha.dev/blog/t");

        ArgumentCaptor<Update> updates = ArgumentCaptor.forClass(Update.class);
        verify(mongo, atLeastOnce()).updateFirst(any(Query.class), updates.capture(), eq(Post.class));
        assertThat(updates.getAllValues()).anyMatch(u -> "https://asha.dev/blog/t".equals(u.getUpdateObject().get("$set", org.bson.Document.class).get("canonicalUrl")));
    }

    @Test
    void anExistingCanonicalUrlIsKept() {
        stubPost("https://elsewhere.dev/t");
        when(publishService.publishNow(any(), any(), any(), any())).thenReturn("https://asha.dev/blog/t");

        service.publish("u1", "p1", request("github", "hashnode"));

        ArgumentCaptor<ParsedPost> parsed = ArgumentCaptor.forClass(ParsedPost.class);
        verify(publishService).publish(eq("p1"), eq("hashnode"), parsed.capture(), any());
        assertThat(parsed.getValue().canonicalUrl()).isEqualTo("https://elsewhere.dev/t");
    }

    @Test
    void ifTheBlogFailsTheOthersStillPublishWithoutACanonical() {
        stubPost(null);
        when(publishService.publishNow(any(), any(), any(), any())).thenReturn(null);

        service.publish("u1", "p1", request("github", "devto"));

        ArgumentCaptor<ParsedPost> parsed = ArgumentCaptor.forClass(ParsedPost.class);
        verify(publishService).publish(eq("p1"), eq("devto"), parsed.capture(), any());
        assertThat(parsed.getValue().canonicalUrl()).isNull();
    }

    @Test
    void manualPlatformsCanBeMarkedAsPosted() {
        stubPost(null);
        service.markManualPosted("u1", "p1", "medium", "https://medium.com/@asha/t-123");
        verify(publishService).markPostedByHand("p1", "medium", "https://medium.com/@asha/t-123");

        service.markManualPosted("u1", "p1", "dzone", "  ");
        verify(publishService).markPostedByHand("p1", "dzone", null);
    }

    @Test
    void markingRejectsApiPlatformsAndBadLinks() {
        stubPost(null);
        assertThatThrownBy(() -> service.markManualPosted("u1", "p1", "devto", null)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.markManualPosted("u1", "p1", "medium", "javascript:alert(1)"))
                .hasMessageContaining("https://");
        verify(publishService, never()).markPostedByHand(any(), any(), any());
        assertThat(Set.of("medium", "hackernoon", "dzone")).isEqualTo(PostService.MANUAL_KEYS);
    }
}
