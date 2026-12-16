import { create } from 'zustand';
import type { Post, PostSummary, PlatformStatus } from '@/types';
import { excerptOf, wordCountOf } from './platforms';

function summarize(post: (Post | PostSummary) & Partial<Post>): PostSummary {
  const { id, title, tags, coverImageUrl, status, createdAt, updatedAt, platforms, scheduledAt, scheduledPlatforms } = post;
  const useSummary = post.bodyMarkdown === undefined && 'excerpt' in post;
  const excerpt = useSummary ? post.excerpt : excerptOf(post.bodyMarkdown);
  const wordCount = useSummary ? post.wordCount : wordCountOf(post.bodyMarkdown);
  return { id, title, tags, coverImageUrl, status, createdAt, updatedAt, platforms, scheduledAt, scheduledPlatforms, excerpt, wordCount };
}

interface PostState {
  posts: PostSummary[];
  currentPost: Post | null;
  isLoading: boolean;
  error: string | null;
  
  // Actions
  setPosts: (posts: PostSummary[]) => void;
  addPost: (post: Post | PostSummary) => void;
  updatePost: (id: string, updates: Partial<Post>) => void;
  removePost: (id: string) => void;
  setCurrentPost: (post: Post | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  updatePlatformStatus: (postId: string, platform: string, statusUpdate: Partial<PlatformStatus>) => void;
}

export const usePostStore = create<PostState>()(
    (set) => ({
      posts: [],
      currentPost: null,
      isLoading: false,
      error: null,
      
      setPosts: (posts) => set({ posts }),
      addPost: (post) => set((state) => ({ posts: [summarize(post), ...state.posts.filter(p => p.id !== post.id)] })),
      updatePost: (id, updates) => set((state) => ({
        posts: state.posts.map((p) => (p.id === id ? summarize({ ...p, ...updates }) : p)),
        currentPost: state.currentPost?.id === id ? { ...state.currentPost, ...updates } : state.currentPost,
      })),
      removePost: (id) => set((state) => ({
        posts: state.posts.filter((p) => p.id !== id),
        currentPost: state.currentPost?.id === id ? null : state.currentPost,
      })),
      setCurrentPost: (post) => set({ currentPost: post }),
      setLoading: (loading) => set({ isLoading: loading }),
      setError: (error) => set({ error }),
      updatePlatformStatus: (postId, platform, statusUpdate) => set((state) => ({
        posts: state.posts.map((p) => {
          if (p.id !== postId) return p;
          const platforms = { ...p.platforms };
          const current = platforms[platform] || { status: 'NOT_STARTED' };
          platforms[platform] = { ...current, ...statusUpdate };
          return { ...p, platforms };
        }),
        currentPost: state.currentPost?.id === postId 
          ? { 
              ...state.currentPost, 
              platforms: { 
                ...state.currentPost.platforms, 
                [platform]: { 
                  ...(state.currentPost.platforms[platform] || { status: 'NOT_STARTED' }), 
                  ...statusUpdate 
                } 
              } 
            } 
          : state.currentPost,
      })),
    })
);
