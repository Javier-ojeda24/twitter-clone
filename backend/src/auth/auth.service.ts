import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { PasswordService } from './password.service.js';

export interface PublicUser {
  id: number;
  email: string;
  username: string;
  name: string;
  bio: string;
  createdAt: Date;
}

const UNIQUE_VIOLATION = 'P2002';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
  ) {}

  async register(dto: RegisterDto): Promise<PublicUser> {
    const email = dto.email.toLowerCase();
    const usernameKey = dto.username.toLowerCase();

    await this.assertAvailable(email, usernameKey);
    const passwordHash = await this.passwords.hash(dto.password);

    try {
      const user = await this.prisma.user.create({
        data: {
          email,
          username: dto.username,
          usernameKey,
          name: dto.name,
          passwordHash,
        },
      });
      return {
        id: user.id,
        email: user.email,
        username: user.username,
        name: user.name,
        bio: user.bio,
        createdAt: user.createdAt,
      };
    } catch (error) {
      // A concurrent register can win the race between the check and the insert.
      if ((error as { code?: string } | null)?.code === UNIQUE_VIOLATION) {
        await this.assertAvailable(email, usernameKey);
        throw new ConflictException({ message: 'Email already registered' });
      }
      throw error;
    }
  }

  private async assertAvailable(email: string, usernameKey: string): Promise<void> {
    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw new ConflictException({ message: 'Email already registered' });
    }
    if (await this.prisma.user.findUnique({ where: { usernameKey } })) {
      throw new ConflictException({ message: 'Username already taken' });
    }
  }
}
