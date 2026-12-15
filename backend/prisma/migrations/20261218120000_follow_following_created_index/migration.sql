DROP INDEX "Follow_followingId_idx";
CREATE INDEX "Follow_followingId_createdAt_idx" ON "Follow"("followingId", "createdAt");
