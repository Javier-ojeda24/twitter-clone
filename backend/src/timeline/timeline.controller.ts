import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import type { PublicUser } from '../auth/auth.service.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { SessionGuard } from '../auth/session.guard.js';
import { TimelineService } from './timeline.service.js';
import type { TimelinePage, TimelineQuery } from './timeline.service.js';

// Query values stay a plain record on purpose (see FollowsController): the global ValidationPipe
// would coerce typed params before the strict limit/cursor parsing runs.
@Controller('timeline')
export class TimelineController {
  constructor(private readonly timeline: TimelineService) {}

  @Get()
  @UseGuards(SessionGuard)
  getTimeline(@CurrentUser() user: PublicUser, @Query() query: Record<string, unknown>): Promise<TimelinePage> {
    return this.timeline.getTimeline(user.id, query as TimelineQuery);
  }
}
