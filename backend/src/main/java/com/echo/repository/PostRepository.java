package com.echo.repository;

import com.echo.model.Post;
import org.springframework.data.mongodb.repository.Query;
import org.springframework.data.mongodb.repository.MongoRepository;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

@Repository
public interface PostRepository extends MongoRepository<Post, String> {
    List<Post> findByUserIdOrderByUpdatedAtDesc(String userId);

    @Query(value = "{ 'userId': ?0 }",
            fields = "{ 'title': 1, 'tags': 1, 'coverImageUrl': 1, 'status': 1, 'createdAt': 1, 'updatedAt': 1, "
                    + "'platforms': 1, 'scheduledAt': 1, 'scheduledPlatforms': 1, 'bodyMarkdown': 1 }",
            sort = "{ 'updatedAt': -1 }")
    List<Post> findForSummaryByUserId(String userId);

    Optional<Post> findByIdAndUserId(String id, String userId);

    List<Post> findByStatusAndScheduledAtLessThanEqual(String status, LocalDateTime date);

    @Query(value = "{ 'userId': ?0 }",
            fields = "{ '_id': 0, 'status': 1, 'platforms': 1, 'tags': 1, 'createdAt': 1, 'bodyMarkdown': 1 }",
            sort = "{ 'updatedAt': -1 }")
    List<Post> findForAnalyticsByUserId(String userId);
}
