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
import com.echo.model.Delivery;
import com.echo.model.PlatformStatus;
import com.echo.platform.common.PublishResult;
import com.mongodb.client.result.UpdateResult;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.bson.Document;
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
        when(mongo.updateFirst(any(Query.class), any(Update.class), eq(Post.class)))
                .thenReturn(UpdateResult.acknowledged(1, 1L, null));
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

    private Delivery queue(String canonical) {
        stubPost(canonical);
        service.publish("u1", "p1", request("devto", "github"));
        ArgumentCaptor<Update> update = ArgumentCaptor.forClass(Update.class);
        verify(mongo).updateFirst(any(Query.class), update.capture(), eq(Post.class));
        Document fields = update.getValue().getUpdateObject().get("$set", Document.class);
        assertThat(fields.getString("status")).isEqualTo("QUEUED");
        verify(publishService, never()).deliver(any(), any(), any());
        Delivery batch = fields.get("delivery", Delivery.class);
        assertThat(batch.remaining()).containsExactly("github", "devto");
        return batch;
    }

    private Document process(Delivery batch, PlatformStatus previous, PublishResult result) {
        Post claimed = Post.builder().id("p1").userId("u1").delivery(batch)
                .platforms(Map.of("github", previous)).build();
        when(mongo.findAndModify(any(Query.class), any(Update.class), any(FindAndModifyOptions.class), eq(Post.class)))
                .thenReturn(claimed);
        when(publishService.deliver(eq("github"), any(), any())).thenReturn(result);
        assertThat(service.deliverNext()).isTrue();
        ArgumentCaptor<Update> updates = ArgumentCaptor.forClass(Update.class);
        verify(mongo, atLeastOnce()).updateFirst(any(Query.class), updates.capture(), eq(Post.class));
        return updates.getValue().getUpdateObject().get("$set", Document.class);
    }

    private static final PlatformStatus QUEUED = new PlatformStatus(
            PlatformStatus.PlatformPublishStatus.QUEUED, null, null, null, null, null);

    @Test
    void blogIsPublishedFirstAndBecomesTheCanonicalForTheOthers() {
        Document fields = process(queue(null), QUEUED,
                new PublishResult(true, "id", "https://asha.dev/t", null, null, 0));
        assertThat(fields.get("canonicalUrl")).isEqualTo("https://asha.dev/t");
        assertThat(fields.get("delivery.canonicalUrl")).isEqualTo("https://asha.dev/t");
        assertThat(fields.get("delivery.remaining")).isEqualTo(List.of("devto"));
    }

    @Test
    void anExistingCanonicalUrlIsKept() {
        Document fields = process(queue("https://elsewhere.dev/t"), QUEUED,
                new PublishResult(true, "id", "https://asha.dev/t", null, null, 0));
        assertThat(fields).doesNotContainKeys("canonicalUrl", "delivery.canonicalUrl");
        ArgumentCaptor<ParsedPost> parsed = ArgumentCaptor.forClass(ParsedPost.class);
        verify(publishService).deliver(eq("github"), parsed.capture(), any());
        assertThat(parsed.getValue().canonicalUrl()).isEqualTo("https://elsewhere.dev/t");
    }

    @Test
    void permanentFailureAdvancesWithoutCanonical() {
        Document fields = process(queue(null), QUEUED, PublishResult.httpFailure(401, "Reconnect"));
        assertThat(fields.get("delivery.remaining")).isEqualTo(List.of("devto"));
        assertThat(fields).doesNotContainKey("delivery.canonicalUrl");
    }

    @Test
    void retrySurvivesUntilTheAttemptLimit() {
        Delivery batch = queue(null);
        PublishResult unavailable = PublishResult.httpFailure(503, "Unavailable");
        Document fields = process(batch, QUEUED, unavailable);
        PlatformStatus retry = fields.get("platforms.github", PlatformStatus.class);
        assertThat(retry.nextAttemptAt()).isAfter(batch.due());
        assertThat(retry.attempts()).isOne();
        assertThat(fields.get("delivery.remaining")).isEqualTo(batch.remaining());
        fields = process(batch, fields.get("platforms.github", PlatformStatus.class), unavailable);
        fields = process(batch, fields.get("platforms.github", PlatformStatus.class), unavailable);
        assertThat(fields.get("platforms.github", PlatformStatus.class).status().name()).isEqualTo("FAILED");
        assertThat(fields.get("delivery.remaining")).isEqualTo(List.of("devto"));
    }

    @Test
    void interruptedSendRequiresVerificationBeforeAnotherAttempt() {
        var pending = new PlatformStatus(PlatformStatus.PlatformPublishStatus.PENDING, null, null, null, null, null);
        Document fields = process(queue(null), pending, null);
        verify(publishService, never()).deliver(any(), any(), any());
        assertThat(fields.get("platforms.github", PlatformStatus.class).error()).contains("Check the platform");
    }

    @Test
    void manualPlatformsCanBeMarkedAsPosted() {
        stubPost(null);
        service.markManualPosted("u1", "p1", "medium", "https://medium.com/@asha/t-123");


        service.markManualPosted("u1", "p1", "dzone", "  ");
        ArgumentCaptor<Update> updates = ArgumentCaptor.forClass(Update.class);
        verify(mongo, times(2)).updateFirst(any(Query.class), updates.capture(), eq(Post.class));
        Document first = updates.getAllValues().getFirst().getUpdateObject().get("$set", Document.class);
        assertThat(first.getString("status")).isEqualTo("PUBLISHED");
        assertThat(((PlatformStatus) first.get("platforms", Map.class).get("medium")).url())
                .isEqualTo("https://medium.com/@asha/t-123");
        Document last = updates.getValue().getUpdateObject().get("$set", Document.class);
        assertThat(((PlatformStatus) last.get("platforms", Map.class).get("dzone")).url()).isNull();
    }

    @Test
    void markingRejectsApiPlatformsAndBadLinks() {
        stubPost(null);
        assertThatThrownBy(() -> service.markManualPosted("u1", "p1", "devto", null)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.markManualPosted("u1", "p1", "medium", "javascript:alert(1)"))
                .hasMessageContaining("https://");
        verifyNoInteractions(mongo);
        assertThat(Set.of("medium", "hackernoon", "dzone")).isEqualTo(PostService.MANUAL_KEYS);
    }
}
