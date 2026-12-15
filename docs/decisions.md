# Design Decisions

## 1. Markdown Parsing Strategy

**Decision**: Parse Markdown to AST once, render per platform

**Why**:

- Ensures consistent content across platforms
- Avoids re-parsing for each platform
- Flexmark's AST provides rich structure for formatting
- Single parse point of failure (vs. multiple parsers)

**Alternatives Considered**:

- Parse per platform (more consistent but slower)
- Use a simpler parser (less features, less control)

**Tradeoffs**:

- AST parsing adds complexity
- Requires careful handling of AST traversal

**Date**: 2026-09-02

## 2. Platform Adapter Pattern

**Decision**: Use Spring's `@Component` discovery for platform adapters

**Why**:

- No registry maintenance (Spring auto-wires `List<PlatformFormatter>`)
- New platforms = new classes, no existing code changes
- Clear separation of concerns

**Alternatives Considered**:

- Manual registry pattern
- Factory pattern

**Tradeoffs**:

- Requires Spring context awareness
- Platforms must be Spring components

**Date**: 2026-09-02

## 3. MongoDB Schema Design

**Decision**: Embedded platform status in posts collection

**Why**:

- Atomic updates for publish status
- Avoids complex joins for common queries
- Status updates are frequent, posts are read often

**Alternatives Considered**:

- Separate `platform_status` collection
- Document-per-platform status

**Tradeoffs**:

- Post documents grow with platforms
- Need to manage document size

**Date**: 2026-09-02

## 4. Autosave Implementation

**Decision**: Debounced client-side with periodic server-side saves

**Why**:

- Reduces server load
- Provides good user experience (3-5s debounce)
- Periodic saves ensure no data loss

**Alternatives Considered**:

- Server-side only autosave
- Client-side only autosave

**Tradeoffs**:

- Requires coordination between client and server
- Need to handle conflicts (last-write-wins)

**Date**: 2026-09-02

## 5. Twitter Thread Splitting Algorithm

**Decision**: Greedy packing with continuation suffixes

**Why**:

- Preserves natural paragraph boundaries
- Maintains readability
- Handles edge cases gracefully

**Alternatives Considered**:

- Fixed-size chunks
- Sentence-level splitting

**Tradeoffs**:

- May exceed 280 chars occasionally
- Requires AI fallback for very long sentences

**Date**: 2026-09-02

## 6. LinkedIn Unicode Bold Conversion

**Why**:

- LinkedIn API has no rich Markdown support
- Unicode bold is the only reliable option
- Preserves readability

**Alternatives Considered**:

- Plain text bold
- HTML bold (not supported by LinkedIn)

**Tradeoffs**:

- Unicode bold may not render on all devices
- Requires fallback to plain text

**Date**: 2026-09-02

## 7. Medium Publishing Flow

**Decision**: Manual-assist with copy button

**Why**:

- Medium API is unreliable for new accounts
- Provides good user experience
- No API key required

**Alternatives Considered**:

- Attempt to use API (unreliable)
- Require user to manually upload

**Tradeoffs**:

- Less automated than other platforms
- Requires user interaction

**Date**: 2026-09-02

## 8. Error Handling Strategy

**Decision**: Global exception handler with consistent error responses

**Why**:

- Consistent error format across all endpoints
- Proper HTTP status codes
- Detailed error messages for debugging

**Alternatives Considered**:

- Let Spring Boot default error handling
- Custom error handling per controller

**Tradeoffs**:

- Requires more initial setup
- More consistent than defaults

**Date**: 2026-09-02

## 9. Deployment Architecture

**Decision**: Free tier services with UptimeRobot mitigation

**Why**:

- Cost-effective for personal use
- Simple to set up
- Provides good uptime

**Alternatives Considered**:

- Paid services
- Self-hosted infrastructure

**Tradeoffs**:

- Render spins down after 15 min idle
- Requires monitoring

**Date**: 2026-09-02

## 10. Frontend State Management

**Decision**: Zustand with localStorage persistence

**Why**:

- Lightweight and flexible
- Good performance
- Simple API

**Alternatives Considered**:

- React Context
- Redux
- Jotai

**Tradeoffs**:

- Requires careful state normalization
- More boilerplate than Context

**Date**: 2026-09-02

## 10. Version History as Checkpoints

**Decision**: Store checkpoints (deduplicated by content hash, throttled to one AUTO per 2 minutes) with tiered retention and pinned versions, instead of a snapshot on every autosave capped at 20.

**Why**:

