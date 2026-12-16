package com.echo.service;

import com.echo.dto.PlatformCredentialsDto;
import com.echo.dto.DeliveryResponse;
import com.echo.dto.PlatformStatusResponse;
import com.echo.model.Delivery;
import com.echo.platform.common.PublishResult;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.domain.Sort;
import java.util.UUID;
import java.util.function.UnaryOperator;
import com.echo.dto.PostAutosaveRequest;
import com.echo.dto.PostCreateRequest;
import com.echo.dto.PostResponse;
import com.echo.dto.PostSummaryResponse;
import com.echo.dto.PreviewResponse;
import com.echo.dto.PublishRequest;
import com.echo.dto.VersionSummary;
import com.echo.exception.ResourceNotFoundException;
import com.echo.model.PlatformStatus;
import com.echo.model.PlatformStatus.PlatformPublishStatus;
import com.echo.model.Post;
import com.echo.model.PostVersion;
import com.echo.model.PostVersion.Reason;
import com.echo.platform.common.FormattedContent;
import com.echo.platform.common.ParsedPost;
import com.echo.platform.common.PlatformCredentials;
import com.echo.platform.common.PlatformFormatter;
import com.echo.repository.PlatformCredentialRepository;
import com.echo.repository.PostRepository;
import com.echo.security.EncryptionService;
import com.vladsch.flexmark.parser.Parser;
import com.vladsch.flexmark.util.ast.Node;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Post business logic. Every public method is scoped to {@code userId}: a user can only ever see
 * or change their own posts.
 */
@Service
public class PostService {

    private static final Logger log = LoggerFactory.getLogger(PostService.class);
    static final List<String> PLATFORM_KEYS = List.of("github", "devto", "hashnode", "medium", "hackernoon", "dzone", "twitter", "linkedin");
    /** Platforms without a publishing API: the writer posts there and marks it as done. */
    static final Set<String> MANUAL_KEYS = Set.of("medium", "hackernoon", "dzone");

    private final PostRepository postRepository;
    private final VersionService versionService;
    private final PlatformPublishService publishService;
    private final MongoTemplate mongoTemplate;
    private final List<PlatformFormatter> formatters;
    private final PlatformCredentialsProvider credentialsProvider;
    private final PlatformCredentialRepository credentialRepository;
    private final EncryptionService encryptionService;
    private final Parser markdownParser = Parser.builder().build();

    public PostService(PostRepository postRepository,
                       VersionService versionService,
                       PlatformPublishService publishService,
                       MongoTemplate mongoTemplate,
                       List<PlatformFormatter> formatters,
                       PlatformCredentialsProvider credentialsProvider,
                       PlatformCredentialRepository credentialRepository,
                       EncryptionService encryptionService) {
        this.postRepository = postRepository;
        this.versionService = versionService;
        this.publishService = publishService;
        this.mongoTemplate = mongoTemplate;
        this.formatters = formatters;
        this.credentialsProvider = credentialsProvider;
        this.credentialRepository = credentialRepository;
        this.encryptionService = encryptionService;
    }

    // ── Reads ────────────────────────────────────────────────────────────────

    public List<PostResponse> getAllPosts(String userId) {
        return postRepository.findByUserIdOrderByUpdatedAtDesc(userId).stream().map(PostResponse::from).toList();
    }

    public List<PostSummaryResponse> getPostSummaries(String userId) {
        return postRepository.findForSummaryByUserId(userId).stream().map(PostSummaryResponse::from).toList();
    }

    public DeliveryResponse delivery(String userId, String id) {
        Query query = Query.query(Criteria.where("_id").is(id).and("userId").is(userId));
        query.fields().include("status", "platforms", "scheduledAt", "scheduledPlatforms", "canonicalUrl");
        Post post = mongoTemplate.findOne(query, Post.class);
        if (post == null) throw new ResourceNotFoundException("Post", id);
        return new DeliveryResponse(post.status(), PlatformStatusResponse.fromMap(post.platforms()),
                post.scheduledAt(), post.scheduledPlatforms(), post.canonicalUrl());
    }

    public PostResponse getPost(String userId, String id) {
        return PostResponse.from(owned(userId, id));
    }

    // ── Create / autosave / delete ───────────────────────────────────────────

