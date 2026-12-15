/** The subset of a ws socket the realtime layer uses (lets unit specs use a fake). */
export interface LiveSocket {
  send(data: string, cb?: (error?: Error) => void): void;
  close(code: number, reason?: string): void;
  terminate(): void;
  ping(): void;
  on(event: 'close' | 'pong' | 'error', listener: (...args: unknown[]) => void): unknown;
}

export interface Connection {
  socket: LiveSocket;
  userId: number;
  /** SHA-256 hex of the session token the socket authenticated with. */
  tokenHash: string;
  /** False between a ping and its pong. */
  alive: boolean;
  expiryTimer?: NodeJS.Timeout;
}

/** Same shape as a GET /timeline item (S25(c)). */
export interface TweetCreatedData {
  id: number;
  content: string;
  imageUrl: string | null;
  createdAt: Date;
  author: { id: number; username: string; name: string; avatarUrl: string | null };
  likesCount: number;
  likedByMe: boolean;
}

export type RealtimeEvent =
  | { type: 'tweet.created'; data: TweetCreatedData }
  | { type: 'tweet.deleted'; data: { id: number } }
  | { type: 'like.updated'; data: { tweetId: number; likesCount: number } };

/** WebSocket close codes used by the server. */
export const CLOSE_SESSION_ENDED = 4401;
export const CLOSE_TOO_MANY_SOCKETS = 4429;
