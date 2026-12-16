package com.echo.service;

import com.echo.dto.PublishRequest;
import com.echo.model.Post;
import com.echo.platform.common.PublishResult;
import com.echo.repository.PlatformCredentialRepository;
import com.echo.repository.PostRepository;
import com.echo.security.EncryptionService;
import com.mongodb.client.MongoClients;
import org.junit.jupiter.api.Test;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.data.mongodb.repository.support.MongoRepositoryFactory;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;

/** Run with ECHO_TEST_MONGO_PORT set to a disposable local MongoDB instance. */
@EnabledIfEnvironmentVariable(named = "ECHO_TEST_MONGO_PORT", matches = "[0-9]+")
class QueueMongoTest {
    @Test
    void deliverySurvivesWorkerReplacementAndExpiredLeases() {
        try (var client = MongoClients.create("mongodb://127.0.0.1:" + System.getenv("ECHO_TEST_MONGO_PORT"))) {
            var mongo = new MongoTemplate(client, "echo_queue_test_" + UUID.randomUUID());
            try {
                var repo = new MongoRepositoryFactory(mongo).getRepository(PostRepository.class);
                var pub = mock(PlatformPublishService.class);
                when(pub.isSupported(any())).thenReturn(true);
                when(pub.deliver(eq("github"), any(), any())).thenReturn(PublishResult.httpFailure(503, "retry"),
                        new PublishResult(true, "id", "https://example.com/post", null, null, 0));
                when(pub.deliver(eq("devto"), any(), any())).thenReturn(PublishResult.httpFailure(401,"bad"));
                java.util.function.Supplier<PostService> restart = () -> new PostService(repo, mock(VersionService.class),
                        pub, mongo, List.of(), mock(PlatformCredentialsProvider.class),
                        mock(PlatformCredentialRepository.class), new EncryptionService("test"));
                var post = repo.save(Post.builder().userId("writer").title("title").bodyMarkdown("content")
                        .status("DRAFT").platforms(Map.of()).updatedAt(LocalDateTime.now()).build());
                var request = new PublishRequest(Set.of("github","devto"),null,null,null);
                restart.get().publish("writer", post.id(), request);
                assertThrows(IllegalArgumentException.class, () -> restart.get().publish("writer", post.id(), request));
                assertTrue(restart.get().deliverNext());
                assertFalse(restart.get().deliverNext());
                mongo.updateFirst(new Query(), new Update().set("delivery.due", LocalDateTime.now().minusMinutes(1)), Post.class);
                assertTrue(restart.get().deliverNext());
                assertTrue(restart.get().deliverNext());
                Post done = repo.findById(post.id()).orElseThrow();
                assertEquals("PARTIALLY_PUBLISHED", done.status());
                assertEquals(done.status(), restart.get().delivery("writer", post.id()).status());
                assertThrows(com.echo.exception.ResourceNotFoundException.class,
                        () -> restart.get().delivery("someone-else", post.id()));
                assertEquals("https://example.com/post", done.canonicalUrl());
                assertNull(done.delivery());
                restart.get().publish("writer", post.id(), request);
                assertEquals(List.of("devto"), repo.findById(post.id()).get().delivery().remaining());
                mongo.updateFirst(new Query(), new Update().set("delivery.due", LocalDateTime.now().minusMinutes(1))
                        .set("platforms.devto.status","PENDING").set("delivery.lease","dead"), Post.class);
                assertTrue(restart.get().deliverNext());
                verify(pub,times(1)).deliver(eq("devto"), any(), any());
                assertTrue(repo.findById(post.id()).get().platforms().get("devto").error().contains("interrupted"));
                Post scheduled = repo.save(Post.builder().userId("writer").title("scheduled").bodyMarkdown("first")
                        .status("SCHEDULED").scheduledPlatforms(Set.of("github")).scheduledAt(LocalDateTime.now().minusMinutes(1))
                        .platforms(Map.of()).build());
                restart.get().publishScheduled(scheduled);
                restart.get().publishScheduled(scheduled);
                assertEquals("QUEUED", repo.findById(scheduled.id()).get().status());
                assertTrue(restart.get().deliverNext());
                assertFalse(restart.get().deliverNext());
                assertEquals("PUBLISHED", repo.findById(scheduled.id()).get().status());
            } finally {
                mongo.getDb().drop();
            }
        }
    }
}