- A cap of 20 per-second snapshots covered only a few minutes of editing
- The original cleanup query had no sort, so it deleted the newest versions instead of the oldest
- Pruning in the request path loaded every full body; the new policy works on ids and timestamps only
- Important moments (publish, AI edit, restore) must never be thinned away, so they are pinned

**Alternatives Considered**:

- Delta/patch storage (smaller, but restore needs replaying; text is small, so full snapshots are fine)
- Event-sourced editing (overkill for single-author posts)

**Tradeoffs**:

- Up to two minutes of typing can sit between the last checkpoint and "now" (the working copy itself is always current)

**Date**: 2026-11-21

## 11. Authenticated, Per-User API

**Decision**: Require a JWT for the entire API and scope all post data to its owner.

**Why**: The API was public ("for development"), posts had no owner, and anyone could read, publish or burn AI quota. Posts created before this change have no `userId` and are not visible; assign them in MongoDB if you need them (`db.posts.updateMany({userId: {$exists:false}}, {$set:{userId:"<user id>"}})`).

**Date**: 2026-11-21

## 12. Redesign Around Developer Blogging

**Decision**: Focus the app on technical blogging and rebuild the interface around one calm writing screen.

- **Platforms**: Dev.to and Hashnode publish automatically. Medium, HackerNoon and DZone are "publish by hand": Echo copies the post (formatted HTML for Medium, Markdown for the others) and opens the right page. GitHub-hosted blogs and Qiita are listed as coming soon. X and LinkedIn are no longer shown in the app (their backend code is unchanged).
- **Why Medium is manual**: Medium archived its publishing API and no longer issues integration tokens, and its "Import a story" tool has no API.
- **Hashnode**: since 13 May 2026 its GraphQL API needs a Pro plan on the blog. The Connections page says so, and "Test connection" reports it clearly (`POST /api/credentials/{platform}/test`).
- **Look**: light by default with a dark mode; Instrument Serif for titles, Instrument Sans for the interface, Literata for writing, JetBrains Mono for code. All colours are CSS variables in `frontend/src/app/globals.css`.
- **AI**: no suggestion panel. AI appears on selected text (Improve, Shorten, Fix grammar, Expand, Tone) as a red/green change the writer accepts or discards, and as optional title, tag, meta description and summary suggestions where those fields are edited.
- **New post**: no dialog or templates; "New post" (or the N key) opens an empty editor with the cursor in the title. The backend accepts posts without a title for this.

**Date**: 2026-11-29

## 13. Your Own Blog as the Original, and Guided Manual Posting

**Decision**: Publish to the writer's own blog through GitHub, first, and make it the canonical source; guide the manual sites step by step after publishing.

- **GitHub blog**: Echo commits each post as a Markdown file (`PUT /repos/{repo}/contents/{path}`) with front matter for Hugo, Jekyll, Astro/Next.js or Zenn. The repo, branch, preset, folder and post address pattern are stored as non-secret `settings` next to the encrypted token. A fine-grained token with *Contents: Read and write* on one repository is enough.
- **Order**: the blog is published synchronously before the other platforms. If it succeeds and the post has no canonical URL, its address is saved as the canonical URL and Dev.to and Hashnode link back to it. If it fails, the others still publish without one.
- **Manual sites**: Medium, HackerNoon and DZone are ticked in the publish dialog, and their steps appear on the results screen once the post has a live link (Medium "Import" needs one). "Mark as posted" (`PATCH /api/posts/{id}/platforms/{platform}`) records them so they show in Posts.

**Tradeoffs**: the blog's address is built from the writer's pattern, so a wrong pattern gives a wrong link; the site may take a minute to rebuild before the link works.

**Date**: 2026-12-08

## 14. Host the Backend in a Gemini-Supported Region

**Decision**: Run the backend in Render's Oregon region (`render.yaml`), not Singapore.

**Why**: Google decides where a Gemini API call comes from by the calling server's address, and refused calls from the Singapore service with `400 FAILED_PRECONDITION: User location is not supported for the API use`. Echo now shows Google's reason instead of a generic "rejected" message (`GeminiClient.messageFor`).

**Moving**: Render can't change an existing service's region, so the blueprint creates a new service, `echo-backend-us`. `JWT_SECRET` and `ENCRYPTION_KEY` are `sync: false` so the old values are pasted in: a new `ENCRYPTION_KEY` would make saved platform keys unreadable, and a new `JWT_SECRET` signs everyone out. Afterwards, point Vercel's `NEXT_PUBLIC_API_URL` and the Google OAuth redirect URI at the new address.

**Date**: 2026-12-08
