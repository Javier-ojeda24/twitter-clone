import { request } from './client'

export type User = { id: number; email?: string; username: string; name: string; bio: string | null; createdAt: string; avatarUrl: string | null }
export type Profile = Omit<User, 'email'> & { followersCount?: number; followingCount?: number; isFollowing?: boolean }
export type Tweet = {
  id: number
  content: string
  createdAt: string
  author: { id: number; username: string; name: string; avatarUrl: string | null }
  imageUrl: string | null
  likesCount: number
  likedByMe: boolean
}
export type TimelinePage = { items: Tweet[]; nextCursor: string | null }
export type UserHit = { id: number; username: string; name: string; bio: string | null; avatarUrl: string | null }
export type FollowPage = { items: { id: number; username: string; avatarUrl?: string | null }[]; nextCursor: string | null }

export const api = {
  me: () => request<User>('GET', '/auth/me', { expect401: true }),
  login: (identifier: string, password: string) =>
    request<User>('POST', '/auth/login', { body: { identifier, password }, expect401: true }),
  register: (input: { email: string; username: string; name: string; password: string }) =>
    request<User>('POST', '/auth/register', { body: input }),
  logout: () => request('POST', '/auth/logout'),
  profile: (username: string) => request<Profile>('GET', `/users/${encodeURIComponent(username)}`),
  updateProfile: (input: { name?: string; bio?: string }) => request<User>('PATCH', '/users/me', { body: input }),
  follow: (username: string) => request('POST', `/users/${encodeURIComponent(username)}/follow`),
  unfollow: (username: string) => request('DELETE', `/users/${encodeURIComponent(username)}/follow`),
  following: (username: string, cursor?: string) =>
    request<FollowPage>(
      'GET',
      `/users/${encodeURIComponent(username)}/following?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    ),
  createTweet: (content: string, image?: File | null) => {
    if (!image) return request<Tweet>('POST', '/tweets', { body: { content } })
    const form = new FormData()
    form.append('content', content)
    form.append('image', image)
    return request<Tweet>('POST', '/tweets', { body: form })
  },
  uploadAvatar: (file: File) => {
    const form = new FormData()
    form.append('avatar', file)
    return request<User>('PUT', '/users/me/avatar', { body: form })
  },
  deleteAvatar: () => request<User>('DELETE', '/users/me/avatar'),
  deleteTweet: (id: number) => request('DELETE', `/tweets/${id}`),
  timeline: (cursor?: string | null) =>
    request<TimelinePage>('GET', `/timeline${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),
  /** S26: tweets AUTHORED by `username`, newest first; same page shape as the timeline. */
  userTweets: (username: string, cursor?: string | null) =>
    request<TimelinePage>('GET', `/users/${encodeURIComponent(username)}/tweets${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),
  likeTweet: (id: number) => request('POST', `/tweets/${id}/like`),
  unlikeTweet: (id: number) => request('DELETE', `/tweets/${id}/like`),
  searchUsers: (q: string) => request<{ items: UserHit[] }>('GET', `/search/users?q=${encodeURIComponent(q)}`),
}
