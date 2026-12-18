import { IsObject, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreateEventDto {
  @IsString()
  @MaxLength(255)
  endpoint!: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}
