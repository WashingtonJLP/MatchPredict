import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsInt,
  IsObject,
  IsString,
  Length,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

class PushKeysDto {
  @IsString()
  @Length(87, 87)
  p256dh!: string;

  @IsString()
  @Length(22, 22)
  auth!: string;
}

export class SubscribeDto {
  @IsString()
  @Length(1, 2048)
  endpoint!: string;

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => PushKeysDto)
  keys!: PushKeysDto;

  @ValidateIf((value: SubscribeDto) => value.expirationTime != null)
  @IsInt()
  @Min(1)
  @Max(8_640_000_000_000_000)
  expirationTime?: number | null;
}

export class NotificationPreferencesDto {
  @ValidateIf(
    (value: NotificationPreferencesDto) => value.enabled !== undefined,
  )
  @IsBoolean()
  enabled?: boolean;

  @ValidateIf(
    (value: NotificationPreferencesDto) => value.predictions !== undefined,
  )
  @IsBoolean()
  predictions?: boolean;

  @ValidateIf(
    (value: NotificationPreferencesDto) => value.participation !== undefined,
  )
  @IsBoolean()
  participation?: boolean;

  @ValidateIf(
    (value: NotificationPreferencesDto) => value.results !== undefined,
  )
  @IsBoolean()
  results?: boolean;
}