    public PostResponse createPost(String userId, PostCreateRequest request) {
        LocalDateTime now = LocalDateTime.now();
        Map<String, PlatformStatus> platforms = new LinkedHashMap<>();
        for (String key : PLATFORM_KEYS) {
            platforms.put(key, new PlatformStatus(PlatformPublishStatus.NOT_STARTED, null, null, null, null, null));
        }
        Post post = Post.builder()
                .userId(userId)
                .title(request.getTitle() != null ? request.getTitle().trim() : "")
                .bodyMarkdown(request.getBodyMarkdown() != null ? request.getBodyMarkdown() : "")
                .structuredContent(request.getStructuredContent())
                .tags(request.getTags() != null ? request.getTags() : List.of())
                .coverImageUrl(request.getCoverImageUrl())
                .sourceUrl(request.getSourceUrl())
                .status("DRAFT")
                .createdAt(now).updatedAt(now).lastAutosavedAt(now)
                .platforms(platforms)
                .build();
        return PostResponse.from(postRepository.save(post));
    }

    /**
     * Updates the working copy with targeted {@code $set}s (so a concurrent platform-status update is
     * never overwritten) and takes a checkpoint when warranted.
     */
    public PostResponse autosave(String userId, String id, PostAutosaveRequest request) {
        owned(userId, id);
        LocalDateTime now = LocalDateTime.now();
        Update update = new Update()
                .set("bodyMarkdown", request.bodyMarkdown())
                .set("updatedAt", now)
                .set("lastAutosavedAt", now);
        if (request.title() != null) update.set("title", request.title());
        if (request.structuredContent() != null) update.set("structuredContent", request.structuredContent());
        if (request.tags() != null) update.set("tags", request.tags());
        if (request.platformOverrides() != null) update.set("platformOverrides", request.platformOverrides());
        setOrClear(update, "coverImageUrl", request.coverImageUrl());
        setOrClear(update, "metaDescription", request.metaDescription());
        setOrClear(update, "canonicalUrl", request.canonicalUrl());
        setOrClear(update, "seoImageUrl", request.seoImageUrl());
        mongoTemplate.updateFirst(Query.query(Criteria.where("_id").is(id).and("userId").is(userId)), update, Post.class);

        Post saved = owned(userId, id);
        versionService.checkpoint(saved, Reason.AUTO, null);
        return PostResponse.from(saved);
    }

    private static void setOrClear(Update update, String field, String value) {
        if (value == null) return;
        if (value.isBlank()) update.unset(field);
        else update.set(field, value);
    }

    public void deletePost(String userId, String id) {
        Post post = owned(userId, id);
        Query idle = Query.query(Criteria.where("_id").is(post.id()).and("userId").is(userId).and("delivery").is(null));
        if (mongoTemplate.remove(idle, Post.class).getDeletedCount() == 0) {
            throw new IllegalArgumentException("Wait for publishing to finish before deleting this post.");
        }
        versionService.deleteAllFor(post.id());
    }

    // ── Versions ─────────────────────────────────────────────────────────────

    public List<VersionSummary> getVersions(String userId, String postId) {
        owned(userId, postId);
        return versionService.list(postId);
    }

    public PostVersion getVersion(String userId, String postId, String versionId) {
        owned(userId, postId);
        return versionService.get(postId, versionId);
    }

    public PostVersion saveNamedVersion(String userId, String postId, String label) {
        Post post = owned(userId, postId);
        return versionService.checkpoint(post, Reason.MANUAL, label == null || label.isBlank() ? null : label.strip())
                .orElseThrow(() -> new IllegalStateException("Could not create version"));
    }

    public PostVersion updateVersion(String userId, String postId, String versionId, String label, Boolean pinned) {
        owned(userId, postId);
        return versionService.update(postId, versionId, label, pinned);
    }

    /** Checkpoints the current state ("Before restore"), then makes the old version the working copy. */
    public PostResponse restoreVersion(String userId, String postId, String versionId) {
        Post post = owned(userId, postId);
        PostVersion v = versionService.get(postId, versionId);
        versionService.checkpoint(post, Reason.PRE_RESTORE, "Before restore");
        LocalDateTime now = LocalDateTime.now();
        Update update = new Update().set("bodyMarkdown", v.bodyMarkdown() == null ? "" : v.bodyMarkdown())
                .set("updatedAt", now).set("lastAutosavedAt", now);
        if (v.structuredContent() != null) update.set("structuredContent", v.structuredContent());
        else update.unset("structuredContent");
        mongoTemplate.updateFirst(Query.query(Criteria.where("_id").is(postId)), update, Post.class);
        return PostResponse.from(owned(userId, postId));
    }

    /** Called before the AI replaces text, so the user can always get the original back. */
    public void checkpointBeforeAi(String userId, String postId) {
        versionService.checkpoint(owned(userId, postId), Reason.PRE_AI, "Before AI edit");
    }

