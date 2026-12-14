import { Controller, Get, Query } from '@nestjs/common';
import { SearchService } from './search.service.js';
import type { SearchQuery, SearchResult } from './search.service.js';

// Public endpoint. Query values are typed as a plain record on purpose: the global ValidationPipe
// (transform: true) must not coerce q/limit before the service validates the raw values (L14).
@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get('users')
  users(@Query() query: Record<string, unknown>): Promise<SearchResult> {
    return this.search.searchUsers(query as SearchQuery);
  }
}
