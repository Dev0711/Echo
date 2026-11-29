package com.echo.dto;

import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class PostCreateRequest {

    /** Optional: "New post" creates an untitled draft and the writer adds the title in the editor. */
    @Size(max = 200, message = "Title must not exceed 200 characters")
    private String title;

    private String bodyMarkdown;

    private String structuredContent;

    @Size(max = 10, message = "Maximum 10 tags allowed")
    private List<@Size(max = 30) String> tags;

    private String coverImageUrl;

    private String sourceUrl;
}