    // ── Preview ──────────────────────────────────────────────────────────────

    public PreviewResponse preview(String userId, String postId) {
        Post post = owned(userId, postId);
        ParsedPost parsed = parsed(post, post.bodyMarkdown());
        Map<String, FormattedContent> previews = formatters.stream()
                .collect(Collectors.toMap(PlatformFormatter::platformKey, f -> f.format(parsed)));
        return PreviewResponse.from(previews);
    }

    // ── Publish / schedule ───────────────────────────────────────────────────

    public void publish(String userId, String postId, PublishRequest request) {
        Post post = owned(userId, postId);
        Set<String> targets = request.platforms();
        if (targets == null || targets.isEmpty()) {
            throw new IllegalArgumentException("Select at least one platform");
        }
        for (String key : targets) {
            if (!publishService.isSupported(key)) {
                throw new IllegalArgumentException("Publishing to '" + key + "' is not supported");
            }
        }
        LocalDateTime now = LocalDateTime.now();

        if (request.scheduledAt() != null && request.scheduledAt().isAfter(now)) {
            Update update = new Update().set("status", "SCHEDULED").set("scheduledAt", request.scheduledAt())
                    .set("scheduledPlatforms", targets).set("updatedAt", now);
            if (request.platformOverrides() != null) update.set("platformOverrides", request.platformOverrides());
            if (mongoTemplate.updateFirst(unchanged(post), update, Post.class).getMatchedCount() == 0) {
                throw new IllegalArgumentException("Post changed or already publishing. Refresh and try again.");
            }
            versionService.checkpoint(post, Reason.SCHEDULE, "Scheduled");
            return;
        }

        enqueue(post, targets, request.platformOverrides(), request.credentials(), false);
    }

    private Query unchanged(Post post) {
        return Query.query(Criteria.where("_id").is(post.id()).and("delivery").is(null)
                .and("status").is(post.status()).and("updatedAt").is(post.updatedAt())
                .and("scheduledAt").is(post.scheduledAt()));
    }

    /** Cancels a scheduled post and returns it to drafts. */
    public PostResponse unschedule(String userId, String postId) {
        Post post = owned(userId, postId);
        if (!"SCHEDULED".equals(post.status())) return PostResponse.from(post);
        Map<String, PlatformStatus> states = post.platforms() == null ? Map.of() : post.platforms();
        boolean attempted = states.values().stream().anyMatch(s -> s != null &&
                (s.status() == PlatformPublishStatus.PUBLISHED || s.status() == PlatformPublishStatus.FAILED));
        mongoTemplate.updateFirst(unchanged(post),
                new Update().set("status", attempted ? outcome(states) : "DRAFT").unset("scheduledAt").unset("scheduledPlatforms")
                        .set("updatedAt", LocalDateTime.now()), Post.class);
        return PostResponse.from(owned(userId, postId));
    }

    /** Invoked by the scheduler. Atomically claims the post first so two instances cannot both publish it. */
    public void publishScheduled(Post post) {
        Set<String> targets = post.scheduledPlatforms();
        if (targets == null || targets.isEmpty()) {
            // Legacy scheduled posts (before platforms were stored): only publish to connected platforms.
            targets = PLATFORM_KEYS.stream()
                    .filter(k -> credentialRepository.findByUserIdAndPlatform(post.userId(), k)
                            .map(c -> c.connected()).orElse(false))
                    .collect(Collectors.toSet());
        }
        enqueue(post, targets, null, null, true);
    }

    private static Map<String, PlatformCredentialsDto> transform(Map<String, PlatformCredentialsDto> input,
                                                                  UnaryOperator<String> operation) {
        if (input == null) return null;
        Map<String, PlatformCredentialsDto> transformed = new LinkedHashMap<>();
        input.forEach((key, c) -> transformed.put(key, new PlatformCredentialsDto(operation.apply(c.apiKey()),
                operation.apply(c.accessToken()), operation.apply(c.refreshToken()),
                operation.apply(c.clientId()), operation.apply(c.clientSecret()))));
        return transformed;
    }

