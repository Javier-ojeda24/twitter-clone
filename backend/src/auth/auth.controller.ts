import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { AuthService, SESSION_TTL_MS } from './auth.service.js';
import { isCookieSecure } from './cookie-secure.js';
import type { PublicUser } from './auth.service.js';
import { CurrentUser } from './current-user.decorator.js';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import {
  LoginRateLimiter,
  MAX_FAILURES_PER_ADDRESS,
  MAX_FAILURES_PER_IDENTIFIER,
  addressKey,
  identifierKey,
} from './login-rate-limiter.js';
import { SESSION_COOKIE, SessionGuard } from './session.guard.js';
import type { AuthenticatedRequest } from './session.guard.js';

/** Read per request so the Secure flag follows COOKIE_SECURE / NODE_ENV at runtime. */
function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: isCookieSecure(),
    path: '/',
  };
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly limiter: LoginRateLimiter,
  ) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  register(@Body() dto: RegisterDto): Promise<PublicUser> {
    return this.auth.register(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PublicUser> {
    const address = req.ip ?? 'unknown';
    const byIdentifier = identifierKey(address, dto.identifier);
    const byAddress = addressKey(address);
    // Checked before any password hashing, so a blocked client costs almost nothing.
    const retryAfter = Math.max(
      this.limiter.retryAfterSeconds(byIdentifier, MAX_FAILURES_PER_IDENTIFIER),
      this.limiter.retryAfterSeconds(byAddress, MAX_FAILURES_PER_ADDRESS),
    );
    if (retryAfter > 0) {
      res.setHeader('Retry-After', String(retryAfter));
      throw new HttpException({ message: 'Too many login attempts' }, HttpStatus.TOO_MANY_REQUESTS);
    }

    // Reserve the attempt before the (slow) password check: the check above and this recording run
    // in the same synchronous step, so a burst of parallel requests cannot exceed the limit.
    this.limiter.recordFailure(byIdentifier);
    this.limiter.recordFailure(byAddress);
    let result: Awaited<ReturnType<AuthService['login']>>;
    try {
      result = await this.auth.login(dto);
    } catch (error) {
      if (!(error instanceof UnauthorizedException)) {
        // Not a credentials failure (for example a database error): it must not count as an attempt.
        this.limiter.forgive(byIdentifier);
        this.limiter.forgive(byAddress);
      }
      throw error;
    }
    // Success: the identifier starts clean and the address does not pay for a valid login.
    this.limiter.reset(byIdentifier);
    this.limiter.forgive(byAddress);
    const { user, token } = result;
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: SESSION_TTL_MS });
    return user;
  }

  @Post('logout')
  @UseGuards(SessionGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.auth.logout(req.sessionToken);
    res.clearCookie(SESSION_COOKIE, cookieOptions());
  }

  @Get('me')
  @UseGuards(SessionGuard)
  me(@CurrentUser() user: PublicUser): PublicUser {
    return user;
  }
}
