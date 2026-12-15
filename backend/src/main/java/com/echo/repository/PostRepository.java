package com.echo.repository;

import com.echo.model.Post;
import org.springframework.data.mongodb.repository.Query;
import org.springframework.data.mongodb.repository.MongoRepository;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;

@Repository
public interface PostRepository extends MongoRepository<Post, String> {
    List<Post> findByStatusAndScheduledAtLessThanEqual(String status, LocalDateTime date);

    @Query(value = "{}", fields = "{ '_id': 0, 'status': 1, 'platforms': 1, 'tags': 1, 'createdAt': 1, 'bodyMarkdown': 1 }")
    List<Post> findAllForAnalytics();
}