    private void enqueue(Post post, Set<String> targets, Map<String, String> overrides,
                         Map<String, PlatformCredentialsDto> credentials, boolean scheduled) {
        if (post.delivery() != null) throw new IllegalArgumentException("Publishing is already in progress.");
        List<String> remaining = targets.stream().filter(key -> {
            PlatformStatus state = post.platforms() == null ? null : post.platforms().get(key);
            return state == null || state.status() != PlatformPublishStatus.PUBLISHED;
        }).sorted(java.util.Comparator.comparing(key -> !"github".equals(key))).toList();
        if (remaining.isEmpty() && !scheduled) return;

        LocalDateTime now = LocalDateTime.now();
        Update update = new Update().unset("scheduledAt").unset("scheduledPlatforms").set("updatedAt", now);
        if (overrides != null) update.set("platformOverrides", overrides);
        Map<String, PlatformStatus> states = new LinkedHashMap<>();
        if (post.platforms() != null) states.putAll(post.platforms());
        for (String key : remaining) {
            states.put(key, new PlatformStatus(PlatformPublishStatus.QUEUED, null, null, null, null, null));
        }
        update.set("platforms", states);
        if (remaining.isEmpty()) {
            update.set("status", outcome(states));
        } else {
            Delivery batch = new Delivery(remaining, now, null, post.title(), post.bodyMarkdown(), post.tags(),
                    post.coverImageUrl(), post.canonicalUrl(), post.metaDescription(),
                    overrides == null ? post.platformOverrides() : overrides, transform(credentials, encryptionService::encrypt));
            update.set("delivery", batch).set("status", "QUEUED");
        }
        if (mongoTemplate.updateFirst(unchanged(post), update, Post.class).getMatchedCount() == 0) {
            if (scheduled) return;
            throw new IllegalArgumentException("Post changed. Refresh before publishing.");
        }
        try {
            versionService.checkpoint(post, Reason.PUBLISH, "Queued for publication");
        } catch (RuntimeException e) {
            log.warn("Could not checkpoint queued post {}", post.id(), e);
        }
    }

    static String outcome(Map<String, PlatformStatus> states) {
        boolean live = states.values().stream().anyMatch(s -> s != null && s.status() == PlatformPublishStatus.PUBLISHED);
        boolean failed = states.values().stream().anyMatch(s -> s != null && s.status() == PlatformPublishStatus.FAILED);
        if (!live) return "FAILED";
        return failed ? "PARTIALLY_PUBLISHED" : "PUBLISHED";
    }

    /** The due date doubles as a lease deadline. Only the lease holder can commit a result. */
    public boolean deliverNext() {
        LocalDateTime now = LocalDateTime.now();
        String lease = UUID.randomUUID().toString();
        Query due = Query.query(Criteria.where("delivery.due").lte(now))
                .with(Sort.by("delivery.due"));
        Post post = mongoTemplate.findAndModify(due, new Update().set("delivery.lease", lease)
                .set("delivery.due", now.plusMinutes(3)).set("status", "PUBLISHING"),
                FindAndModifyOptions.options().returnNew(true), Post.class);
        if (post == null) return false;

        Delivery batch = post.delivery();
        String key = batch.remaining().getFirst();
        Query owner = Query.query(Criteria.where("_id").is(post.id()).and("delivery.lease").is(lease));
        PlatformStatus previous = post.platforms().get(key);
        int attempts = previous.attempts() == null ? 0 : previous.attempts();
        PublishResult result;
        if (previous.status() == PlatformPublishStatus.PENDING) {
            // A crash between remote acceptance and our write leaves the outcome unknown.
            result = new PublishResult(false, null, null, null,
                    "Delivery interrupted. Check the platform before retrying.", 0);
        } else {
            attempts++;
            PlatformStatus sending = new PlatformStatus(PlatformPublishStatus.PENDING, null, null, null,
                    null, null, attempts, null);
            if (mongoTemplate.updateFirst(owner, new Update().set("platforms." + key, sending), Post.class)
                    .getMatchedCount() == 0) return true;
            result = send(post, batch, key);
        }
        finish(post, owner, key, attempts, result);
        return true;
    }

    private PublishResult send(Post post, Delivery batch, String key) {
        try {
            String body = batch.overrides() == null ? batch.markdown() : batch.overrides().getOrDefault(key, batch.markdown());
            ParsedPost parsed = new ParsedPost(batch.title(), markdownParser.parse(body == null ? "" : body),
                    batch.tags(), batch.coverImageUrl(), batch.canonicalUrl(), batch.metaDescription());
            PlatformCredentials credentials = resolveCredentials(post.userId(), key,
                    transform(batch.encryptedCredentials(), encryptionService::decrypt));
            return publishService.deliver(key, parsed, credentials);
        } catch (Exception e) {
            log.warn("Delivery to {} for post {} failed ({})", key, post.id(), e.getClass().getSimpleName());
            return PublishResult.transportFailure(e);
        }
    }

