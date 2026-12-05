import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseEnumPipe,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AuthenticatedUser, CurrentUser, Roles } from '../auth/decorators';
import { ApiErrors, NOT_LOGGED_IN } from '../common/api-errors';
import { ParseObjectIdStringPipe } from '../common/parse-object-id.pipe';
import { Role } from '../users/user.enums';
import {
  FavouritesPageDto,
  FavouriteStatusDto,
  ListFavouritesQueryDto,
} from './dto/favourite.dto';
import { FavouritesService } from './favourites.service';
import { FavouriteType } from './schemas/favourite.schema';

const NOT_A_USER =
  'Not a registered user (admins and moderators have no favourites), or a password change is required';

const typeParam = () =>
  ApiParam({ name: 'type', enum: FavouriteType, description: 'What is saved' });
const typePipe = new ParseEnumPipe(FavouriteType);

/** BON-02 (Member 4): a registered user's favourite hotels and itineraries. */
@ApiTags('Favourites')
@ApiCookieAuth()
@Roles(Role.USER)
@Controller('favourites')
export class FavouritesController {
  constructor(private readonly favourites: FavouritesService) {}

  @Get()
  @ApiOperation({
    summary: 'List my favourite hotels and itineraries (BON-02)',
    description:
      'Newest first, 10 per page. An item that is no longer visible (a deactivated hotel, or an itinerary that is no longer public) is listed with available false and no details.',
  })
  @ApiOkResponse({ type: FavouritesPageDto })
  @ApiErrors({
    400: 'Invalid page or type',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
  })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListFavouritesQueryDto,
  ): Promise<FavouritesPageDto> {
    return this.favourites.list(user, query.type, query.page);
  }

  @Get(':type/:id')
  @ApiOperation({
    summary: 'Is this hotel or itinerary in my favourites? (BON-02)',
    description:
      'For the save button on a hotel or itinerary page. saved is false for anything not saved, whether or not it exists.',
  })
  @typeParam()
  @ApiParam({ name: 'id', description: 'Hotel or itinerary id' })
  @ApiOkResponse({ type: FavouriteStatusDto })
  @ApiErrors({
    400: 'Invalid type or id',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
  })
  async status(
    @CurrentUser() user: AuthenticatedUser,
    @Param('type', typePipe) type: FavouriteType,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<FavouriteStatusDto> {
    return { saved: await this.favourites.isSaved(user, type, id) };
  }

  @Put(':type/:id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Save a hotel or a public itinerary to my favourites (BON-02)',
    description:
      'The hotel must be active, and the itinerary public. Saving it again changes nothing.',
  })
  @typeParam()
  @ApiParam({ name: 'id', description: 'Hotel or itinerary id' })
  @ApiNoContentResponse({ description: 'Saved' })
  @ApiErrors({
    400: 'Invalid type or id',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
    404: 'Hotel not found or deactivated, or itinerary not found or not public',
  })
  save(
    @CurrentUser() user: AuthenticatedUser,
    @Param('type', typePipe) type: FavouriteType,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    return this.favourites.save(user, type, id);
  }

  @Delete(':type/:id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Remove a hotel or itinerary from my favourites (BON-02)',
    description:
      'Also works for an item that is no longer available. Removing something that is not saved changes nothing.',
  })
  @typeParam()
  @ApiParam({ name: 'id', description: 'Hotel or itinerary id' })
  @ApiNoContentResponse({ description: 'Removed' })
  @ApiErrors({
    400: 'Invalid type or id',
    401: NOT_LOGGED_IN,
    403: NOT_A_USER,
  })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('type', typePipe) type: FavouriteType,
    @Param('id', ParseObjectIdStringPipe) id: string,
  ): Promise<void> {
    return this.favourites.remove(user, type, id);
  }
}
