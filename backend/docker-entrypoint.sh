#!/bin/sh
# Container start sequence: migrate -> (optional) seed -> run the API.
# LF endings are enforced by .gitattributes (a CRLF shebang would break on Linux).
set -e

# Apply pending migrations to the SQLite file in DATABASE_URL (idempotent).
./node_modules/.bin/prisma migrate deploy

# Sample data, only into an empty database (first start of a fresh volume): later starts leave
# existing data alone. The seed refuses NODE_ENV=production by design, so compose does not set it.
if [ "$SEED_ON_START" = "true" ]; then
  SEED_IF_EMPTY=true node dist/seed/seed.main.js
fi

# exec so node is PID 1's replacement and receives SIGTERM from `docker stop`.
exec node dist/main.js