    private void finish(Post post, Query owner, String key, int attempts, PublishResult result) {
        LocalDateTime now = LocalDateTime.now();
        boolean retry = result.retryable() && attempts < PlatformPublishService.MAX_ATTEMPTS;
        LocalDateTime next = retry ? now.plusSeconds(attempts == 1 ? 10 : 60) : null;
        PlatformPublishStatus status = result.success() ? PlatformPublishStatus.PUBLISHED
                : retry ? PlatformPublishStatus.RETRYING : PlatformPublishStatus.FAILED;
        PlatformStatus state = new PlatformStatus(status, result.url(), result.platformId(),
                result.success() ? now : null, result.error(), result.threadIds(), attempts, next);
        Update update = new Update().set("platforms." + key, state).set("updatedAt", now);
        Delivery batch = post.delivery();
        List<String> remaining = retry ? batch.remaining() : batch.remaining().subList(1, batch.remaining().size());
        if ("github".equals(key) && result.success() && result.url() != null && !result.url().isBlank()
                && (batch.canonicalUrl() == null || batch.canonicalUrl().isBlank())) {
            if (!remaining.isEmpty()) update.set("delivery.canonicalUrl", result.url());
            if (post.canonicalUrl() == null || post.canonicalUrl().isBlank()) {
                update.set("canonicalUrl", result.url());
            }
        }
        if (remaining.isEmpty()) {
            var states = new LinkedHashMap<>(post.platforms());
            states.put(key, state);
            update.unset("delivery").set("status", outcome(states));
        } else {
            update.set("delivery.remaining", remaining).unset("delivery.lease")
                    .set("delivery.due", retry ? next : now).set("status", "QUEUED");
        }
        mongoTemplate.updateFirst(owner, update, Post.class);
    }

    /** Marks a platform without an API as posted by the writer, optionally with the post's address there. */
    public PostResponse markManualPosted(String userId, String postId, String platformKey, String url) {
        Post before = owned(userId, postId);
        if (!MANUAL_KEYS.contains(platformKey)) {
            throw new IllegalArgumentException("Only Medium, HackerNoon and DZone are marked as posted by hand");
        }
        String clean = url == null || url.isBlank() ? null : url.trim();
        if (clean != null && !clean.matches("(?i)^https?://\\S+$")) {
            throw new IllegalArgumentException("Paste the full address of the post, starting with https://");
        }
        var states = new LinkedHashMap<String, PlatformStatus>();
        if (before.platforms() != null) states.putAll(before.platforms());
        LocalDateTime now = LocalDateTime.now();
        states.put(platformKey, new PlatformStatus(PlatformPublishStatus.PUBLISHED, clean, null, now, null, null));
        Update update = new Update().set("platforms", states).set("updatedAt", now);
        if (!"SCHEDULED".equals(before.status())) update.set("status", outcome(states));
        if (mongoTemplate.updateFirst(unchanged(before), update, Post.class).getMatchedCount() == 0) {
            throw new IllegalArgumentException("Wait for delivery to finish, then refresh and try again.");
        }
        return PostResponse.from(owned(userId, postId));
    }

    PlatformCredentials resolveCredentials(String userId, String platformKey,
                                           Map<String, com.echo.dto.PlatformCredentialsDto> overrides) {
        if (overrides != null && overrides.containsKey(platformKey)) {
            return credentialsProvider.getCredentials(platformKey, overrides);
        }
        if (userId != null) {
            var stored = credentialRepository.findByUserIdAndPlatform(userId, platformKey).orElse(null);
            if (stored != null) {
                return new PlatformCredentials(
                        encryptionService.decrypt(stored.encryptedApiKey()),
                        encryptionService.decrypt(stored.encryptedAccessToken()),
                        encryptionService.decrypt(stored.encryptedRefreshToken()),
                        encryptionService.decrypt(stored.encryptedClientId()),
                        encryptionService.decrypt(stored.encryptedClientSecret()),
                        stored.settings());
            }
        }
        return credentialsProvider.getCredentials(platformKey, null);
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    private ParsedPost parsed(Post post, String markdown) {
        return parsed(post, markdown, post.canonicalUrl());
    }

    private ParsedPost parsed(Post post, String markdown, String canonicalUrl) {
        Node ast = markdownParser.parse(markdown == null ? "" : markdown);
        return new ParsedPost(post.title(), ast, post.tags(), post.coverImageUrl(), canonicalUrl, post.metaDescription());
    }

    private Post owned(String userId, String id) {
        return postRepository.findByIdAndUserId(id, userId)
                .orElseThrow(() -> new ResourceNotFoundException("Post", id));
    }
}
