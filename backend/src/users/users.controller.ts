import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { PublicUser } from '../auth/auth.service.js';
import { CurrentUser, OptionalUser } from '../auth/current-user.decorator.js';
import { OptionalSessionGuard } from '../auth/optional-session.guard.js';
import { ImageInterceptor } from '../media/image-upload.interceptor.js';
import type { UploadedImage } from '../media/uploaded-image.js';
import { SessionGuard } from '../auth/session.guard.js';
import { TimelineService } from '../timeline/timeline.service.js';
import type { TimelinePage, TimelineQuery } from '../timeline/timeline.service.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { UploadAvatarDto } from './dto/upload-avatar.dto.js';
import { UsersService } from './users.service.js';
import type { PublicProfile } from './users.service.js';

@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly timeline: TimelineService,
  ) {}

  @Patch('me')
  @UseGuards(SessionGuard)
  updateMe(@CurrentUser() user: PublicUser, @Body() dto: UpdateProfileDto): Promise<PublicUser> {
    return this.users.updateProfile(user.id, dto);
  }

  @Put('me/avatar')
  @UseGuards(SessionGuard)
  @UseInterceptors(ImageInterceptor('avatar'))
  setAvatar(
    @CurrentUser() user: PublicUser,
    @Body() _fields: UploadAvatarDto,
    @UploadedFile() avatar?: UploadedImage,
  ): Promise<PublicUser> {
    if (!avatar) {
      throw new BadRequestException({ message: 'Avatar file is required' });
    }
    return this.users.setAvatar(user.id, avatar);
  }

  @Delete('me/avatar')
  @UseGuards(SessionGuard)
  removeAvatar(@CurrentUser() user: PublicUser): Promise<PublicUser> {
    return this.users.removeAvatar(user.id);
  }

  /** Query values stay a raw record (see TimelineController): strict limit/cursor parsing runs in the service. */
  @Get(':username/tweets')
  @UseGuards(SessionGuard)
  getUserTweets(
    @CurrentUser() viewer: PublicUser,
    @Param('username') username: string,
    @Query() query: Record<string, unknown>,
  ): Promise<TimelinePage> {
    return this.timeline.getUserTweets(viewer.id, username, query as TimelineQuery);
  }

  /** Public: an invalid or missing session is anonymous (isFollowing false), never a 401. */
  @Get(':username')
  @UseGuards(OptionalSessionGuard)
  getProfile(
    @Param('username') username: string,
    @OptionalUser() viewer: PublicUser | undefined,
  ): Promise<PublicProfile> {
    return this.users.getPublicProfile(username, viewer?.id);
  }
}
